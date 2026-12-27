import https from "https";
import { Resolver } from "dns/promises";

const OPENAI_HOST = "api.openai.com";
const OPENAI_RESPONSES_PATH = "/v1/responses";
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_HOST = "generativelanguage.googleapis.com";
const resolver = new Resolver();
resolver.setServers(["1.1.1.1", "8.8.8.8"]);

function parseJsonObject(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function extractResponseText(payload) {
  if (payload?.output_text) return payload.output_text;

  const parts = [];
  for (const item of payload?.output || []) {
    for (const content of item?.content || []) {
      if (content?.type === "output_text" && content?.text) {
        parts.push(content.text);
      }
    }
  }

  return parts.join("");
}

function extractGeminiText(payload) {
  return (payload?.candidates || [])
    .flatMap((candidate) => candidate?.content?.parts || [])
    .map((part) => part?.text || "")
    .join("");
}

async function lookupPublic(hostname) {
  try {
    const addresses = await resolver.resolve4(hostname);
    return addresses[0] || hostname;
  } catch {
    return hostname;
  }
}

async function postJson({ hostname, path, headers, body }) {
  const resolvedHost = await lookupPublic(hostname);
  const payload = JSON.stringify(body);

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: resolvedHost,
        servername: hostname,
        path,
        method: "POST",
        timeout: Number(process.env.AI_REQUEST_TIMEOUT_MS || 90000),
        headers: {
          Host: hostname,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            text: data,
          });
        });
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error(`${hostname} request timed out`));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function postOpenAIJson(body) {
  return postJson({
    hostname: OPENAI_HOST,
    path: OPENAI_RESPONSES_PATH,
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body,
  });
}

async function postGeminiJson(body, modelName) {
  const model = modelName || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  return postJson({
    hostname: GEMINI_HOST,
    path: `/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(
      process.env.GEMINI_API_KEY,
    )}`,
    headers: {},
    body,
  });
}

async function callOpenAI({ system, user, schema, fallback }) {
  const withFallbackMeta = (reason) => ({
    ...fallback,
    ai_status: "fallback",
    fallback_reason: reason,
  });

  if (!process.env.OPENAI_API_KEY) {
    return withFallbackMeta("missing_api_key");
  }

  try {
    const response = await postOpenAIJson({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      input: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      text: {
        format: {
          type: "json_schema",
          name: schema.name,
          strict: true,
          schema: schema.schema,
        },
      },
    });

    if (!response.ok) {
      console.warn("[ai.service] OpenAI request failed:", response.status);
      return withFallbackMeta(`openai_http_${response.status}`);
    }

    const payload = JSON.parse(response.text);
    return parseJsonObject(extractResponseText(payload), fallback);
  } catch (error) {
    console.warn("[ai.service] OpenAI unavailable:", error.message);
    return withFallbackMeta("openai_unavailable");
  }
}

async function callGemini({ system, user, schema, fallback }) {
  const withFallbackMeta = (reason) => ({
    ...fallback,
    ai_status: "fallback",
    fallback_reason: reason,
  });

  if (!process.env.GEMINI_API_KEY) {
    return withFallbackMeta("missing_gemini_api_key");
  }

  try {
    const body = {
      systemInstruction: {
        parts: [{ text: system }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: user }],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: schema.schema,
      },
    };
    const modelsToTry = [
      process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      process.env.GEMINI_FALLBACK_MODEL || DEFAULT_GEMINI_MODEL,
    ].filter((model, index, models) => model && models.indexOf(model) === index);

    let lastResponse = null;
    for (const model of modelsToTry) {
      const response = await postGeminiJson(body, model);
      lastResponse = response;

      if (response.ok) {
        const payload = JSON.parse(response.text);
        const parsed = parseJsonObject(extractGeminiText(payload), fallback);
        return {
          ...parsed,
          ai_status: "ok",
          ai_provider: "gemini",
          ai_model: model,
        };
      }

      // A configured model may no longer be available on this endpoint.
      if (![404, 429, 500, 502, 503, 504].includes(response.status)) {
        break;
      }
    }

    console.warn(
      "[ai.service] Gemini request failed:",
      lastResponse?.status,
    );
    return withFallbackMeta(`gemini_http_${lastResponse?.status || "unknown"}`);
  } catch (error) {
    console.warn("[ai.service] Gemini unavailable:", error.message);
    return withFallbackMeta("gemini_unavailable");
  }
}

export async function callAI(options) {
  const provider = String(process.env.AI_PROVIDER || "openai").toLowerCase();

  if (provider === "gemini") {
    return callGemini(options);
  }

  return callOpenAI(options);
}

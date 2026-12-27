import { createRemoteJWKSet, jwtVerify } from "jose";

const issuer = "https://token.actions.githubusercontent.com";
const audience = "https://qshift.vercel.app/api/personal/dispatch";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));
const workflow = "quyetcodeweb/Qshift/.github/workflows/push-reminders.yml@refs/heads/main";

// Only the production reminder workflow can dispatch. A fork or a different
// workflow from the same repository must not inherit that permission.
export async function isReminderJob(authorization, keySet = keys) {
  if (!authorization?.startsWith("Bearer ")) return false;
  try {
    const { payload } = await jwtVerify(authorization.slice(7), keySet, {
      algorithms: ["RS256"], issuer, audience, requiredClaims: ["exp", "iat", "sub"], maxTokenAge: "5m",
    });
    return payload.repository_id === "1239355494" && payload.ref === "refs/heads/main" &&
      payload.workflow_ref === workflow && ["schedule", "workflow_dispatch"].includes(payload.event_name);
  } catch {
    return false;
  }
}

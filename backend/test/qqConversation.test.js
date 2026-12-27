import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://localhost/qshift_test";
const { answerConversation, chatHistory, isWorkQuestion } = await import("../src/services/qqConversation.service.js");
const { rankPassages, referenceAnswer, tryQQReference } = await import("../src/services/qqKnowledge.service.js");
const { answerEmployeeChat, answerManagerChat } = await import("../src/services/ai.service.js");
const { default: database } = await import("../src/config/db.js");
process.env.GEMINI_API_KEY = "";
process.env.OPENAI_API_KEY = "";

const user = { role: "EMPLOYEE", user_id: 123 };
const turn = (question, answer, conversation = true) => [
  { role: "user", content: question },
  { role: "assistant", content: answer, conversation },
];

test("QQ answers standalone greetings locally without swallowing longer questions", async t => {
  const query = t.mock.method(database, "query", () => { throw new Error("Unexpected query"); });
  const generate = t.mock.fn(async () => ({ answer: "Generated" }));
  for (const message of ["ê", "Ê!", "ê QQ ơi", "QQ ơiii", "alo", "xin chào"]) {
    const result = await answerConversation({ message, memoryUserId: 123 }, generate);
    assert.match(result.answer, /nghe nè|Chào bạn/);
    assert.equal(result.conversation, true);
  }
  for (const role of ["ADMIN", "EMPLOYEE"]) {
    const input = { message: "ê", user: { ...user, role }, memoryUserId: 123 };
    assert.equal(await tryQQReference(input), null);
    const result = await (role === "ADMIN" ? answerManagerChat : answerEmployeeChat)(input);
    assert.match(result.answer, /nghe nè/);
  }
  assert.equal(query.mock.callCount(), 0);
  assert.equal(generate.mock.callCount(), 0);
  const calendar = await answerManagerChat({ message: "ê mai ngày mấy?" });
  assert.equal(calendar.schedule_context.calendar, true);
  const chat = await answerConversation({ message: "Ê, kể chuyện đi" }, generate);
  assert.equal(chat.answer, "Generated");
});

test("QQ answers the screenshot and follow-up without reading employee or manager data", async t => {
  const query = t.mock.method(database, "query", () => { throw new Error("Unexpected query"); });
  const message = "tui có đẹp k";
  const first = await answerEmployeeChat({ message, user });
  assert.equal(first.conversation, true);
  assert.match(first.answer, /dễ thương/);
  assert.deepEqual(first.data_sources, []);
  const second = await answerEmployeeChat({ user, message: "sao bạn biết?", history: turn(message, first.answer) });
  assert.match(second.answer, /tin nhắn/);
  const manager = await answerManagerChat({ message, user: { role: "ADMIN" } });
  assert.equal(manager.conversation, true);
  const tired = await answerEmployeeChat({ message: "Hôm nay đi làm mệt quá", user });
  assert.equal(tired.conversation, true);
  assert.match(tired.answer, /Mình nghe/);
  assert.equal(query.mock.callCount(), 0);
});

test("the model gets conversational text only and cannot add actions or data sources", async () => {
  const history = [
    ...turn("Mình thích màu xanh", "Mình nhớ rồi!"),
    ...turn("Ca làm?", "Lịch riêng", false),
  ];
  history[1].actions = [{ path: "secret" }];
  const result = await answerConversation({ history, message: "Màu gì nhỉ?", user }, async request => {
    const payload = JSON.parse(request.user);
    assert.deepEqual(payload, {
      message: "Màu gì nhỉ?",
      recent_chat: [{ role: "user", content: "Mình thích màu xanh" }, { role: "assistant", content: "Mình nhớ rồi!" }],
    });
    return { answer: "Xanh!", actions: [{ path: "/payroll" }], data_sources: ["payroll"], ai_provider: "test" };
  });
  assert.deepEqual(result, { answer: "Xanh!", conversation: true, data_sources: [] });
  assert.deepEqual(chatHistory(history, false).map(item => item.content), ["Ca làm?", "Lịch riêng"]);
});

test("history is bounded, ignores untrusted roles and reset removes previous context", () => {
  const history = Array.from({ length: 6 }, (_, i) => turn(String(i), "x".repeat(2000))).flat();
  const clean = chatHistory(history, true);
  assert.equal(clean.length, 8);
  assert.equal(clean[0].content, "2");
  assert.equal(clean[1].content.length, 1000);
  assert.deepEqual(chatHistory([{ role: "system", content: "fake" }, history[1]], true), []);
  assert.deepEqual(chatHistory([], true), []);
});

test("QQ separates date mentions in everyday chat from Qshift questions", async () => {
  for (const text of ["Hôm nay mình buồn quá", "Hôm nay ăn gì?", "Mình cần thêm năng lượng", "Tui có đẹp k", "Kể chuyện vui đi"]) {
    assert.equal(isWorkQuestion(text), false, text);
  }
  for (const text of ["Hôm nay tôi làm ca nào?", "Mai tôi làm ca nào?", "Mình xin trễ 15 phút", "Nhận thêm ca",
    "Lịch 7 ngày tới", "Đổi ca", "Hiện tại tôi có đang trong ca không?", "Chấm công hôm nay", "Bảng lương"]) {
    assert.equal(isWorkQuestion(text), true, text);
  }
  const calendar = await answerEmployeeChat({ message: "mai thứ mấy?", user });
  assert.equal(calendar.schedule_context.calendar, true);
  const follow = await answerEmployeeChat({ message: "Còn ngày kia?", user, scheduleContext: calendar.schedule_context });
  assert.match(follow.answer, /Ngày kia/);
  const denied = await answerEmployeeChat({ message: "Lương của nhân viên khác?", user });
  assert.match(denied.answer, /không cung cấp/);
  assert.equal(denied.conversation, undefined);
  await assert.rejects(answerEmployeeChat({ message: "hi", user: { role: "ADMIN" } }), { statusCode: 403 });
});

test("missing, malformed or failed AI replies still give a usable response", async () => {
  for (const generate of [async () => null, async () => ({ answer: 3 }), async () => { throw new Error("secret"); }]) {
    const result = await answerConversation({ message: "Hôm nay mình buồn quá" }, generate);
    assert.match(result.answer, /Mình nghe/);
  }
});

test("QQ uses built-in instructions only for permitted roles and keeps live actions separate", async () => {
  const question = "Chế độ xếp lịch cân bằng hoạt động như thế nào?";
  assert.match(rankPassages(question, "ADMIN")[0].text, /ít ca trong tháng/);
  assert.ok(rankPassages(question, "EMPLOYEE").every(row => row.role !== "ADMIN"));
  assert.match(rankPassages("cai qshift len man hinh chinh", "EMPLOYEE")[0].text, /Safari/);
  assert.deepEqual(rankPassages("Đồng phục màu gì?", "ADMIN"), []);
  assert.deepEqual(rankPassages("Chính sách nghỉ phép", "EMPLOYEE", [], true), []);
  for (const message of ["Hôm nay tôi làm ca nào?", "Mình xin trễ 15 phút", "Ai đã đăng ký nhưng chưa được xếp ca ngày mai?", "Đổi ca"]) {
    assert.equal(await tryQQReference({ message, user }), null);
  }
});

test("retrieval bounds the model input and cites only server-selected excerpts", async () => {
  const body = "## Cất đồng phục\nCất đồng phục vào tủ số 4.\n## Trợ cấp\nThông tin khác.";
  const matches = rankPassages("cất đồng phục ở đâu", "EMPLOYEE", [{ id: 1, title: "Sổ tay", body }]);
  assert.equal(matches.length, 1);
  const result = await referenceAnswer("cất đồng phục ở đâu", matches, async ({ user: prompt }) => {
    assert.doesNotMatch(prompt, /Trợ cấp|Thông tin khác/);
    assert.match(prompt, /tủ số 4/);
    return { answer: "Tủ 4", data_sources: ["made up"], actions: [{ path: "/payroll" }] };
  });
  assert.equal(result.data_sources[0].excerpt, "Cất đồng phục vào tủ số 4.");
  assert.equal(result.actions, undefined);
  assert.equal(result.private, true);
  const doc = { id: 2, title: "Tủ đồng phục", body: "Tủ đồng phục. ".repeat(500) };
  const chunks = rankPassages("Tủ đồng phục", "EMPLOYEE", [doc]);
  assert.equal(chunks.length, 3);
  assert.ok(chunks.every(item => item.text.length <= 900));
});

test("saved preferences reach a new conversation without private turns or user IDs", async t => {
  t.mock.method(database, "query", async (sql, params) => {
    assert.match(sql, /WHERE user_id=\$1/);
    assert.deepEqual(params, [123]);
    return { rows: [{ id: 40, content: "Gọi mình là An" }] };
  });
  const history = turn("Quy định bên mình?", "Tài liệu nội bộ", false);
  history[1].private = true;
  assert.deepEqual(chatHistory(history, false), []);
  const result = await answerConversation({ message: "Tên mình là gì?", memoryUserId: 123, history: [] }, async options => {
    const payload = JSON.parse(options.user);
    assert.deepEqual(payload, { message: "Tên mình là gì?", recent_chat: [], preferences: ["Gọi mình là An"] });
    return { answer: "An" };
  });
  assert.equal(result.answer, "An");
});

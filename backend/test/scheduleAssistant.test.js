import assert from "node:assert/strict";
import test from "node:test";

process.env.DATABASE_URL = "postgresql://localhost/qshift_test";
const { default: pool } = await import("../src/config/db.js");
const { answerScheduleQuestion, questionDate, overlaps, calendarAnswer } = await import("../src/services/scheduleChat.service.js");
const { localScheduleInput, validateScheduleInput } = await import("../src/services/scheduleInput.service.js");

const today = "2026-12-31";
const night = { shift_id: 1, shift_name: "Ca đêm", start_time: "22:00:00", end_time: "06:00:00" };
const morning = { shift_id: 2, shift_name: "Ca sáng", start_time: "05:30:00", end_time: "12:00:00" };
const shifts = [night, morning];
const roles = [{ role_id: 10, role_name: "Thu ngân" }];

test("relative dates and explicit calendar dates respect the target year", () => {
  assert.equal(questionDate("ngày mai", today), "2027-01-01");
  assert.equal(questionDate("hôm nay", today), today);
  assert.equal(questionDate("ngày 29 tháng 2 năm 2028", today), "2028-02-29");
  assert.equal(questionDate("29/02/2027", today), "invalid");
  assert.equal(questionDate("5/8", today), "2026-08-05");
  assert.equal(questionDate("ngày 9", today), "2026-12-09");
  assert.equal(questionDate("thứ 7 tuần này", today), "2027-01-02");
  assert.equal(questionDate("Chủ nhật tuần sau", today), "2027-01-10");
});

test("overnight conflicts include adjacent dates but not touching intervals", () => {
  assert.equal(overlaps(night, morning, 1), true);
  assert.equal(overlaps(morning, night, -1), true);
  assert.equal(overlaps(night, morning), false);
  assert.equal(overlaps(night, { ...morning, start_time: "06:00:00" }, 1), false);
});

function chatFixture(t, first = "Nguyễn An", second = "Lê An") {
  const staff = [first, second, "Bình", "Chi", "Dũng", "Hà", "Tú", "Linh", "Khoa"]
    .map((name, i) => ({ employee_id: i+1, name, enabled: i !== 5, status: i === 6 ? "Nghỉ phép" : "ACTIVE", roles: i === 3 ? [] : [10] }));
  const assignments = [
    { ...night, employee_id: 1, status: "PUBLISHED", day_offset: 0, ...roles[0] },
    { ...morning, employee_id: 2, status: "PUBLISHED", day_offset: 1 },
    { ...night, employee_id: 5, status: "DRAFT", day_offset: 0 },
    { ...morning, employee_id: 8, status: "PUBLISHED", day_offset: 0 },
  ];
  t.mock.method(pool, "query", async (sql) => {
    if (sql.includes("FROM employees e")) return { rows: staff };
    if (sql.includes("FROM shifts ORDER")) return { rows: shifts };
    if (sql.includes("FROM roles ORDER")) return { rows: roles };
    if (sql.includes("FROM schedules s")) return { rows: assignments };
    if (sql.includes("FROM employee_availability")) return {
      rows: staff.slice(0, 8).map(({ employee_id }) => ({ employee_id, shift_id: 1 })),
    };
    throw new Error("unexpected query");
  });
  return (message, previous) => answerScheduleQuestion({ today, message, previous });
}

test("casual calendar questions interrupt employee clarification and do not need staff or AI data", async () => {
  const now = { date: today, time: "23:59" };
  const response = await answerScheduleQuestion({ message: "ê mai ngày mấy", today,
    previous: { question: "Ngày mai Minh bận, ai có thể làm thay?", date: "2027-01-01", awaiting: "person" } });
  assert.match(response.answer, /Thứ Sáu.*01\/01\/2027/);
  assert.equal(response.data_sources, undefined);
  assert.match(calendarAnswer("còn hôm qua?", now, response.schedule_context).answer, /30\/12\/2026/);
  assert.match(calendarAnswer("hôm nay thứ mấy vậy?", now).answer, /Thứ Năm.*31\/12\/2026/);
  assert.match(calendarAnswer("thứ 7 tuần này là ngày bao nhiêu", now).answer, /02\/01\/2027/);
  assert.match(calendarAnswer("ngay mot la ngay may", now).answer, /02\/01\/2027/);
  assert.match(calendarAnswer("29/2/2028 thứ mấy?", now).answer, /Thứ Ba/);
  assert.match(calendarAnswer("Tháng 2 năm 2028 có bao nhiêu ngày?", now).answer, /29 ngày/);
  assert.match(calendarAnswer("bây giờ là mấy giờ rồi?", now).answer, /23:59/);
  assert.equal(calendarAnswer("Hôm nay ca làm bắt đầu mấy giờ?", now), null);
});

test("replacement understands middle names and remembers the chosen person on date followups", async t => {
  const chat = chatFixture(t, "Trần Minh Đức");
  const result = await chat("Ngày mai Minh bận, ai có thể làm thay?");
  assert.match(result.answer, /Trần Minh Đức.*01\/01\/2027/);
  assert.match(result.highlights[0], /Bình, Linh/);
  const choose = await chat("Ngày mai ai có thể thay ca?");
  assert.equal(choose.schedule_context.awaiting, "person");
  assert.ok(choose.actions.some(a => a.prompt === "NV 1"));
  const found = await chat("Minh", choose.schedule_context);
  assert.match(found.answer, /Trần Minh Đức/);
  assert.match((await chat("còn hôm nay?", found.schedule_context)).answer, /Trần Minh Đức.*31\/12\/2026/);
});

test("unknown names offer the real roster and repeated names stay selectable by employee ID", async t => {
  const chat = chatFixture(t, "Đào Minh Đức", "Lê Minh");
  const a = await chat("Ngày mai Minh bận, ai có thể làm thay?");
  assert.equal(a.actions.length, 2);
  const b = await chat("Minh", a.schedule_context);
  assert.equal(b.actions.length, 2);
  const full = await chat("Đào Minh Đức", b.schedule_context);
  assert.match(full.answer, /Đào Minh Đức.*01\/01\/2027/);
  const c = await chat("NV1", b.schedule_context);
  assert.match(c.answer, /Đào Minh Đức/);
  const first = await chat("Ngày mai Hương bận, ai có thể làm thay?");
  assert.match(first.answer, /không tìm thấy.*Hương/);
  const retry = await chat("Hương", first.schedule_context);
  assert.match(retry.answer, /không tìm thấy/);
  assert.deepEqual(retry.actions.map(a => a.prompt), ["NV 1", "NV 8"]);
  const selected = await chat(retry.actions[0].prompt, retry.schedule_context);
  assert.match(selected.answer, /Đào Minh Đức.*01\/01\/2027/);
});

test("do not turn a staff member called Mai into a different work date or carry a day into a monthly report", async t => {
  const chat = chatFixture(t, "Trần Mai Anh");
  const choose = await chat("Ai có thể thay ca hôm nay?");
  const answer = await chat("Mai", choose.schedule_context);
  assert.match(answer.answer, /Trần Mai Anh.*31\/12\/2026/);
  const roster = await chat("Lịch ngày mai có ai?");
  assert.match(roster.highlights.join(" "), /Trần Mai Anh/);
  assert.equal(await chat("Ai làm nhiều ca nhất tháng này?", roster.schedule_context), null);
});

test("replacement lookup disambiguates a name and uses only available employees on that exact shift", async (t) => {
  const chat = chatFixture(t);
  const a = await chat("An bận, ai thay thế được?");
  assert.equal(a.schedule_context.awaiting, "date");
  const b = await chat("ngày mai", a.schedule_context);
  assert.equal(b.schedule_context.awaiting, "person");
  assert.equal(b.actions.length, 2);
  const c = await chat(b.actions[0].prompt, b.schedule_context);
  assert.match(c.answer, /Nguyễn An.*01\/01\/2027/);
  assert.match(c.highlights[0], /Thu ngân.*Bình, Linh/);
  assert.match(c.highlights[1], /khác vai trò.*Chi/);
  assert.doesNotMatch(c.highlights.join(" "), /Lê An|Nguyễn An|Dũng|Tú|Hà|Khoa/);
});

test("manager can query registration, roster, role and availability separately", async (t) => {
  const chat = chatFixture(t);
  const free = await chat("Ai rảnh ca đêm hôm nay có vai trò thu ngân?");
  assert.match(free.highlights[0], /Bình, Linh/);
  assert.doesNotMatch(free.highlights[0], /Chi/);
  const followup = await chat("Còn ngày mai?", free.schedule_context);
  assert.match(followup.answer, /01\/01\/2027/);
  assert.match(followup.highlights[0], /Bình, Linh/);
  assert.match((await chat("Hôm nay ai chưa đăng ký ca đêm?")).highlights[0], /Khoa/);
  assert.match((await chat("Ai làm ca đêm 31\/12?")).highlights[0], /Nguyễn An/);
  assert.match((await chat("Ai đã đăng ký ca đêm hôm nay?")).highlights[0], /Dũng/);
  assert.equal((await chat("Giúp tôi xếp lịch tự động")).actions[0].type, "schedule");
  assert.equal(await chat("Tóm tắt lương tháng này"), null);
});

test("guided input supports Vietnamese counts, roles, and safe clarification", () => {
  const parse = (message) => validateScheduleInput(localScheduleInput(message, shifts, roles), shifts, roles);
  const result = parse("Ca sáng 3 người, 1 thu ngân ưu tiên; ca đêm 2 người");
  assert.equal(result.shifts.length, 2);
  assert.equal(result.shifts[0].rules[10].mode, "preferred");
  assert.equal(parse("Mỗi ca 3 người").shifts.length, 2);
  assert.equal(parse("Ca sáng 1 người, 2 thu ngân").shifts.length, 0);
  assert.equal(parse("Ca đêm 1, 1 vai trò lạ").shifts.length, 0);
  assert.equal(validateScheduleInput({ shifts: [{ shift_id: 999, count: 1, roles: [] }] }, shifts, roles).shifts.length, 0);
});

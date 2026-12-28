import ExcelJS from "exceljs";
import webpush from "web-push";
import { runPush, notify } from "../src/services/push.service.js";
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import nodemailer from "nodemailer";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import pool from "../src/config/db.js";
import app from "../src/app.js";
import { applySchema } from "../src/utils/migrate.js";
import { save } from "../src/models/availability.model.js";

test("Qshift API with an isolated PostgreSQL schema", async t => {
  process.env.SMTP_HOST = "smtp.invalid";
  process.env.SMTP_USER = "test@example.invalid";
  process.env.SMTP_PASS = "test";
  let otp;
  const recipients = [];
  t.mock.method(nodemailer, "createTransport", () => ({
    async sendMail({ to, text }) {
      recipients.push(to);
      const code = text.match(/\b\d{6}\b/);
      if (code) otp = code[0];
    },
  }));
  process.env.OPENAI_API_KEY = "";
  process.env.GEMINI_API_KEY = "";
  process.env.JWT_SECRET = randomUUID();
  const client = await pool.connect();
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    server.close();
    try {
      await client.query("ROLLBACK");
    } finally {
      client.release();
      await pool.end();
    }
  });
  await client.query("BEGIN");
  const schema = "qshift_test_" + randomUUID().replaceAll("-", "");
  await client.query("CREATE SCHEMA " + schema);
  await client.query("SET LOCAL search_path TO " + schema);
  await applySchema(client);
  // Emulate an older installation already marked as version 3, within this test schema only.
  await client.query("SAVEPOINT older_market");
  await client.query("ALTER TABLE market_policy RENAME TO saved_market_policy");
  await client.query("ALTER TABLE shift_offers RENAME COLUMN claimant_id TO saved_claimant_id");
  await client.query("DELETE FROM qshift_migrations WHERE version=4");
  await applySchema(client);
  assert.equal((await client.query("SELECT require_review FROM market_policy")).rows[0].require_review, true);
  await client.query("SELECT claimant_id FROM shift_offers");
  await client.query("ROLLBACK TO SAVEPOINT older_market");
  await client.query("UPDATE market_policy SET require_review=false");
  await client.query("DELETE FROM qshift_migrations WHERE version=4");
  await applySchema(client);
  assert.deepEqual((await client.query("SELECT require_review FROM market_policy")).rows, [{require_review:false}]);
  await client.query("UPDATE market_policy SET require_review=true");
  await applySchema(client);
  assert.deepEqual((await client.query("SELECT version FROM qshift_migrations ORDER BY version"))
    .rows.map((row) => row.version), [1, 2, 3, 4, 5, 6, 7, 8, 9]);

  // All requests use the outer transaction, including API transactions via savepoints.
  const commands = { BEGIN: "SAVEPOINT api", COMMIT: "RELEASE SAVEPOINT api", ROLLBACK: "ROLLBACK TO SAVEPOINT api" };
  let pending = Promise.resolve();
  function query(sql, args) {
    const result = pending.then(() => client.query(commands[sql] || sql, args));
    pending = result.catch(() => {});
    return result;
  }
  t.mock.method(pool, "query", query);
  t.mock.method(pool, "connect", async () => ({ query, release() {} }));
  t.mock.method(console, "log", () => {});
  if (!server.listening) await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let admin;
  async function api(path, method = "GET", data, token = admin, expectedStatus) {
    const response = await fetch(base + path, {
      method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(data),
    });
    if (expectedStatus !== undefined) {
      assert.equal(response.status, expectedStatus, `${method} ${path}`);
    } else if (!response.ok) {
      assert.fail(`${method} ${path} ${response.status}: ${await response.text()}`);
    }
    if (path === "/schedules/export") return Buffer.from(await response.arrayBuffer());
    return response.json();
  }
  const login = async (username, password) => (await api("/auth/login","POST",{username,password})).token;
  const password = randomUUID();
  await query("INSERT INTO users(username,password,role) VALUES ('admin',$1,'ADMIN')", [await bcrypt.hash(password, 4)]);
  admin = await login("admin", password);
  assert.ok((await api("/db-check")).success);
  for (const method of ["POST", "GET"]) {
    const dispatch = await fetch(base + "/personal/dispatch", {
      method, headers: { Authorization: "Bearer " + admin },
    });
    assert.equal(dispatch.status, 403);
  }
  const passwordPath = "/users/me/password";
  const adminChange = { currentPassword: password, newPassword: randomUUID() };
  const wrongPassword = await api(passwordPath, "PUT", {
    ...adminChange, currentPassword: randomUUID(),
  }, admin, 400);
  assert.match(wrongPassword.message, /Mật khẩu cũ/);
  await api(passwordPath, "PUT", { ...adminChange, newPassword: "short" }, admin, 400);
  await api(passwordPath, "PUT", adminChange, admin, 200);
  admin = await login("admin", adminChange.newPassword);
  await api("/users/me/password-otp", "POST", {}, admin, 403);
  assert.equal(otp, undefined);
  const employee = async phone => {
    const name = "Test " + phone;
    const { employee } = await api("/employees", "POST", {
      phone, name, email: phone+"@example.invalid", hourly_rate: 25000, birth_date:"2000-01-01", status:"ACTIVE",
    });
    return { ...employee, name };
  };
  const a = await employee("0900000001");
  const b = await employee("0900000002");
  const alice = await login(a.username, a.rawPassword);
  const bob = await login(b.username, b.rawPassword);
  await t.test("QQ retrieves authorized passages and isolates personal memories", async () => {
    const docs = "/ai/library/documents";
    const memory = "/ai/library/memories";
    const ask = (message, token = alice) => api("/ai/employee-chat", "POST", { message }, token);
    const input = { title: "Quy định đồng phục", body: "Đồng phục màu xanh ngọc." };
    await api(docs, "POST", input, alice, 403);
    const doc = await api(docs, "POST", input);
    assert.equal(doc.audience, "ADMIN");
    const detail = docs + "/" + doc.id;
    assert.equal((await api(detail)).body, input.body);
    await api(detail, "GET", undefined, alice, 403);
    await api(detail, "DELETE", undefined, alice, 403);
    const question = "Quy định đồng phục màu gì?";
    assert.doesNotMatch(JSON.stringify(await ask(question)), /xanh ngọc/);
    const managerReference = await api("/ai/manager-chat", "POST", { message: question });
    assert.equal(managerReference.data_sources[0].excerpt, input.body);
    await api(detail, "PUT", { ...input, audience: "ALL", body: "Đồng phục màu đỏ." });
    const answer = await ask(question);
    assert.match(answer.answer, /màu đỏ/);
    assert.equal(answer.data_sources[0].label, input.title);
    await api(detail, "DELETE");
    assert.doesNotMatch(JSON.stringify(await ask(question)), /màu đỏ/);
    assert.match((await ask("Cài Qshift lên màn hình chính kiểu gì?")).answer, /Safari/);
    assert.match((await ask("Bận cả ngày và để trống có giống nhau không?")).answer, /7 ngày/);
    await ask("Ghi nhớ: Mình thích màu tím.");
    const [personalMemory] = await api(memory, "GET", undefined, alice);
    assert.equal(personalMemory.content, "Mình thích màu tím.");
    assert.deepEqual(await api(memory, "GET", undefined, bob), []);
    await api(memory + "/" + personalMemory.id, "DELETE", undefined, bob, 404);
    assert.deepEqual((await ask("QQ nhớ gì về mình?")).highlights, [personalMemory.content]);
    await api(memory + "/" + personalMemory.id, "DELETE", undefined, alice);
    assert.deepEqual((await ask("QQ nhớ gì về mình?")).highlights, []);
    await api(memory, "POST", { content: "x".repeat(241) }, alice, 400);
    await api(memory, "POST", { content: "Gọi mình là An", user_id: a.user_id }, bob);
    assert.deepEqual(await api(memory, "GET", undefined, alice), []);
  });
  assert.equal((await api("/users")).length, 3);
  const rosterWithImages = await api("/employees");
  assert.equal(rosterWithImages[0].hourly_rate, "25000.00");
  assert.deepEqual(await api("/employees?compact=1"), rosterWithImages.map(({ avatar_url: _avatar, ...row }) => row));
  assert.equal((await api("/employees/me","GET",undefined,alice)).birth_date, "2000-01-01");
  await api("/employees/me/email-preferences","PUT",{schedule:false},alice);
  assert.equal((await api("/employees/me/email-preferences","GET",undefined,alice)).schedule,false);
  const newPassword = randomUUID();
  const employeeChange = { currentPassword: a.rawPassword, newPassword };
  const missingOtp = await api(passwordPath, "PUT", employeeChange, alice, 400);
  assert.match(missingOtp.message, /OTP/);
  await api("/users/me/password-otp","POST",{},alice);
  assert.ok(otp);
  const invalidOtp = await api(passwordPath, "PUT", { ...employeeChange, otp: "000000" }, alice, 400);
  assert.match(invalidOtp.message, /OTP/);
  await api(passwordPath, "PUT", { ...employeeChange, otp }, alice, 200);
  assert.ok(await login(a.username,newPassword));
  const usedOtp = await api(passwordPath, "PUT", {
    currentPassword: newPassword, newPassword: randomUUID(), otp,
  }, alice, 400);
  assert.match(usedOtp.message, /OTP/);
  const denied = await fetch(base+"/users",{headers:{Authorization:"Bearer "+alice}});
  assert.equal(denied.status,403);
  await api("/shifts","POST",{shift_name:"Night",start_time:"22:00",end_time:"06:00"});
  const [{ shift_id }] = await api("/shifts");
  const { role_id } = await api("/roles","POST",{role_name:"Test role"});
  for (let i=0; i<2; i++) await api(`/roles/employee/${a.employee_id}`,"POST",{role_id});
  await api(`/roles/shift/${shift_id}`,"POST",{requirements:[{role_id,day_of_week:1,required_count:1}]});
  assert.equal((await api("/roles/employee-assignments")).length,1);

  const date = days => new Date(Date.now() + 7*3600000 + days*86400000).toISOString().slice(0,10);
  const work_date = date(1);
  const [year, month] = work_date.split("-").map(Number);
  const period = {month,year};
  const shift = {employee_id:a.employee_id, shift_id, work_date, role_id};
  await query("SAVEPOINT push_settings");
  const settings = "/notifications/push-policy";
  await api(settings, "GET", undefined, alice, 403);
  await api(settings, "PATCH", { attendance: false }, alice, 403);
  for (const input of [{}, { attendance: "false" }, { unknown: false }, []]) {
    await api(settings, "PATCH", input, admin, 400);
  }
  assert.equal((await api(settings)).attendance, true);
  const policy = await api(settings, "PATCH", { attendance: false });
  assert.equal(policy.attendance, false);
  assert.equal(policy.reminder, true);
  assert.equal((await api(settings)).availability, true);
  const events = [];
  let fail = false;
  const delivery = t.mock.method(webpush, "sendNotification", async (device, payload, options) => {
    if (fail === "expired") throw Object.assign(new Error("Expired"), { statusCode: 410 });
    if (fail) throw Object.assign(new Error("Network"), { statusCode: 503 });
    events.push({ endpoint: device.endpoint, urgency: options.urgency, ...JSON.parse(payload) });
  });
  const env = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"];
  const previous = env.map(key => process.env[key]);
  for (const key of env) process.env[key] = "test";
  await query(`INSERT INTO push_devices(user_id,endpoint,keys,minutes)
    SELECT user_id,'test-'||employee_id,'{}',30 FROM employees`);
  const sendRequest = () => api("/notifications/send", "POST", { ...period, employee_id: a.employee_id });
  await sendRequest();
  assert.equal(events.length, 1);
  assert.equal(events[0].endpoint, "test-" + a.employee_id);
  assert.match(events[0].title, /nhập lịch rảnh/);
  assert.ok(events[0].body.includes(month + "/" + year));
  assert.equal(events[0].path, "/availabilityPage?month=" + month + "&year=" + year);
  await sendRequest();
  await runPush();
  assert.equal(events.length, 1);
  const [{ id: requestId }] = (await query("SELECT id FROM availability_requests")).rows;
  const remind = () => api("/availability/requests/" + requestId + "/remind", "POST", {});
  await remind();
  assert.equal(events.length, 2);
  assert.match(events[1].title, /Nhắc/);
  fail = true;
  await remind();
  fail = false;
  await runPush();
  await runPush();
  assert.equal(events.length, 3);
  await api(settings, "PATCH", { availability: false });
  await remind();
  await runPush();
  assert.equal(events.length, 3);
  assert.equal((await query("SELECT count(*) AS n FROM notifications WHERE type='AVAILABILITY_FILL_REMINDER'")).rows[0].n, 3);
  // The test uses one outer transaction with a fixed now(). Move the muted event before re-enabling.
  await query("UPDATE notifications SET created_at=now()-interval '1 minute' WHERE notification_id=(SELECT max(notification_id) FROM notifications)");
  await query("UPDATE push_devices SET subscribed_at=now()-interval '1 day'");
  await api(settings, "PATCH", { availability: true });
  await runPush();
  assert.equal(events.length, 3);
  await notify("INSERT INTO notifications(user_id,type,message) SELECT user_id,'ATTENDANCE_LATE_REJECTED','test' FROM employees WHERE employee_id=$1", [a.employee_id]);
  await runPush();
  assert.equal(events.length, 3);
  await notify("INSERT INTO notifications(user_id,type,message) SELECT user_id,'PAYROLL_ADJUSTMENT','123456' FROM employees WHERE employee_id=$1", [a.employee_id]);
  assert.equal(events.at(-1).path, "/payroll");
  assert.ok(!events.at(-1).body.includes("123456"));
  const post = await api("/schedules", "POST", { ...shift, status: "DRAFT" });
  assert.equal(events.length, 4);
  await api("/schedules/" + post.schedule_id, "PUT", shift);
  assert.equal(events.at(-1).path, "/shifts?date=" + work_date);
  await api("/schedules/" + post.schedule_id, "DELETE");
  assert.equal(events.length, 6);
  await api("/schedules/publish", "POST", { ...period, shifts: [shift] });
  assert.equal(events.length, 8);
  assert.equal(events.at(-1).path, "/shifts?date=" + work_date.slice(0, 8) + "01");
  await runPush();
  assert.equal(events.length, 8);
  const probe = { endpoint: "test-" + a.employee_id, probe: "1234567890123" };
  await api("/personal/push/test", "POST", probe, bob, 404);
  const probeResult = await fetch(base + "/personal/push/test", {
    method: "POST", headers: { Authorization: "Bearer " + alice, "Content-Type": "application/json" },
    body: JSON.stringify(probe),
  });
  assert.equal(probeResult.status, 204);
  assert.equal(events.at(-1).tag, "test:" + probe.probe);
  assert.equal(events.at(-1).urgency, "high");
  fail = "expired";
  await api("/personal/push/test", "POST", probe, alice, 410);
  await api("/personal/push/test", "POST", probe, alice, 404);
  delivery.mock.restore();
  env.forEach((key, i) => {
    if (previous[i] === undefined) delete process.env[key];
    else process.env[key] = previous[i];
  });
  await query("ROLLBACK TO SAVEPOINT push_settings");
  await query("SAVEPOINT no_mailbox");
  await query("UPDATE employees SET email='  ' WHERE employee_id=$1", [b.employee_id]);
  const before = recipients.length;
  const skip = await api("/notifications/send","POST",{...period,employee_id:b.employee_id});
  assert.equal(skip.emailSkipped,1);
  assert.equal(skip.emailMissing,1);
  assert.equal(recipients.length,before);
  assert.ok((await api("/notifications","GET",undefined,bob)).some(item=>item.type==="AVAILABILITY_FILL_REQUEST"));
  await query("ROLLBACK TO SAVEPOINT no_mailbox");
  const sent = await api("/notifications/send","POST",{...period,employee_id:a.employee_id});
  assert.equal(sent.emailSent,1);
  assert.equal(recipients.at(-1),"0900000001@example.invalid");
  const qqWeek = await api("/ai/employee-chat","POST",{message:"Mình rảnh tất cả các buổi tối, riêng thứ 7 và chủ nhật rảnh cả ngày. Ngày 15 mình bận."},alice);
  assert.equal(qqWeek.actions[0].availability.time,"toi");
  assert.deepEqual(qqWeek.actions[0].availability.except,[15]);
  assert.equal(qqWeek.actions[0].availability.weekend,true);
  await api("/availability/request","POST",{...period,data:[{date:work_date,shift_id}]},alice);
  const [request] = await api("/availability/requests/all");
  assert.equal(request.data[0].date,work_date);
  await assert.rejects(save({...period,employee_id:a.employee_id,availability:[{date:work_date,shift_id:-1}]}),{code:"23503"});
  assert.equal((await api(`/availability/${a.employee_id}?month=${month}&year=${year}`))[0].date,work_date);
  const availabilityPath = `/schedules/availability/${month}/${year}`;
  const eligible = await api(availabilityPath);
  const { raw_records, ...summaryAvailability } = eligible;
  assert.ok(raw_records.length);
  assert.deepEqual(await api(availabilityPath + "?compact=1"), summaryAvailability);
  assert.ok(eligible.employees.some(person => person.employee_id === a.employee_id));
  assert.ok(eligible.employee_roles[a.employee_id].some(role => role.role_id === role_id));
  await api("/schedules/settings","POST",{balance_scheduling:true,prefer_consecutive_shifts:false});
  assert.equal((await api("/schedules/settings")).balance_scheduling,true);
  const generated = await api("/schedules/auto-generate","POST",{
    ...period, shifts:[{shift_id, required_employees:1}], detailed_requirements:{[work_date]:{[shift_id]:1}},
    availability:{[a.employee_id]:{[work_date]:[shift_id]}}, constraints:{},
  });
  assert.ok(generated.generated_shifts.length);
  assert.equal(generated.scheduling_settings.balance_scheduling,true);
  assert.equal(generated.scheduling_settings.prefer_consecutive_shifts,false);
  const other = await api("/roles", "POST", { role_name: "Unstaffed role" });
  const generateWithRole = (mode, required_count = 1, status = 200) =>
    api("/schedules/auto-generate", "POST", {
      ...period,
      shifts: [{ shift_id, required_employees: 1 }],
      detailed_requirements: { [work_date]: { [shift_id]: 1 } },
      role_requirements: {
        [shift_id]: { [other.role_id]: { mode, required_count, role_name: "Unstaffed role" } },
      },
    }, admin, status);
  const strict = await generateWithRole("required");
  assert.equal(strict.generated_shifts.length, 0);
  assert.equal(strict.stats.role_unfulfilled, 1);
  const flexible = await generateWithRole("preferred");
  assert.equal(flexible.generated_shifts[0].employee_id, a.employee_id);
  assert.equal(flexible.generated_shifts[0].role_id, null);
  assert.equal(flexible.stats.role_unfulfilled, 0);
  const overflow = await generateWithRole("required", 2, 400);
  assert.match(overflow.message, /Night.*2 vị trí/);
  const templatePath = "/schedules/role-templates";
  const daily = { [shift_id]: { [role_id]: { mode: "required", required_count: 1, role_name: "Test role" } } };
  const template = { name: "Night", plan: { base: {}, days: { [work_date.slice(-2)]: daily } } };
  await api(templatePath, "GET", undefined, alice, 403);
  await api(templatePath, "POST", { name: "Invalid", plan: { base: {}, days: { 32: daily } } }, admin, 400);
  const saved = await api(templatePath, "POST", template, admin, 201);
  await api(templatePath, "POST", template, admin, 409);
  const [stored] = await api(templatePath);
  assert.deepEqual(stored.plan, template.plan);
  const byDate = await api("/schedules/auto-generate", "POST", {
    ...period, shifts: [{ shift_id }], detailed_requirements: { [work_date]: { [shift_id]: 1 } },
    role_requirements: {}, daily_role_requirements: { [work_date]: stored.plan.days[work_date.slice(-2)] },
  });
  assert.equal(byDate.generated_shifts[0].role_name, "Test role");
  await api(templatePath + "/" + saved.template_id, "DELETE");
  const weekday = new Date(work_date + "T00:00:00Z").getUTCDay() || 7;
  const full = {
    base: {}, weekdays: { [weekday]: daily }, days: {},
    staffing: { base: { [shift_id]: 3 }, weekdays: { [weekday]: { [shift_id]: 1 } }, days: {} },
  };
  const scheduleTemplate = await api(templatePath, "POST", { name: "Full", plan: full }, admin, 201);
  const [reloaded] = await api(templatePath);
  assert.deepEqual(reloaded.plan, full);
  const byWeekday = await api("/schedules/auto-generate", "POST", {
    ...period, shifts: [{ shift_id }], detailed_requirements: { [work_date]: reloaded.plan.staffing.weekdays[weekday] },
    role_requirements: {}, weekday_role_requirements: reloaded.plan.weekdays,
  });
  assert.equal(byWeekday.generated_shifts[0].role_name, "Test role");
  const previewPath = "/ai/preview-assist";
  const preview = {
    ...period, message: "Ca Night nếu thiếu người thì điền nhân viên " + a.name + " vào",
    generated_shifts: [], assignment_details: byWeekday.assignment_details,
  };
  await api(previewPath, "POST", preview, alice, 403);
  await api(previewPath, "POST", { ...preview, month: 13 }, admin, 400);
  const recommendation = await api(previewPath, "POST", preview);
  assert.equal(recommendation.additions.length, 1);
  assert.equal(recommendation.additions[0].employee_id, a.employee_id);
  assert.equal(recommendation.additions[0].role_id, role_id);
  assert.equal(recommendation.additions[0].registered, true);
  assert.equal((await query("SELECT * FROM schedules")).rows.length, 0);
  await api(templatePath + "/" + scheduleTemplate.template_id, "DELETE");
  assert.deepEqual(await api(templatePath), []);
  const draft = await api("/schedules/drafts","POST",{...period,name:"Test",shifts:[shift]});
  assert.equal((await api("/schedules/drafts/list"))[0].shift_count,1);
  await api("/schedules/drafts/"+draft.draft_id);
  const publish = (shifts, extra = {}, status = 400) =>
    api("/schedules/publish", "POST", { ...period, shifts, ...extra }, admin, status);
  const early = (await query("INSERT INTO shifts(shift_name,start_time,end_time) VALUES ('Early','05:00','08:00') RETURNING shift_id")).rows[0];
  await publish([shift, shift]);
  await publish([{ ...shift, role_id: other.role_id }]);
  await publish([shift], { supplemental_requests: [{ shift_id: 99999, work_date }] });
  assert.equal((await query("SELECT * FROM schedules")).rowCount, 0);
  assert.equal((await query("SELECT * FROM notifications WHERE type='SCHEDULE_PUBLISHED'")).rowCount, 0);
  {
    await query("SAVEPOINT reserve_lifecycle");
    await query("INSERT INTO employee_availability(employee_id,shift_id,work_date) VALUES ($1,$2,$3)",
      [b.employee_id, shift_id, work_date]);
    await api("/schedules/settings", "POST", { reserve_count: 1 });
    assert.equal((await api("/schedules/settings")).reserve_count, 1);
    const auto = { ...period, shifts: [{ shift_id }], detailed_requirements: { [work_date]: { [shift_id]: 1 } },
      role_requirements: { [shift_id]: { [role_id]: { mode: "required", required_count: 1 } } } };
    await api("/schedules/auto-generate", "POST", { ...auto, reserve_count: -1 }, admin, 400);
    assert.equal((await api("/schedules/auto-generate", "POST", { ...auto, reserve_count: 0 })).generated_shifts.length, 1);
    const roster = await api("/schedules/auto-generate", "POST", auto);
    assert.equal(roster.stats.total_shifts, 1);
    assert.equal(roster.generated_shifts.find(row => row.is_reserve).employee_id, b.employee_id);
    const named = { ...period, name: "Backups", shifts: roster.generated_shifts };
    const saved = await api("/schedules/drafts", "POST", named);
    assert.equal(saved.count, 1);
    const path = "/schedules/drafts/" + saved.draft_id;
    await api(path, "PUT", named);
    const { items } = await api(path);
    assert.equal(items.filter(row => row.is_reserve).length, 1);
    await publish(items, {}, 200);
    const queryPeriod = "?" + new URLSearchParams(period);
    const calendar = await api("/schedules/current" + queryPeriod, "GET", undefined, bob);
    assert.equal(calendar.length, 2);
    const backup = calendar.find(row => row.is_reserve);
    assert.equal(backup.employee_id, b.employee_id);
    await t.test("shared card notes and private calendar indicators", async () => {
      await query("SAVEPOINT calendar_notes");
      const primary = calendar.find(row => !row.is_reserve);
      const path = "/schedules/" + primary.schedule_id + "/note";
      const cards = token => api("/schedules/current" + queryPeriod + "&calendar=1", "GET", undefined, token);
      const read = async token => (await cards(token)).find(row => !row.is_reserve);
      const note = "Bàn giao\nChìa khóa 🔑";
      await api(path, "PUT", {card_note:note}, alice, 403);
      await api(path, "PUT", {card_note:123}, admin, 400);
      await api(path, "PUT", {card_note:"a".repeat(2001)}, admin, 400);
      await api("/schedules/2147483647/note", "PUT", {card_note:note}, admin, 404);
      await api(path, "PUT", {card_note:" " + note + " "});
      await api("/schedules/" + backup.schedule_id + "/note", "PUT", {card_note:"Dự phòng"});
      await query("INSERT INTO payroll_adjustments(employee_id,work_date,type,amount) VALUES ($1,$2,'BONUS',5000),($1,$2,'PENALTY',1000)",
        [primary.employee_id,work_date]);
      await query("INSERT INTO attendance(employee_id,schedule_id,check_in) VALUES ($1,$2,now())", [primary.employee_id, primary.schedule_id]);
      assert.equal((await cards(alice)).find(row => row.is_reserve).card_note, "Dự phòng");
      const other = await read(bob);
      assert.equal(other.card_note, note);
      assert.equal(other.adjustment, null);
      assert.equal(other.checked_in, null);
      for (const token of [alice, admin]) {
        const own = await read(token);
        assert.equal(own.checked_in, true);
        assert.equal(Number(own.adjustment), 4000);
      }
      await api(path, "PUT", {card_note:"Đã bàn giao"});
      assert.equal((await read(bob)).card_note, "Đã bàn giao");
      await api(path, "PUT", {card_note:"  "});
      assert.equal((await read(alice)).card_note, null);
      await query("UPDATE schedules SET status='DRAFT' WHERE schedule_id=$1", [primary.schedule_id]);
      await api(path, "PUT", {card_note:note}, admin, 404);
      await query("ROLLBACK TO SAVEPOINT calendar_notes");
    });
    const getBobStats = async () => (await api("/schedules/stats" + queryPeriod)).stats.find(r => r.employee_id === b.employee_id);
    assert.equal((await getBobStats()).total_shifts, 0);
    assert.equal((await getBobStats()).total_hours, "0.00");
    assert.equal((await api("/personal/today","GET",undefined,bob)).shifts.length, 0);
    const feed = await fetch(base + "/personal/calendar.ics?" + new URLSearchParams({ from: work_date, to: work_date }),
      { headers: { Authorization: "Bearer " + bob } });
    assert.match(await feed.text(), /SUMMARY:Night · Dự phòng/);
    const exported = await api("/schedules/export/preview", "POST", { startDate: work_date, endDate: work_date });
    assert.equal(exported.summary.scheduledCount, 1);
    assert.ok(JSON.stringify(exported.days).includes("Dự phòng"));
    await publish([{ ...shift, employee_id: b.employee_id, role_id: null }]);
    await api("/schedules/" + backup.schedule_id, "PUT", { ...backup, status: "PUBLISHED" });
    assert.equal((await getBobStats()).total_shifts, 1);
    await query("ROLLBACK TO SAVEPOINT reserve_lifecycle");
  }
  await query("SAVEPOINT combined_publication");
  const combined = await publish([shift], {
    supplemental_requests: [{ shift_id, work_date, role_id, count: 2 }],
  }, 200);
  assert.equal(combined.supplemental_requests_created, 2);
  assert.equal((await query("SELECT * FROM schedules WHERE status='PUBLISHED'")).rowCount, 1);
  assert.equal((await query("SELECT * FROM supplemental_shift_requests WHERE role_id=$1", [role_id])).rowCount, 2);
  await query("ROLLBACK TO SAVEPOINT combined_publication");
  await query("UPDATE employees SET status='Nghỉ phép' WHERE employee_id=$1", [a.employee_id]);
  await publish([shift]);
  const onLeave = await api(availabilityPath);
  assert.ok(!onLeave.employees.some(person => person.employee_id === a.employee_id));
  assert.equal(onLeave.availability[a.employee_id], undefined);
  const leave = await api("/schedules/auto-generate","POST", {
    ...period, shifts: [{shift_id}], detailed_requirements:{[work_date]:{[shift_id]:1}}, role_requirements:{},
  });
  assert.equal(leave.generated_shifts.length, 0);
  await query("UPDATE employees SET status='ACTIVE' WHERE employee_id=$1", [a.employee_id]);
  await query("INSERT INTO schedules(employee_id,shift_id,work_date,status) VALUES ($1,$2,'2030-12-31','PUBLISHED')", [a.employee_id,shift_id]);
  await query("INSERT INTO employee_availability(employee_id,shift_id,work_date) VALUES ($1,$2,'2031-01-01')", [a.employee_id,early.shift_id]);
  const january = {month:1,year:2031};
  const boundary = await api("/schedules/auto-generate","POST",{
    ...january, shifts:[early], detailed_requirements:{"2031-01-01":{[early.shift_id]:1}}, role_requirements:{},
  });
  assert.equal(boundary.generated_shifts.length, 0);
  const clash = { ...early, work_date:"2031-01-01", employee_id:a.employee_id };
  await publish([clash], january);
  await api("/schedules","POST",clash,admin,400);
  await query("DELETE FROM schedules WHERE work_date='2030-12-31'");
  await query("DELETE FROM employee_availability WHERE work_date='2031-01-01'");
  await query("DELETE FROM shifts WHERE shift_id=$1", [early.shift_id]);
  await api("/schedules/publish","POST",{...period, shifts:[shift]});
  await api("/schedules", "POST", { ...shift, role_id: null }, admin, 400);
  await query("SAVEPOINT reminders");
  await query(`INSERT INTO push_devices(user_id,endpoint,keys,minutes) SELECT user_id,'mock-device','{}',30
    FROM employees WHERE employee_id=$1`,[a.employee_id]);
  const reminderId = (await query(`INSERT INTO shifts(shift_name,start_time,end_time)
    SELECT 'Nhắc', (localtime_vn+interval '20 minutes')::time, (localtime_vn+interval '1 hour')::time
    FROM (SELECT now() AT TIME ZONE 'Asia/Ho_Chi_Minh' AS localtime_vn) t RETURNING shift_id`)).rows[0].shift_id;
  await query(`INSERT INTO schedules(employee_id,shift_id,work_date,status)
    VALUES($1,$2,((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')+interval '20 minutes')::date,'PUBLISHED')`,[a.employee_id,reminderId]);
  const pushed = [];
  const mockDelivery = (_,body) => pushed.push(body);
  await api(settings, "PATCH", { reminder: false });
  await runPush(mockDelivery);
  assert.equal(pushed.some(msg => msg.includes("Ca sắp tới")), false);
  await api(settings, "PATCH", { reminder: true, attendance: false });
  const platform = process.env.VERCEL;
  process.env.VERCEL = "1";
  for (const key of env) process.env[key] = "test";
  const fallback = t.mock.method(webpush, "sendNotification", async (_, payload) => pushed.push(JSON.parse(payload).body));
  await api("/notifications?summary=1", "GET", undefined, alice);
  assert.equal(pushed.filter(msg => msg.includes("Ca sắp tới")).length,1);
  fallback.mock.restore();
  if (platform === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = platform;
  env.forEach((key, i) => {
    if (previous[i] === undefined) delete process.env[key];
    else process.env[key] = previous[i];
  });
  await runPush(mockDelivery);
  await runPush(mockDelivery);
  assert.equal(pushed.filter(msg => msg.includes("Ca sắp tới")).length,1);
  await query(`UPDATE shifts SET start_time=((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '10 minutes')::time
    WHERE shift_id=$1`, [reminderId]);
  await query(`UPDATE schedules SET work_date=((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '10 minutes')::date
    WHERE shift_id=$1`, [reminderId]);
  await runPush(mockDelivery);
  assert.equal(pushed.some(msg => msg.includes("chấm vào")),false);
  await api(settings, "PATCH", { attendance: true });
  await runPush(mockDelivery);
  assert.equal(pushed.filter(msg => msg.includes("chấm vào")).length,1);
  await query("ROLLBACK TO SAVEPOINT reminders");
  const home = await api("/personal/today","GET",undefined,alice);
  assert.equal(home.shifts.length,1);
  assert.equal(home.shifts[0].work_date,work_date);
  await t.test("calendar range, subscription refresh, sharing and independent revocation", async () => {
    const links = "/personal/calendar/links";
    const range = { from: work_date, to: work_date };
    const other = { from: date(2), to: date(2) };
    await api(links, "GET", undefined, admin, 403);
    await api(links + "/invalid", "PUT", range, alice, 400);
    for (const bad of [{}, { from: date(2), to: work_date }, { from: "2027-02-29", to: "2027-03-01" }]) {
      await api(links + "/share", "PUT", bad, alice, 400);
    }
    const personal = await api(links + "/personal", "PUT", range, alice);
    const share = await api(links + "/share", "PUT", range, alice);
    assert.notEqual(share.path, personal.path);
    assert.ok(share.path.endsWith(".ics"));
    assert.deepEqual(await api(links, "GET", undefined, alice), { personal, share });
    assert.deepEqual(await api(links, "GET", undefined, bob), {});
    const load = link => fetch(base + link.path);
    const event = await load(personal);
    assert.match(event.headers.get("content-type"), /text\/calendar/);
    const calendar = await event.text();
    assert.match(calendar, /BEGIN:VEVENT/);
    assert.match(calendar, /DTEND:/);
    assert.equal((calendar.match(/BEGIN:VEVENT/g) || []).length, 1);
    assert.ok(!calendar.includes(a.name));
    assert.equal(await (await load(share)).text(), calendar);
    const invalid = share.path.replace(/.(?=\.ics$)/, x => x === "a" ? "b" : "a");
    assert.equal((await fetch(base + invalid)).status, 404);
    const download = dates => fetch(base + "/personal/calendar.ics?" + new URLSearchParams(dates),
      { headers: { Authorization: "Bearer " + alice } });
    assert.equal(await (await download(range)).text(), calendar);
    assert.equal((await download({ from: work_date })).status, 400);
    assert.doesNotMatch(await (await download(other)).text(), /BEGIN:VEVENT/);
    const updated = await api(links + "/personal", "PUT", other, alice);
    assert.equal(updated.path, personal.path);
    assert.doesNotMatch(await (await load(personal)).text(), /BEGIN:VEVENT/);
    assert.equal(await (await load(share)).text(), calendar);
    const replacement = await api(links + "/share", "PUT", other, alice);
    assert.equal((await load(share)).status, 404);
    assert.doesNotMatch(await (await fetch(base + replacement.path + "?" + new URLSearchParams(range))).text(), /BEGIN:VEVENT/);
    const revoke = (purpose, token) => fetch(base + links + "/" + purpose,
      { method: "DELETE", headers: { Authorization: "Bearer " + token } });
    await revoke("share", bob);
    assert.equal((await load(replacement)).status, 200);
    await revoke("share", alice);
    assert.equal((await load(replacement)).status, 404);
    assert.equal((await load(personal)).status, 200);
    await revoke("personal", alice);
    assert.equal((await load(personal)).status, 404);
  });
  const feed = await api("/personal/calendar","POST",{},alice);
  const readFeed = () => fetch(base + feed.path);
  const file = await (await readFeed()).text();
  assert.match(file, /BEGIN:VEVENT/);
  assert.ok(file.includes("DTSTART:" + work_date.replaceAll("-","") + "T150000Z"));
  assert.ok(file.includes("DTEND:" + work_date.replaceAll("-","") + "T230000Z"));
  assert.ok(!file.includes(a.name));
  await fetch(base + "/personal/calendar", {method:"DELETE", headers:{ Authorization: "Bearer "+alice }});
  assert.equal((await readFeed()).status,404);
  await query("SAVEPOINT market");
  await query("INSERT INTO employee_role_assignments(employee_id,role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",[b.employee_id,role_id]);
  const market = (token, path="", method="GET", body) => fetch(base + "/market"+path,{
    method, headers:{"Content-Type":"application/json",Authorization:"Bearer "+token}, body:JSON.stringify(body)
  });
  const myShift = (await (await market(alice)).json()).mine[0];
  assert.equal((await market(alice,"/offer","POST",{schedule_id:myShift.schedule_id})).status,204);
  const offer = (await (await market(bob)).json()).rows[0];
  assert.equal((await market(bob,"/"+offer.id+"/claim","POST")).status,200);
  assert.equal((await market(alice,"/"+offer.id+"/approve","POST")).status,403);
  assert.equal((await market(admin,"/"+offer.id+"/approve","POST")).status,200);
  assert.equal((await api("/personal/today","GET",undefined,bob)).shifts.length,1);
  assert.equal((await market(bob,"/"+offer.id+"/claim","POST")).status,400);
  assert.equal((await market(admin,"/policy","PUT",{require_review:false})).status,204);
  assert.equal((await market(bob,"/offer","POST",{schedule_id:myShift.schedule_id})).status,204);
  const direct = (await (await market(alice)).json()).rows[0];
  assert.equal((await market(alice,"/"+direct.id+"/claim","POST")).status,200);
  assert.equal((await api("/personal/today","GET",undefined,alice)).shifts.length,1);
  await query("ROLLBACK TO SAVEPOINT market");
  const taken = await api(previewPath, "POST", preview);
  assert.equal(taken.additions.length, 0);
  assert.match(taken.report[0].detail, /Trùng giờ/);
  const range = {startDate:work_date,endDate:date(2)};
  const filter = "?" + new URLSearchParams(range);
  const [published] = await api("/schedules/current"+filter);
  assert.equal(published.work_date,work_date);
  const chat = (message, schedule_context) =>
    api("/ai/manager-chat", "POST", { message, schedule_context });
  const tomorrowLabel = work_date.split("-").reverse().join("/");
  const choosePerson = await chat("Ngày mai Minh bận, ai có thể làm thay?");
  assert.equal(choosePerson.schedule_context.awaiting, "person");
  const retryName = await chat("Minh", choosePerson.schedule_context);
  assert.ok(retryName.actions.some(action => action.prompt === "NV " + a.employee_id));
  const calendar = await chat("ê mai ngày mấy", retryName.schedule_context);
  assert.ok(calendar.answer.includes(tomorrowLabel));
  assert.equal(calendar.data_sources, undefined);
  const lateGuide = await api("/ai/employee-chat","POST",{message:"Kẹt xe, mình xin trễ 20 phút"},alice);
  assert.match(lateGuide.actions[0].path,/late=20/);
  const myDay = await api("/ai/employee-chat", "POST", { message: "Mai thứ mấy?" }, alice);
  assert.ok(myDay.answer.includes(tomorrowLabel));
  const personal = await api("/ai/employee-chat", "POST", { message: "Mai tôi làm ca nào?" }, alice);
  assert.ok(personal.highlights.some(line => line.includes("Night")));
  const mySchedule = await api("/ai/employee-chat", "POST", { message: "Hôm nay mình làm ca nào?" }, alice);
  const followSchedule = await api("/ai/employee-chat", "POST", {
    message: "Còn mai?", schedule_context: mySchedule.schedule_context,
  }, alice);
  assert.ok(followSchedule.highlights.some(line => line.includes("Night")));
  const casual = await api("/ai/employee-chat", "POST", { message: "tui có đẹp k" }, alice);
  assert.equal(casual.conversation, true);
  const followChat = await api("/ai/employee-chat", "POST", {
    message: "Sao bạn biết?",
    history: [{ role: "user", content: "tui có đẹp k" }, { role: "assistant", content: casual.answer, conversation: true }],
  }, alice);
  assert.match(followChat.answer, /tin nhắn/);
  const otherQuestion = await chat("Câu hỏi chưa rõ nội dung");
  assert.doesNotMatch(otherQuestion.answer, /đã nhận câu hỏi|0 ca và 0 nhân viên/);
  assert.deepEqual(otherQuestion.data_sources, []);
  await api("/ai/manager-chat", "POST", { message: "Ai rảnh hôm nay?" }, alice, 403);
  await api("/ai/schedule-input", "POST", { message: "Night 2" }, alice, 403);
  const input = await api("/ai/schedule-input", "POST", { message: "Night 3 người, 1 Test role" });
  assert.equal(input.shifts[0].count, 3);
  assert.equal(input.shifts[0].rules[role_id].mode, "required");
  const ask = await chat("Nhân viên " + a.name + " bận, ai có thể thay thế?");
  assert.equal(ask.schedule_context.awaiting, "date");
  const noReplacement = await chat(work_date, ask.schedule_context);
  assert.match(noReplacement.highlights[0], /Chưa có người đúng vai trò/);
  await query("INSERT INTO employee_availability (employee_id, shift_id, work_date) VALUES ($1,$2,$3)",
    [b.employee_id, shift_id, work_date]);
  await query("INSERT INTO employee_role_assignments (employee_id, role_id) VALUES ($1,$2)", [b.employee_id, role_id]);
  const replacement = await chat(`Ngày ${work_date} nhân viên ${a.name} bận, có nhân viên nào khác thay thế không?`);
  assert.ok(replacement.highlights[0].includes(b.name));
  assert.ok(!replacement.highlights[0].includes(a.name));
  const free = await chat("Ai đã đăng ký nhưng chưa được xếp ca ngày " + work_date + "?");
  assert.ok(free.highlights[0].includes(b.name));
  assert.ok(!free.highlights[0].includes(a.name));
  const duty = await chat("Ai làm ngày " + work_date + "?");
  assert.ok(duty.highlights[0].includes(a.name));
  assert.ok(!duty.highlights[0].includes(b.name));
  await query("DELETE FROM employee_availability WHERE employee_id=$1", [b.employee_id]);
  await query("DELETE FROM employee_role_assignments WHERE employee_id=$1", [b.employee_id]);
  assert.equal((await api("/schedules/stats"+filter)).stats[0].total_hours,"8.00");
  assert.equal((await api("/schedules/export/preview","POST",range)).summary.scheduledCount,1);
  assert.equal((await api("/schedules/export","POST",range)).toString("ascii",0,2),"PK");
  {
    const draft = { ...range, rows: [
      { work_date, shift_id, employee_name:"Lan" },
      { work_date, shift_id, employee_name:"Hiền", is_reserve:true },
    ], gaps: [{ work_date, shift_id, count:2 }] };
    const preview = await api("/schedules/export/preview","POST",{ ...range, draft });
    assert.equal(preview.summary.scheduledCount,1);
    assert.deepEqual(preview.days[0].assignments[shift_id],["LAN","?","?","HIỀN (Dự phòng)"]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await api("/schedules/export","POST",{ ...range, draft }));
    const cells = book.worksheets[0].getSheetValues().flat();
    assert.equal(cells.filter(value => value === "?").length,2);
    assert.ok(cells.includes("HIỀN (Dự phòng)"));
    assert.ok(!JSON.stringify(await api("/schedules/export/preview","POST",range)).includes('"?"'));
    const empty = await api("/schedules/export/preview","POST",{ ...range, draft:{...draft,rows:[],gaps:[]} });
    assert.equal(empty.summary.scheduledCount,0);
    assert.deepEqual(empty.days[0].assignments[shift_id],["","",""]);
  }
  await api("/schedules/notes","POST",{dates:[work_date],title:"Test"});
  assert.equal((await api("/schedules/notes"+filter)).length,1);
  await api("/schedules/supplemental-requests","POST",{shift_id,work_date:date(2)});
  const [extra] = await api("/schedules/supplemental-requests"+filter);
  const accepted = await api(`/schedules/supplemental-requests/${extra.request_id}/accept`,"POST",{},bob);
  const swapBody = { requester_schedule_id:published.schedule_id, target_employee_id:b.employee_id, target_schedule_id:accepted.schedule_id };
  await api("/shift-swaps","POST",swapBody,alice,400);
  await query("INSERT INTO employee_role_assignments (employee_id, role_id) VALUES ($1,$2)", [b.employee_id, role_id]);
  const { request:swap } = await api("/shift-swaps","POST",{
    requester_schedule_id:published.schedule_id,target_employee_id:b.employee_id,target_schedule_id:accepted.schedule_id,
  },alice);
  await query("DELETE FROM employee_role_assignments WHERE employee_id=$1", [b.employee_id]);
  await api(`/shift-swaps/${swap.swap_request_id}/respond`,"POST",{action:"accept"},bob,400);
  await query("INSERT INTO employee_role_assignments (employee_id, role_id) VALUES ($1,$2)", [b.employee_id, role_id]);
  await api(`/shift-swaps/${swap.swap_request_id}/respond`,"POST",{action:"accept"},bob);
  assert.equal((await api("/shift-swaps","GET",undefined,alice))[0].status,"APPROVED");
  await api(`/shift-swaps/${swap.swap_request_id}/revert`,"POST",{reason:"Test"});
  await api("/attendance/settings","PUT",{require_gps:false,allowed_radius_meters:300});
  await api("/attendance/today","GET",undefined,alice);
  await api("/attendance/late-request/options","GET",undefined,alice);
  const late = await api("/attendance/late-request","POST",{schedule_id:published.schedule_id,requested_minutes:15},alice);
  await api(`/attendance/late-request/${late.request_id}/respond`,"POST",{action:"approve"});
  assert.equal((await api("/attendance/history"+filter,"GET",undefined,alice)).records.length,1);
  await api("/payroll/settings","PUT",{calculation_mode:"attendance"});
  const resolutionPath = "/payroll/resolve/"+published.schedule_id;
  const pay = {action:"PAY", override_check_in:work_date+"T22:00",override_check_out:work_date+"T06:00"};
  await api(resolutionPath,"POST",pay,admin,400);
  await api(resolutionPath,"POST",{...pay,override_check_out:date(2)+"T06:00"});
  // Old versions allowed an overnight checkout on the starting day.
  await query("UPDATE payroll_resolutions SET override_check_out=$1 WHERE schedule_id=$2",
    [pay.override_check_out, published.schedule_id]);
  const legacy = await api("/payroll/summary"+filter,"GET",undefined,alice);
  assert.equal(legacy.details[0].needs_resolution,true);
  assert.equal(legacy.details[0].is_resolved,false);
  await api(resolutionPath,"POST",{...pay,override_check_out:date(2)+"T06:00"});
  const paid = await api("/payroll/summary"+filter,"GET",undefined,alice);
  assert.equal(paid.details[0].payable_hours,8);
  assert.equal(paid.details[0].salary,200000);
  await api("/payroll/settings","PUT",{calculation_mode:"shift"});
  await api("/payroll/adjustments","POST",{...shift,type:"BONUS",amount:100});
  await api("/payroll/resolve/"+published.schedule_id,"POST",{action:"PAY"});
  const summary = await api("/payroll/summary"+filter,"GET",undefined,alice);
  assert.equal(summary.details.length, 1);
  assert.equal(typeof summary.details[0].is_started, "boolean");
  assert.equal(typeof summary.details[0].is_ended, "boolean");
  const feedback = await api("/payroll/feedback","POST",{subject:"Test",content:"Question"},alice);
  await api(`/payroll/feedback/${feedback.feedback_id}/respond`,"POST",{reply:"Test"});
  await api("/notifications/read-all","PATCH",{});
  assert.ok((await api("/notifications?limit=10")).length);
  assert.equal((await fetch(base + "/ai/schedule-analysis", { method: "POST", headers: { Authorization: "Bearer " + admin } })).status, 404);
  await api("/ai/manager-chat","POST",{...period,message:"Today"});
  await api("/ai/employee-chat","POST",{message:"Today"},alice);
  await query("SELECT 1"); // Also detect SQL errors caught by optional AI queries.
  // Position a test shift around Vietnam local time, including the midnight boundary.
  const active = await query(`
    WITH slot AS (
      SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '20 minutes' AS starts
    ), work AS (
      INSERT INTO shifts(shift_name,start_time,end_time)
      SELECT 'Active', starts::time, (starts + interval '1 hour')::time FROM slot
      RETURNING shift_id
    )
    INSERT INTO schedules(employee_id,shift_id,work_date,status)
    SELECT $1, work.shift_id, slot.starts::date, 'PUBLISHED' FROM work,slot
    RETURNING schedule_id,shift_id`, [a.employee_id]);
  const current = active.rows[0];
  await api("/attendance/mark","POST",{...current,action:"check_in"},alice);
  await query("UPDATE shifts SET end_time=start_time + interval '10 minutes' WHERE shift_id=$1",[current.shift_id]);
  await api("/attendance/mark","POST",{...current,action:"check_out"},alice);
  const today = await api("/attendance/today","GET",undefined,alice);
  assert.ok(today.some(row => row.check_in && row.check_out));
  await api("/employees/"+a.employee_id,"DELETE");
  await api("/shifts/"+shift_id,"DELETE");
  assert.equal((await api("/schedules/current"+filter)).length,0);
});

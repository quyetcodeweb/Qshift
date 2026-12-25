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
  t.mock.method(nodemailer, "createTransport", () => ({
    async sendMail({ text }) {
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
  const employee = async phone => (await api("/employees","POST",{
    phone, name: "Test "+phone, email: phone+"@example.invalid", hourly_rate: 25000, birth_date:"2000-01-01", status:"ACTIVE",
  })).employee;
  const a = await employee("0900000001");
  const b = await employee("0900000002");
  const alice = await login(a.username, a.rawPassword);
  const bob = await login(b.username, b.rawPassword);
  assert.equal((await api("/users")).length, 3);
  assert.equal((await api("/employees"))[0].hourly_rate, "25000.00");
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
  await api("/notifications/send","POST",{...period,employee_id:a.employee_id});
  await api("/availability/request","POST",{...period,data:[{date:work_date,shift_id}]},alice);
  const [request] = await api("/availability/requests/all");
  assert.equal(request.data[0].date,work_date);
  await assert.rejects(save({...period,employee_id:a.employee_id,availability:[{date:work_date,shift_id:-1}]}),{code:"23503"});
  assert.equal((await api(`/availability/${a.employee_id}?month=${month}&year=${year}`))[0].date,work_date);
  await api(`/schedules/availability/${month}/${year}`);
  await api("/schedules/settings","POST",{balance_scheduling:true,prefer_consecutive_shifts:false});
  assert.equal((await api("/schedules/settings")).balance_scheduling,true);
  const generated = await api("/schedules/auto-generate","POST",{
    ...period, shifts:[{shift_id, required_employees:1}], detailed_requirements:{[work_date]:{[shift_id]:1}},
    availability:{[a.employee_id]:{[work_date]:[shift_id]}}, constraints:{},
  });
  assert.ok(generated.generated_shifts.length);
  const draft = await api("/schedules/drafts","POST",{...period,name:"Test",shifts:[shift]});
  assert.equal((await api("/schedules/drafts/list"))[0].shift_count,1);
  await api("/schedules/drafts/"+draft.draft_id);
  await api("/schedules/publish","POST",{...period, shifts:[shift]});
  const range = {startDate:work_date,endDate:date(2)};
  const filter = "?" + new URLSearchParams(range);
  const [published] = await api("/schedules/current"+filter);
  assert.equal(published.work_date,work_date);
  assert.equal((await api("/schedules/stats"+filter)).stats[0].total_hours,"8.00");
  assert.equal((await api("/schedules/export/preview","POST",range)).summary.scheduledCount,1);
  assert.equal((await api("/schedules/export","POST",range)).toString("ascii",0,2),"PK");
  await api("/schedules/notes","POST",{dates:[work_date],title:"Test"});
  assert.equal((await api("/schedules/notes"+filter)).length,1);
  await api("/schedules/supplemental-requests","POST",{shift_id,work_date:date(2)});
  const [extra] = await api("/schedules/supplemental-requests"+filter);
  const accepted = await api(`/schedules/supplemental-requests/${extra.request_id}/accept`,"POST",{},bob);
  const { request:swap } = await api("/shift-swaps","POST",{
    requester_schedule_id:published.schedule_id,target_employee_id:b.employee_id,target_schedule_id:accepted.schedule_id,
  },alice);
  await api(`/shift-swaps/${swap.swap_request_id}/respond`,"POST",{action:"accept"},bob);
  assert.equal((await api("/shift-swaps","GET",undefined,alice))[0].status,"APPROVED");
  await api(`/shift-swaps/${swap.swap_request_id}/revert`,"POST",{reason:"Test"});
  await api("/attendance/settings","PUT",{require_gps:false,allowed_radius_meters:300});
  await api("/attendance/today","GET",undefined,alice);
  await api("/attendance/late-request/options","GET",undefined,alice);
  const late = await api("/attendance/late-request","POST",{schedule_id:published.schedule_id,requested_minutes:15},alice);
  await api(`/attendance/late-request/${late.request_id}/respond`,"POST",{action:"approve"});
  assert.equal((await api("/attendance/history"+filter,"GET",undefined,alice)).records.length,1);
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

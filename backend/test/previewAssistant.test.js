import assert from "node:assert/strict";
import test from "node:test";

process.env.DATABASE_URL = "postgresql://localhost/qshift_test";
const { previewCommand } = await import("../src/services/previewCommand.service.js");
const { planPreview } = await import("../src/services/previewAssistant.service.js");

const employees = [
  { employee_id: 1, name: "Trần Hiền", status: "ACTIVE", roles: [4] },
  { employee_id: 2, name: "Lan", status: "ACTIVE", roles: [] },
  { employee_id: 3, name: "Đức", status: "ACTIVE", roles: [4], enabled: false },
];
const shifts = [
  { shift_id: 10, shift_name: "Ca tối", start_time: "20:00", end_time: "06:00" },
  { shift_id: 11, shift_name: "Ca sáng", start_time: "05:30", end_time: "10:00" },
];
const day = "2026-12-31";
const first = "2026-12-01";
const role = { role_id: 4, role_name: "Thu ngân", required: 1, mode: "required" };
const row = (employee_id, work_date = day, shift_id = 10) => ({ employee_id, work_date, shift_id });
const input = {
  month: 12, year: 2026, generated_shifts: [],
  assignment_details: { [day + "_10"]: { required: 1, assigned: 1, shortfall: 0, role_requirements: [role] } },
};
const data = { employees, shifts, registrations: [row(1), row(2), row(3)], existing: [] };
const fill = { action: "fill", person: employees[0] };
const request = "Ca tối nếu thiếu người thì điền nhân viên Hiền vào";
const parse = (message, people = employees, employeeId) =>
  previewCommand({ message, employeeId }, first, shifts, people, ({ fallback }) => fallback);

test("Vietnamese preview commands use the preview calendar and identify the requested employee", async () => {
  for (const message of [request, "Bổ sung Hiền vào các ca tối còn thiếu", "xep Hien ca toi"]) {
    const command = await parse(message);
    assert.equal(command.person, employees[0]);
    assert.equal(command.shiftId, 10);
    assert.equal(command.action, "fill");
  }
  assert.equal((await parse("Thêm Hiền ca tối ngày 31")).date, day);
  assert.deepEqual((await parse("Ca tối thứ 7 thêm Hiền")).days, [6]);
  assert.deepEqual((await parse("Liệt kê các ca còn thiếu cuối tuần")).days, [6, 0]);
  assert.equal((await parse("Bù các ca thiếu bằng người đã đăng ký")).action, "fill");
  assert.equal((await parse("Thống kê số ca từng nhân viên")).action, "counts");
  assert.equal((await parse("Kiểm tra trùng giờ")).action, "conflicts");
});

test("unknown people, dates and shifts never default to a bulk addition", async () => {
  for (const message of ["Thêm Hiền ca trưa", "Thêm Quỳnh ca tối", "Thêm Hiền ca tối ngày 32", "Xếp Hiền 01/01/2027", "Thêm Hiền ca sáng và ca tối", "Xóa ca tối"]) {
    assert.ok((await parse(message)).answer, message);
  }
  const people = [...employees, { employee_id: 4, name: "Lý Hiền" }];
  assert.equal((await parse(request, people)).choices.length, 2);
  assert.equal((await parse(request, people, 4)).person.employee_id, 4);
});

test("names that sound like common words remain specific and AI cannot invent staff", async () => {
  const minh = { employee_id: 5, name: "Trần Minh" };
  assert.equal((await parse("Thêm Minh vào ca tối", [minh])).person, minh);
  const withModel = employee => previewCommand({ message: "Nhờ Hiền hỗ trợ ca tối" }, first, shifts, employees,
    ({ user }) => {
      assert.deepEqual(Object.keys(JSON.parse(user)), ["message", "shifts"]);
      return { action: "fill", employee, shift: "Ca tối" };
    });
  assert.equal((await withModel("Hiền")).person, employees[0]);
  assert.ok((await withModel("Lan")).answer);
  assert.ok((await withModel("")).answer);
  const command = await parse("Thống kê số ca của Hiền");
  const result = planPreview({ ...input, generated_shifts: [row(1), row(2)] }, command, data);
  assert.deepEqual(result.report, [{ title: "Trần Hiền", detail: "1 ca" }]);
});

test("manual edits leave only one opening even when two mandatory roles are missing", () => {
  const second = { ...role, role_id: 5, role_name: "Bếp" };
  const edited = { ...input, generated_shifts: [row(2)], assignment_details: {
    [day + "_10"]: { required: 2, role_requirements: [role, second] },
  } };
  const available = { ...data, employees: [...employees, { ...employees[0], employee_id: 4, roles: [5] }],
    registrations: [...data.registrations, row(4)] };
  const result = planPreview(edited, { action: "fill" }, available);
  assert.equal(result.additions.length, 1);
  assert.match(result.report[0].detail, /đổi vai trò/);
});

test("recompute vacancies from edits, do not modify the preview, never overfill or duplicate", () => {
  const original = structuredClone(input);
  const { additions } = planPreview(input, fill, data);
  assert.deepEqual(input, original);
  assert.equal(additions.length, 1);
  assert.equal(additions[0].role_id, 4);
  assert.equal(additions[0].employee_id, 1);
  assert.equal(planPreview({ ...input, generated_shifts: additions }, fill, data).additions, undefined);
  const twice = { ...input, generated_shifts: [row(1)], assignment_details: { [day + "_10"]: { required: 2 } } };
  assert.match(planPreview(twice, fill, data).report[0].detail, /Đã có/);
  assert.equal(planPreview({ ...input, generated_shifts: [row(2)] }, fill, data).additions.length, 0);
});

test("only an explicit named override can include missing registrations", () => {
  const none = { ...data, registrations: [] };
  assert.ok(planPreview(input, fill, none).allowRetry);
  const manual = { ...input, allowUnregistered: true };
  assert.equal(planPreview(manual, fill, none).additions[0].registered, false);
  assert.equal(planPreview(manual, { action: "fill" }, none).additions.length, 0);
  assert.equal(planPreview(manual, { ...fill, person: employees[1] }, none).additions.length, 0);
  assert.equal(planPreview(manual, { ...fill, person: employees[2] }, data).additions, undefined);
});

test("respect overnight conflicts at the next month boundary for checks and additions", () => {
  const busy = { ...data, existing: [row(1, "2027-01-01", 11)] };
  const result = planPreview({ ...input, allowUnregistered: true }, fill, busy);
  assert.equal(result.additions.length, 0);
  assert.match(result.report[0].detail, /Trùng giờ/);
  const check = planPreview({ ...input, generated_shifts: [row(1)] }, { action: "conflicts" }, busy);
  assert.equal(check.report.length, 1);
});

test("bulk fill protects obligatory roles across shifts and balances general openings", () => {
  const prior = "2026-12-30";
  const both = { ...input, assignment_details: {
    [prior + "_10"]: { required: 1 },
    [day + "_11"]: { required: 1, role_requirements: [role] },
    [day + "_10"]: { required: 2 },
  } };
  const available = { ...data, registrations: [...data.registrations, row(1, prior), row(2, prior), row(1, day, 11)] };
  const { additions } = planPreview(both, { action: "fill" }, available);
  assert.deepEqual(additions.map(r => r.employee_id), [2, 1, 1, 2]);
  assert.equal(additions[1].role_id, 4);
  assert.equal(planPreview(both, { action: "gaps", date: day }, data).report.length, 2);
  assert.equal(planPreview(both, { action: "gaps", days: [6, 0] }, data).report, undefined);
  assert.equal(planPreview({ ...both, generated_shifts: additions }, { action: "counts" }, data).report[0].detail, "2 ca");
});

test("reject invalid dates from preview rows and requirements", () => {
  assert.throws(() => planPreview({ ...input, generated_shifts: [row(1, "2027-01-01")] }, fill, data), { statusCode: 400 });
  assert.throws(() => planPreview({ ...input, assignment_details: { "2026-12-32_10": { required: 1 } } }, fill, data), { statusCode: 400 });
});

test("a reserve occupies time without covering the shift or counting as work", () => {
  const preview = { ...input, generated_shifts:[{ ...row(2), is_reserve:true }] };
  assert.equal(planPreview(preview, { action:"counts", person:employees[1] }, data).report[0].detail, "0 ca");
  assert.equal(planPreview(preview, fill, data).additions.length, 1);
  const general = { ...preview, assignment_details:{ [day+"_10"]:{ required:1 } } };
  assert.equal(planPreview(general, { action:"fill", person:employees[1] }, data).additions.length, 0);
});

test("QQ scopes removals to the named employee, dates and shifts, including backups", async () => {
  const edited = { ...input, generated_shifts:[row(1), row(2), { ...row(1, first), is_reserve:true }, row(1, first, 11)] };
  const remove = async message => planPreview(edited, await parse(message), data).removals;
  assert.deepEqual((await remove("Xóa nhân viên Hiền ra khỏi bảng")).map(r => r.index), [3,2,0]);
  assert.deepEqual((await remove("Xóa Hiền khỏi bảng ngày 31")).map(r => r.index), [0]);
  assert.deepEqual((await remove("Xóa Hiền ca tối ngày 1")).map(r => r.index), [2]);
  assert.deepEqual(await remove("Xóa Hiền ngày 2"), []);
  assert.equal(edited.generated_shifts.length, 4);
  for (const message of ["Xóa tất cả", "Đừng xóa Hiền", "Xóa Hiền ngày 34", "Xóa Hiền ca trưa", "Xóa Hiền và Lan"]) {
    assert.ok((await parse(message)).answer, message);
  }
  assert.equal((await parse("Xóa Hiền", [...employees, { employee_id:5, name:"An Hiền" }])).choices.length, 2);
});

test("only a specific addition may exceed demand and it still checks registration and overlap", async () => {
  const edited = { ...input, generated_shifts:[{ ...row(1), role_id:4 }] };
  const command = await parse("Thêm nhân viên Lan vào ca tối ngày 31");
  assert.equal(command.explicit, true);
  const { additions } = planPreview(edited, command, data);
  assert.equal(additions[0].employee_id, 2);
  assert.equal(additions[0].extra, true);
  assert.equal(planPreview(edited, command, { ...data, registrations:[] }).allowRetry, true);
  assert.equal(planPreview({ ...edited, allowUnregistered:true }, command, { ...data, registrations:[] }).additions[0].registered,false);
  assert.equal(planPreview(edited, command, { ...data, existing:[row(2)] }).additions.length, 0);
  assert.ok(!(await parse("Nếu thiếu thì thêm Lan ca tối ngày 31")).explicit);
  assert.equal(planPreview({ ...input, assignment_details:{} },command,data).additions.length,1);
});

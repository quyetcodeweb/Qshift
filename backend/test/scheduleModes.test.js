import { test } from "node:test";
import assert from "node:assert/strict";
import { intersects, shiftBounds } from "../../shared/shiftTime.mjs";

process.env.DATABASE_URL = "postgresql://localhost/qshift_test";
const { default: pool } = await import("../src/config/db.js");
const { recipientEmail } = await import("../src/services/emailNotification.service.js");
const { generateSchedule } = await import("../src/services/schedule.service.js");
const first = "2027-01-01";
const second = "2027-01-02";
const flags = ["balance_scheduling", "prefer_consecutive_shifts", "balance_by_workday", "productivity_attention"];
const shift = (shift_id, start_time, end_time) => ({ shift_id, start_time, end_time, shift_name: "Ca " + shift_id });
const morning = shift(1,"07:00","12:00");
const noon = shift(2,"12:00","17:00");
const evening = shift(3,"17:00","23:00");
const base = [morning, noon, evening];
const existing = (employee_id, work_date, item) => ({ ...item, employee_id, work_date, status: "PUBLISHED" });

function simulate(t, { shifts = base, people = [1,2], booked = [], eligible = () => true,
  demand = { [first]: { 1:1, 2:1, 3:1 } }, settings = {} } = {}) {
  t.mock.method(pool, "query", async sql => {
    if (sql.includes("FROM shifts")) return { rows:shifts };
    if (sql.includes("FROM employees e")) return { rows:people.map(employee_id => ({
      employee_id, status:"ACTIVE", roles:[10],
    })) };
    if (sql.includes("FROM schedules")) return { rows: booked };
    if (sql.includes("FROM schedule_settings")) return { rows:[settings] };
    if (sql.includes("FROM employee_availability")) {
      const rows = [];
      for (const work_date of Object.keys(demand)) for (const { shift_id } of shifts) {
        for (const employee_id of people) {
          if (eligible(employee_id, shift_id, work_date)) rows.push({work_date,shift_id,employee_id});
        }
      }
      return { rows };
    }
    throw new Error("Unexpected query " + sql);
  });
  return (scheduling_settings, extra = {}) => generateSchedule({
    month:1, year:2027, shifts, detailed_requirements:demand, role_requirements:{}, scheduling_settings, ...extra,
  });
}

const ids = result => result.generated_shifts.slice().sort((a,b) =>
  a.work_date.localeCompare(b.work_date) || a.shift_id - b.shift_id).map(row => row.employee_id);

test("consecutive preference alone should not force shift balancing", async t => {
  const run = simulate(t);
  assert.deepEqual(ids(await run({ prefer_consecutive_shifts:true })), [1,1,1]);
  assert.deepEqual(ids(await run({ balance_scheduling:true })), [1,2,1]);
  assert.deepEqual(ids(await run({ prefer_consecutive_shifts:true, productivity_attention:true })), [1,1,2]);
});

test("actual adjacent times matter, not catalog positions or gaps of several hours", async t => {
  const run = simulate(t,{ shifts:[morning,shift(4,"09:00","13:00"),noon,evening],
    demand:{[first]:{1:1,2:1},[second]:{1:1,3:1}},
    eligible:(id,slot)=>slot!==1 || id===2 });
  assert.deepEqual(ids(await run({ prefer_consecutive_shifts:true })),[2,2,2,1]);
});

test("balance monthly totals including published shifts, not just the new batch", async t => {
  const run = simulate(t,{booked:[existing(1,first,morning),existing(1,first,noon)],
    demand:{[second]:{1:1,2:1}}, settings:{balance_scheduling:true}});
  const result = await run();
  assert.deepEqual(ids(result), [2,2]);
  assert.equal(result.employee_generated_counts[1],0);
});

test("workday balance counts unique dates in the month, including existing schedules", async t => {
  const run = simulate(t,{booked:[existing(1,first,morning),existing(1,second,noon),
    existing(2,first,morning),existing(2,first,noon),existing(2,first,evening)],
    demand:{"2027-01-03":{1:1}}});
  assert.deepEqual(ids(await run({balance_by_workday:true})),[2]);
  assert.deepEqual(ids(await run({balance_scheduling:true})),[1]);
});

test("productivity considers the only available closer before assigning earlier shifts", async t => {
  const run = simulate(t,{eligible:(id,slot)=>slot!==3 || id===1});
  const result = await run({productivity_attention:true});
  assert.equal(result.stats.unfulfilled,0);
  assert.equal(new Set(ids(result)).size,2);
});
test("productivity sees existing overnight shifts across years, including 15-minute breaks", async t => {
  const run = simulate(t,{booked:[existing(1,"2026-12-31",shift(7,"17:00","22:00")),
    existing(1,"2026-12-31",shift(8,"22:00","06:45"))], demand:{[first]:{1:1}}});
  assert.deepEqual(ids(await run({productivity_attention:true})),[2]);
});

test("scarce overlapping shifts should stay covered", async t => {
  const run = simulate(t,{shifts:[morning,shift(2,"10:00","16:00")],
    demand:{[first]:{1:1,2:1}},eligible:(id,slot)=>slot===1 || id===1});
  const required = {10:{mode:"required",required_count:1}};
  for (const role_requirements of [{},{1:required,2:required}]) {
    assert.deepEqual(ids(await run({}, {role_requirements})),[2,1]);
  }
});

for (let mask = 0; mask < 16; mask++) {
  const settings = Object.fromEntries(flags.map((f,i)=>[f,Boolean(mask & (1<<i))]));
  test("mode " + mask + " respects eligibility, caps, hard roles, conflicts and fallback", async t => {
    const eligible = (id,slot,date) => date === first ? id === 1 : id !== 1 && (id !== 3 || slot === 2);
    const run = simulate(t,{people:[1,2,3], eligible, demand:{
      [first]:{1:1,2:1,3:1}, [second]:{1:1,2:1,3:1},
    }});
    const result = await run(settings, {
      constraints: { max_shifts_per_month:3, max_shifts_per_week:3 },
      role_requirements:{1:{10:{mode:"required",required_count:1}},
        2:{12:{mode:"preferred",required_count:1}}},
    });
    assert.equal(result.stats.unfulfilled,0);
    assert.equal(result.stats.role_unfulfilled,0);
    assert.equal(result.employee_generated_counts[1],3);
    for (const [index,row] of result.generated_shifts.entries()) {
      assert.ok(eligible(row.employee_id,row.shift_id,row.work_date));
      assert.equal(row.role_id,row.shift_id===1 ? 10 : null);
      for (const other of result.generated_shifts.slice(0,index)) {
        if (row.employee_id===other.employee_id) assert.ok(!intersects(shiftBounds(row),shiftBounds(other)));
      }
    }
    const limited = await run(settings, {constraints:{ max_shifts_per_month:2 }});
    assert.equal(limited.stats.unfulfilled,1);
    assert.ok(Object.values(limited.employee_generated_counts).every(n => n<=2));
  });
}

test("combine a pair without changing headcount, number of shifts or workdays", async t => {
  const run = simulate(t, {eligible:(id,slot)=>slot!==3 || id===1,
    booked: [existing(2,second,morning),existing(2,second,noon),existing(2,second,evening)]});
  const result = await run({ balance_scheduling:true, productivity_attention:true, prefer_consecutive_shifts:true });
  assert.deepEqual(ids(result),[2,1,1]);
  assert.deepEqual(result.employee_generated_counts,{1:2,2:1});
  assert.deepEqual(result.employee_generated_workday_counts,{1:1,2:1});
});

test("cleanup cannot exchange with an employee who is unavailable for the morning", async t => {
  const run = simulate(t,{eligible:(id,slot)=>id===1 || slot===2});
  assert.deepEqual(ids(await run({prefer_consecutive_shifts:true, productivity_attention:true})),[1,2,1]);
});

test("two mode overrides handle string booleans consistently", async t => {
  const run = simulate(t);
  assert.deepEqual(ids(await run({balance_scheduling:"false", prefer_consecutive_shifts:"true"})),[1,1,1]);
  assert.deepEqual(ids(await run({balance_scheduling:"1", prefer_consecutive_shifts:"0"})),[1,2,1]);
});

test("notification recipient must be a single valid address", () => {
  assert.equal(recipientEmail("  team+shift@example.org  "), "team+shift@example.org");
  for (const value of [null, " ", "0900000000", "account", "a@b", "a@example.org,b@example.org", "a@@example.org"]) {
    assert.equal(recipientEmail(value),null);
  }
});

test("all ranking modes finish the same main roster before adding registered backups", async t => {
  const run = simulate(t, {
    people: [1,2,3,4,5,6],
    eligible: (id,slot) => id !== 6 && (slot !== 2 || id === 1),
    shifts: [morning,shift(2,"10:00","14:00"),evening],
    demand: { [first]:{1:1,2:1,3:1}, [second]:{1:0,3:1} },
  });
  const options = { role_requirements:{1:{10:{mode:"required",required_count:1}}} };
  for (let mask = 0; mask < 16; mask++) {
    const settings = Object.fromEntries(flags.map((f,i)=>[f,Boolean(mask & (1<<i))]));
    const main = await run(settings, options);
    const both = await run(settings, { ...options, reserve_count:2 });
    assert.deepEqual(both.generated_shifts.filter(r => !r.is_reserve), main.generated_shifts);
    assert.deepEqual(both.stats, main.stats);
    assert.deepEqual(both.employee_generated_counts, main.employee_generated_counts);
    assert.deepEqual(both.employee_generated_workday_counts, main.employee_generated_workday_counts);
    const backups = both.generated_shifts.filter(r => r.is_reserve);
    assert.equal(backups.length, 6);
    assert.equal(both.assignment_details[first + "_2"].reserve_shortfall, 2);
    assert.ok(backups.every(r => r.employee_id !== 6 && r.role_id === null));
    for (const row of backups) {
      assert.ok(!both.generated_shifts.some(other => other !== row && row.employee_id === other.employee_id &&
        intersects(shiftBounds(row), shiftBounds(other))));
    }
  }
});

test("overnight reserves block overlaps but never consume shift limits", async t => {
  const night = shift(3,"22:00","08:00");
  const run = simulate(t, { shifts:[night,morning,noon], people:[1,2,3],
    booked:[{...existing(3,first,night), status:"RESERVE"}],
    demand:{[first]:{3:1}, [second]:{1:1,2:1}} });
  const result = await run({}, {reserve_count:1, constraints:{max_shifts_per_week:1,max_shifts_per_month:1}});
  assert.equal(result.employee_generated_counts[3], 1);
  assert.equal(result.generated_shifts.find(r => r.employee_id === 3).shift_id, 2);
  assert.equal(result.stats.total_shifts, 3);
  assert.equal(result.generated_shifts.length, 3);
});

test("backups rotate, cannot cover a missing mandatory role and cannot double book overnight", async t => {
  const run = simulate(t,{people:[1,2,3],shifts:[morning,noon,shift(3,"22:00","08:00")],
    demand:{[first]:{1:1,2:1,3:1}, [second]:{1:1}}});
  const result = await run({}, {reserve_count:1, role_requirements:{2:{20:{mode:"required",required_count:1}}}});
  assert.equal(result.stats.unfulfilled,1);
  assert.equal(result.stats.role_unfulfilled,1);
  const backups = result.generated_shifts.filter(r => r.is_reserve);
  assert.equal(backups.length,3);
  assert.notEqual(backups[0].employee_id,backups[1].employee_id);
  assert.equal(result.assignment_details[first+"_2"].assigned,0);
});

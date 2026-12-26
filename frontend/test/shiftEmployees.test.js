import test from "node:test";
import assert from "node:assert/strict";
import { employeeOptionsForCell } from "../src/utils/shiftEmployees.js";

const employees = [
  { employee_id: 1, name: "An" },
  { employee_id: "2", name: "Bình" },
  { employee_id: 3, name: "Chi" },
];
const availability = {
  1: { "2026-12-26": ["7"] },
  2: { "2026-12-26": [8], "2026-12-27": [7] },
};

test("only registrations for the selected date and shift get a label", () => {
  const options = employeeOptionsForCell(
    employees, [], availability, "2026-12-26", 7,
  );
  assert.deepEqual(options, [
    { value: 1, label: "An (đăng ký)" },
    { value: "2", label: "Bình" },
    { value: 3, label: "Chi" },
  ]);
});

test("assigned employees disappear only from their cell and return after removal", () => {
  const assigned = [{ employee_id: "1" }, { employee_id: 2 }];
  const options = () =>
    employeeOptionsForCell(employees, assigned, availability, "2026-12-26", 7);
  assert.deepEqual(options(), [{ value: 3, label: "Chi" }]);
  assigned.push({ employee_id: 3 });
  assert.deepEqual(options(), []);
  const otherShift = employeeOptionsForCell(
    employees, [], availability, "2026-12-26", "8",
  );
  assert.deepEqual(otherShift.map(({ label }) => label), [
    "An", "Bình (đăng ký)", "Chi",
  ]);
  assigned.shift();
  assert.deepEqual(options(), [{ value: 1, label: "An (đăng ký)" }]);
});

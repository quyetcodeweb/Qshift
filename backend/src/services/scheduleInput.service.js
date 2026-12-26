import { fold } from "./scheduleChat.service.js";

const object = (properties) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const integer = { type: "integer" };
export const inputSchema = {
  name: "schedule_input",
  schema: object({
    clarification: { type: "string" },
    shifts: { type: "array", items: object({
      shift_id: integer, count: integer,
      roles: { type: "array", items: object({
        role_id: integer, count: integer, mode: { type: "string", enum: ["required", "preferred"] },
      }) },
    }) },
  }),
};

const escape = (text) => text.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&");
const clean = (text) => fold(text).replace(/\s+/g, " ").trim();

export function localScheduleInput(message, shifts, roles) {
  const text = clean(message);
  const unknown = { shifts: [], clarification: "Bạn ghi rõ tên ca và số người, hoặc nhập trực tiếp ở từng ca bên dưới nhé." };
  if (/\b(thu [2-7]|chu nhat|cuoi tuan|ngay \d+)\b/.test(text)) {
    return { shifts: [], clarification: "Chọn thứ hoặc ngày cần chỉnh ở mục phạm vi, sau đó nhập nhu cầu của ngày đó." };
  }
  const all = /\b(moi ca|tat ca cac ca|tat ca ca|cac ca deu)\b/.test(text);
  const labels = shifts.map((shift) => {
    const name = clean(shift.shift_name);
    const pattern = new RegExp("(?:^|[^a-z0-9])((?:ca )?" + escape(name.replace(/^ca /, "")) + ")(?=$|[^a-z0-9])");
    const match = pattern.exec(text);
    return match && { shift, start: match.index, end: match.index + match[0].length };
  }).filter(Boolean).sort((a, b) => a.start - b.start);
  if (all && labels.length) return unknown;
  const blocks = all || (!labels.length && shifts.length === 1)
    ? shifts.map((shift) => ({ shift, body: text.replace(/^.*?(moi ca|tat ca cac ca|tat ca ca|cac ca deu)\s*/, "") }))
    : labels.map(({ shift, end }, i) => ({ shift, body: text.slice(end, labels[i + 1]?.start) }));
  if (!blocks.length) return unknown;
  const output = [];
  for (const { shift, body } of blocks) {
    const amount = body.match(/^\s*[:=-]?\s*(?:can |co |xep |la )?(\d+)\b(?:\s*(?:nguoi|nhan vien|nv))?/);
    if (!amount) return unknown;
    let tail = body.slice(amount[0].length);
    const requested = [];
    for (const role of [...roles].sort((a, b) => b.role_name.length - a.role_name.length)) {
      const key = escape(clean(role.role_name));
      const match = new RegExp("\\b(uu tien |bat buoc )?(\\d+)\\s+" + key + "(?:\\s+(uu tien|bat buoc))?(?=$|[^a-z0-9])").exec(tail);
      if (!match) continue;
      requested.push({ role_id: role.role_id, count: Number(match[2]),
        mode: match[0].includes("uu tien") ? "preferred" : "required" });
      tail = tail.replace(match[0], " ");
    }
    if (tail.replace(/\b(va|trong do|gom|co|can|voi|bao gom|moi ngay)\b/g, "").replace(/[\s,.;:!?()-]/g, "")) return unknown;
    output.push({ shift_id: shift.shift_id, count: Number(amount[1]), roles: requested });
  }
  return { shifts: output, clarification: "" };
}

export function validateScheduleInput(result, shifts, roles) {
  const invalid = (clarification) => ({ shifts: [], clarification });
  if (result?.clarification || !Array.isArray(result?.shifts) || !result.shifts.length) {
    return invalid(String(result?.clarification || "Bạn cho mình biết tên ca và số người cần xếp nhé.").slice(0, 350));
  }
  const seen = new Set();
  const validated = [];
  for (const entry of result.shifts) {
    const shift = shifts.find((item) => item.shift_id === entry?.shift_id);
    if (!shift || seen.has(shift.shift_id) || !Number.isSafeInteger(entry.count) ||
      entry.count < 0 || entry.count > 9999 || !Array.isArray(entry.roles)) {
      return invalid("Bạn kiểm tra tên ca và nhập một số lượng nguyên từ 0 đến 9999 cho mỗi ca nhé.");
    }
    seen.add(shift.shift_id);
    const rules = {};
    let total = 0;
    for (const rule of entry.roles) {
      const role = roles.find((item) => item.role_id === rule?.role_id);
      if (!role || rules[role.role_id] || !["required", "preferred"].includes(rule.mode) ||
          !Number.isSafeInteger(rule.count) || rule.count < 1) {
        return invalid("Có vai trò chưa xác định hoặc bị lặp. Bạn chọn lại vai trò giúp mình nhé.");
      }
      total += rule.count;
      rules[role.role_id] = { role_name: role.role_name, required_count: rule.count, mode: rule.mode };
    }
    if (total > entry.count) return invalid(shift.shift_name + " có " + total + " vị trí theo vai trò nhưng chỉ cần " + entry.count + " người. Bạn muốn điều chỉnh thế nào?");
    validated.push({ shift_id: shift.shift_id, count: entry.count, rules });
  }
  return { shifts: validated, clarification: "" };
}

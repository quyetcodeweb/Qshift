import { fold, questionDate } from "./scheduleChat.service.js";

const words = value => fold(value).replace(/[^a-z0-9]+/g, " ").trim();
const actions = ["fill", "gaps", "conflicts", "counts"];
const prompt = "Bạn có thể yêu cầu thêm hoặc xóa một nhân viên theo ngày và ca, bù ca bằng người đã đăng ký, xem ca thiếu, kiểm tra trùng giờ hoặc thống kê số ca.";
const schema = {
  name: "preview_instruction",
  schema: {
    type: "object", additionalProperties: false,
    required: ["action", "employee", "shift"],
    properties: {
      action: { type: "string", enum: [...actions, "unknown"] },
      employee: { type: "string" }, shift: { type: "string" },
    },
  },
};

function scopeFor(message, first) {
  const text = fold(message);
  const dates = [...text.matchAll(/\b(?:\d{4}-\d{1,2}-\d{1,2}|(?:ngay\s+)?\d{1,2}[./-]\d{1,2}(?:[./-]\d{4})?|ngay\s+\d{1,2})\b/g)];
  const weekdays = [...text.matchAll(/\b(?:thu (hai|ba|tu|nam|sau|bay|[2-7])|chu nhat|cuoi tuan)\b/g)];
  if (dates.length + weekdays.length > 1 || /\b(tuan (nay|toi|sau)|ngay mai|hom nay|tu ngay|den ngay|tru ngay|thang \d+)\b/.test(text)) {
    return { answer: "Hãy chọn một ngày, một thứ hoặc cuối tuần trong tháng xem trước cho mỗi yêu cầu." };
  }
  if (dates.length) {
    const date = questionDate(dates[0][0], first);
    if (!date?.startsWith(first.slice(0, 7))) return { answer: "Ngày cần kiểm tra phải hợp lệ và thuộc tháng xem trước." };
    return { date, text: words(text.replace(dates[0][0], " ")) };
  }
  if (weekdays.length) {
    const [label, day] = weekdays[0];
    const names = { hai: 1, ba: 2, tu: 3, nam: 4, sau: 5, bay: 6 };
    return {
      days: label === "cuoi tuan" ? [6, 0] : [day ? names[day] || Number(day) - 1 : 0],
      text: words(text.replace(label, " ")),
    };
  }
  return { text: words(text) };
}

function localAction(text) {
  if (/\b(trung gio|trung ca|xung dot|chong cheo)\b/.test(text)) return "conflicts";
  if (/\b(thong ke|bao nhieu ca|dem so ca|it ca|nhieu ca|nhieu nhat)\b/.test(text)) return "counts";
  if (/\b(dien|them|bo sung|bu|lap day|xep|phan cong|gan|cho (?:.+ )?vao)\b/.test(text)) return "fill";
  if (/\b(thieu|con trong|chua du)\b/.test(text)) return "gaps";
  return "";
}

// A fill without a name is allowed only when the entire request is accounted for.
function remainingName(text) {
  return text
    .replace(/\b(nguoi da dang ky|nhan vien da dang ky|da dang ky|tat ca cac ca|tat ca ca|tat ca|moi ca|cac ca|ca nao|con thieu|chua du|con trong|bo sung|phan cong|lap day|tu dong|giup toi|cho toi|nhan vien|co the)\b/g, " ")
    .replace(/\b(hay|vui long|giup minh|minh muon|giup|toi muon|neu|thi|cho|dien|them|bu|xep|gan|nv|vao|lam ca|cac|ca|con|thieu|nguoi|bang|nhe|di|o|nhung|dang ky|duoc|trong thang|ca thang)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

export async function previewCommand({ message, employeeId }, first, shifts, employees, callAI) {
  const scope = scopeFor(message, first);
  if (scope.answer) return scope;
  const { text, date, days } = scope;
  const removing = /\b(xoa|loai|go|bo)\b/.test(text.replace(/\b(bo sung|toan bo)\b/g, ""));
  if (/\b(doi ca|thay the|huy ca|tru|khong|dung xep|dung them|dung xoa|dung bo|dung go|ngoai tru|chi khi|toi da)\b/.test(text)) {
    return { answer: prompt };
  }

  const matches = shifts.map(shift => {
    const label = words(shift.shift_name).replace(/^ca /, "");
    const period = label.match(/^(sang|trua|chieu|toi|dem|khuya)\b/)?.[1];
    const token = ["ca " + label, label, period && "ca " + period].find(name => name &&
      (" " + text + " ").includes(" " + name + " ") &&
      (name !== "toi" || !/\b(toi muon|giup toi|cho toi)\b/.test(text)) &&
      (name !== "dem" || !/\bdem so ca\b/.test(text)));
    return token && { shift, token };
  }).filter(Boolean);
  const exact = matches.filter(m => !matches.some(other => other.token.startsWith(m.token + " ")));
  if (exact.length > 1) return { answer: "Có nhiều ca khớp với yêu cầu. Bạn nhập tên đầy đủ của một ca nhé." };
  const selected = exact[0];
  const rest = selected ? (" " + text + " ").replace(" " + selected.token + " ", " ").trim() : text;
  let action = removing ? "remove" : localAction(rest);
  const personQuery = rest.match(/\b(?:cua (?:nhan vien )?|nhan vien |nv )(.+)$/)?.[1];
  let name = removing ? rest
    .replace(/\b(ra khoi|khoi|toan bo|tat ca|cac ca|moi ca|ca lam|ca thang|trong thang|xoa|loai|go|bo|nhan vien|nv|bang|lich|xep|ngay|vao|o|cho toi|giup toi|giup minh|toi muon|minh muon|vui long|hay|di|ra|nhe|trong|ca|cua)\b/g, " ")
    .replace(/\s+/g, " ").trim()
    : action === "fill" ? remainingName(rest) :
    (action === "counts" || action === "conflicts") && personQuery ? personQuery : "";
  const find = value => employees.filter(e => (" " + words(e.name)).endsWith(" " + value));
  const unknownShift = /\bca (sang|trua|chieu|toi|dem|khuya|[0-9]+)\b/.test(rest);
  if (unknownShift) return { answer: "Không tìm thấy ca này. Bạn kiểm tra lại tên ca trong lịch nhé." };
  if (removing && (!name || !find(name).length || /\b(them|neu|hoac|va|ngoai|chi|sau|truoc)\b/.test(rest))) {
    return { answer: "Bạn muốn xóa ai? Ví dụ “Xóa Hiền khỏi bảng” hoặc “Xóa Hiền ca tối ngày 15”." };
  }
  if (!action || (name && !find(name).length)) {
    const result = await callAI({
      schema, fallback: { action: "unknown" },
      system: "Phân loại một yêu cầu cho bản xem trước lịch. fill chỉ thêm người vào chỗ trống, gaps liệt kê chỗ thiếu, conflicts kiểm tra trùng giờ, counts đếm số ca. " +
        "employee là nguyên văn tên nhân viên được chỉ định hoặc chuỗi rỗng nếu không chỉ định. shift là tên ca trong danh sách hoặc rỗng nếu mọi ca. " +
        "Nếu yêu cầu có điều kiện khác, nhiều lệnh, tên ca lạ hoặc không rõ, trả unknown. Không tự thêm tên.",
      user: JSON.stringify({ message: text, shifts: shifts.map(s => s.shift_name) }),
    });
    if (!actions.includes(result.action) || (result.action === "fill" && action && action !== "fill") ||
        (result.shift && words(result.shift) !== words(selected?.shift.shift_name)) ||
        (result.action === "fill" && !result.employee && (name || !/\bdang ky\b/.test(text)))) {
      return { answer: name ? "Mình chưa xác định được nhân viên hoặc ca. Hãy ghi rõ họ tên và tên ca cần bổ sung." : prompt };
    }
    action = result.action;
    name = words(result.employee);
    if (name && !(" " + text + " ").includes(" " + name + " ")) return { answer: prompt };
  }

  const command = { action, date, days, shiftId: selected?.shift.shift_id };
  if (action === "fill" && date && selected && name &&
      !/\b(thieu|neu|chua du|con trong|bu|lap day)\b/.test(rest)) command.explicit = true;
  if (action !== "fill" && !name) return command;
  if (!name) {
    if (!/\b(dang ky|tu dong|bu|lap day)\b/.test(rest)) {
      return { answer: "Bạn muốn thêm nhân viên nào? Nhập họ tên hoặc yêu cầu bù ca bằng người đã đăng ký." };
    }
    return command;
  }
  const candidates = find(name);
  if (!candidates.length) return { answer: "Không tìm thấy nhân viên này. Bạn kiểm tra lại họ tên nhé." };
  if (candidates.length === 1) return { ...command, person: candidates[0] };
  const person = candidates.find(e => e.employee_id === employeeId);
  return person ? { ...command, person } : {
    answer: "Có nhiều người trùng tên. Bạn muốn chọn ai?",
    choices: candidates.map(({ employee_id, name }) => ({ employee_id, name })),
  };
}

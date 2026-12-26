import db from "../config/db.js";

export const fold = (text) => String(text ?? "").toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").trim();
const words = (text) => fold(text).replace(/[^a-z0-9]+/g, " ").trim();
const contains = (text, name) => Boolean(name) && (" " + text + " ").includes(" " + name + " ");
const displayDate = (date) => date.split("-").reverse().join("/");
const command = (label, prompt) => ({ type: "ask", label, prompt });
const sources = [
  { key: "availability", label: "Đăng ký ca" },
  { key: "schedules", label: "Lịch làm" },
  { key: "roles", label: "Vai trò" },
];

export function questionDate(message, today) {
  const text = fold(message);
  const weekday = text.match(/\b(?:thu (2|3|4|5|6|7|hai|ba|tu|nam|sau|bay)|chu nhat)(?: tuan (nay|sau|toi))?\b/);
  const iso = text.match(/\b(20\d\d|2100)-(\d{1,2})-(\d{1,2})\b/);
  const local = text.match(/\b(\d{1,2})(?:[./-]|\s+thang\s+)(\d{1,2})(?:(?:[./-]|\s+nam\s+)(\d{4}))?\b/);
  const dayOnly = text.match(/\bngay\s+(\d{1,2})\b/);
  if (iso || local || dayOnly) {
    const year = iso?.[1] || local?.[3] || today.slice(0, 4);
    const month = iso?.[2] || local?.[2] || today.slice(5, 7);
    const day = iso?.[3] || local?.[1] || dayOnly[1];
    const key = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
    const time = Date.parse(key + "T00:00:00Z");
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === key ? key : "invalid";
  }
  if (weekday) {
    const names = { hai: 2, ba: 3, tu: 4, nam: 5, sau: 6, bay: 7 };
    const target = weekday[1] ? (names[weekday[1]] || Number(weekday[1])) - 1 : 7;
    const offset = target - (new Date(today).getUTCDay() || 7);
    const nextWeek = weekday[2] ? weekday[2] !== "nay" : offset < 0;
    return new Date(Date.parse(today) + (offset + (nextWeek ? 7 : 0)) * 86400000).toISOString().slice(0, 10);
  }
  const delta = /\b(hom kia)\b/.test(text) ? -2 : /\b(ngay kia|ngay mot)\b/.test(text) ? 2
    : /\bhom qua\b/.test(text) ? -1
    : /\b(hom nay|sang nay|toi nay|chieu nay|bua nay)\b/.test(text) ? 0
    : /\b(ngay mai|mai nay|sang mai|chieu mai|toi mai)\b/.test(text) ||
      /^(?:(?:e|qq|con|the|vay|cho minh hoi) )*mai\b(?!\s+(ban|xin nghi|nghi|lam ca nao|co lich khong))/.test(text) ||
      /\bmai(?:[ ?!.]*| (?:la )?(?:ngay|thu) (?:may|bao nhieu)[ ?!.]*)$/.test(text) ? 1 : null;
  return delta === null ? "" : new Date(Date.parse(today) + delta * 86400000).toISOString().slice(0, 10);
}

const weekdays = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

// Calendar questions are independent of staffing data and may interrupt a clarification.
export function calendarAnswer(message, now, previous) {
  const text = words(message);
  if (/\b(ca lam|lam ca|cham cong|luong|dang ky|di lam|ai lam|thay ca|bat dau|ket thuc|vao ca|tan ca|may gio lam)\b/.test(text)) return null;
  if (now.time && /^(?:e |qq |ban oi |cho (?:toi|minh) hoi )*(?:(?:bay gio|gio|hien tai) (?:la )?)?(?:may gio|bao nhieu gio)(?: roi| vay| nhi| the| a)*$/.test(text)) {
    return { answer: "Bây giờ là " + now.time + " ngày " + displayDate(now.date) + " theo giờ Việt Nam." };
  }
  const month = text.match(/\bthang (nay|sau|toi|truoc|\d{1,2})(?: (?:nam )?(\d{4}))? (?:co )?(?:may|bao nhieu) ngay\b/);
  if (month) {
    const [year, current] = now.date.split("-").map(Number);
    const delta = { nay: 0, sau: 1, toi: 1, truoc: -1 }[month[1]];
    const number = Number(month[1]);
    if (delta == null && (number < 1 || number > 12)) return { answer: "Bạn chọn tháng từ 1 đến 12 nhé." };
    const last = new Date(Date.UTC(Number(month[2]) || year, delta == null ? number : current + delta, 0));
    return { answer: "Tháng " + (last.getUTCMonth() + 1) + "/" + last.getUTCFullYear() + " có " + last.getUTCDate() + " ngày." };
  }
  const explicit = /\b(ngay (may|bao nhieu|gi|nao)|thu (may|bao nhieu|gi)|may tay|bao nhieu tay|may thang may)\b/.test(text);
  const followup = previous?.calendar && /^(?:(?:con|the|vay) )?(?:mai|hom nay|hom qua|ngay mai|ngay kia|ngay mot|thu \w+|chu nhat|\d{1,2} \d{1,2}(?: \d{4})?)(?: thi sao)?$/.test(text);
  if (!explicit && !followup) return null;
  const date = questionDate(message, now.date);
  if (!date && !/^(?:(?:e|qq|nay|gio|bay gio|la) )*(?:ngay|thu) (?:may|bao nhieu)(?: roi| vay| nhi| the| a)*$/.test(text)) return null;
  if (date === "invalid") return { answer: "Ngày này không hợp lệ. Bạn kiểm tra lại ngày, tháng và năm nhé." };
  const target = date || now.date;
  const distance = (Date.parse(target) - Date.parse(now.date)) / 86400000;
  const relative = new Map([[-2, "Hôm kia"], [-1, "Hôm qua"], [0, "Hôm nay"], [1, "Ngày mai"], [2, "Ngày kia"]]).get(distance);
  const weekday = weekdays[new Date(target).getUTCDay()];
  return {
    answer: (relative ? relative + " là " : "") + weekday + ", ngày " + displayDate(target) + ".",
    schedule_context: { calendar: true, date: target },
  };
}

function intentFor(message) {
  const text = words(message).replace(/\bdang ki\b/g, "dang ky");
  if (/\b(thay the|lam thay|lam ho|the ca|thay ca|bu ca|ai thay|doi nguoi|tim nguoi thay|the cho|thay cho|nghi dot xuat|bao ban|xin nghi ca|nguoi thay|thay duoc|co the thay|the duoc|lam giup|khong the di lam|khong di lam duoc)\b/.test(text)
      || /(?:^|\s)bận\b/iu.test(message) || /\bban (ca|ngay|khong di lam)\b/.test(text)) return "replace";
  if (/\b(chua dang ky|khong dang ky)\b/.test(text)) return "notRegistered";
  if (/\b(ranh|chua (duoc )?xep|chua co ca|con trong|co the lam|co the bu|chua co lich)\b/.test(text)) return "free";
  if (/\bdang ky\b/.test(text) && /\b(ai|nhan vien|ca nao|danh sach|bao nhieu)\b/.test(text)) return "registered";
  if (/\b(ai lam|ai truc|ai di lam|ai duoc xep|ai co lich|lam ca nao|lich lam cua|lich cua|danh sach nguoi lam|co nhung ai|phan cong ai|ai phu trach|ai da duoc xep|ai duoc phan cong|xem lich lam|lich ngay mai|lich hom nay|lich ngay \d+)\b/.test(text)) return "roster";
  if (/\b(xep lich|tao lich|lap lich|len lich)\b/.test(text) && !/\b(da|chua|duoc|ai lam)\b/.test(text)) return "wizard";
  return "";
}

function interval(shift, offset) {
  const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const start = minutes(shift.start_time) + offset * 1440;
  let end = minutes(shift.end_time) + offset * 1440;
  if (end <= start) end += 1440;
  return [start, end];
}

export function overlaps(first, second, offset = 0) {
  const [start, end] = interval(first, 0);
  const [otherStart, otherEnd] = interval(second, offset);
  return start < otherEnd && otherStart < end;
}

function peopleNamed(text, employees, direct) {
  const byId = text.match(/\b(?:ma (?:nhan vien|nv)|nv|nhan vien)\s*(\d+)\b/) || text.match(/^(\d+)$/);
  if (byId) return employees.filter(row => Number(row.employee_id) === Number(byId[1]));
  if (direct) {
    const name = text.replace(/^(?:la |nhan vien |nv |ban )+/, "").replace(/ (nhe|a|nha)$/, "");
    return employees.filter(p => contains(words(p.name), name));
  }
  // Match complete name tokens, including given names that occur in the middle.
  const query = text
    .replace(/\b(ngay mai|hom nay|hom qua|ngay kia|ngay mot|sang mai|chieu mai|toi mai|thu [2-7]|chu nhat|ca sang|ca toi|ca chieu|ca dem|ca trua|ngay \d+)\b/g, " ")
    .replace(/\b(ai co the|co the|lam thay|lam ho|lam giup|thay the|thay cho|nguoi thay|thay ca|thay duoc|ai thay|ai lam|lich lam cua|lich cua|lam ca nao|nhan vien|tim nguoi|xin nghi|nghi dot xuat|khong the di lam)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  const target = query.match(/^(.*?)\b(?:ban|khong di lam|bao nghi)\b/)?.[1]?.trim() || query;
  if (!target) return [];
  let best = 0;
  const matches = [];
  for (const person of employees) {
    const tokens = words(person.name).split(" ");
    let score = 0;
    for (let i = 0; i < tokens.length; i++) {
      for (let j = i + 1; j <= tokens.length; j++) {
        const part = tokens.slice(i, j).join(" ");
        if (!contains(target, part)) break;
        score = Math.max(score, j - i);
      }
    }
    if (score > best) matches.length = 0;
    if (score && score >= best) {
      matches.push(person);
      best = score;
    }
  }
  return matches;
}

function findShifts(text, shifts) {
  const selected = text.match(/\bma ca (\d+)\b/);
  if (selected) return shifts.filter((s) => Number(s.shift_id) === Number(selected[1]));
  const matches = shifts.filter((s) => {
    const name = words(s.shift_name);
    return contains(text, name) || contains(text, "ca " + name.replace(/^ca /, ""));
  });
  if (matches.length) return matches;
  const time = text.match(/\b(sang|chieu|toi|dem|trua) (mai|nay)\b/) ||
    text.match(/^(?:con )?(sang|chieu|toi|dem|trua)(?: thi sao)?$/);
  return time ? shifts.filter((s) => words(s.shift_name).replace(/^ca /, "") === time[1]) : [];
}

export async function answerScheduleQuestion({ message, today, time, previous }) {
  const original = message.trim();
  const calendar = calendarAnswer(original, { date: today, time }, previous);
  if (calendar) return calendar;
  let intent = intentFor(original);
  const lookup = words(original);
  const hasContext = typeof previous?.question === "string" && previous.question.length <= 600;
  const personReply = hasContext && previous.awaiting === "person" && !intent &&
    /^(?:[a-z0-9]+ ){0,7}[a-z0-9]+$/.test(lookup) &&
    !/\b(luong|cham cong|xin chao|cam on|yeu cau|bao cao|thong ke|tien|gio|giup|huong dan|dang ky)\b/.test(lookup);
  const dateInMessage = personReply && !/^(?:ngay |hom |thu |chu nhat|\d{4}-|\d{1,2}[./-])/.test(fold(original))
    ? "" : questionDate(original, today);
  const shortDate = /^(?:(?:con|the|vay) )?(?:ngay|hom|mai\b|thu |chu nhat|\d)/.test(lookup);
  const shiftReply = /^(?:(?:con|the|vay) )?(?:ma ca|ca|sang|trua|chieu|toi|dem)\b/.test(lookup);
  const followup = hasContext && original.length < 100 && !intent &&
    (personReply || (dateInMessage && shortDate) || shiftReply || previous.awaiting === "shift");
  if (followup) intent = intentFor(previous.question);
  if (!intent && dateInMessage && /\b(lich lam|lich ca|ca sang|ca chieu|ca toi|ca dem|lich truc)\b/.test(words(original))) intent = "roster";
  if (!intent) return null;
  if (intent === "wizard") return {
    answer: "Mình có thể giúp bạn chọn tháng, dùng mẫu hoặc thiết lập số người và vai trò từng ca rồi tạo lịch xem trước.",
    actions: [{ type: "schedule", label: "Bắt đầu xếp lịch cùng QQ" }],
  };
  const question = followup ? previous.question.slice(0, 500) : original;
  const contextualDate = followup || ((hasContext || previous?.calendar) && !previous.awaiting && !/\b(thang|tuan|nam nay)\b/.test(lookup) &&
    /^(con|the|vay|ai|the con|co ai|nhung ai)\b/.test(lookup));
  const date = dateInMessage || (contextualDate && previous.date && questionDate(String(previous.date), today))
    || questionDate(question, today);
  const context = { question, date };
  if (followup && previous.employeeId) context.employeeId = Number(previous.employeeId);
  if (followup && previous.shiftId && !shiftReply) context.shiftId = Number(previous.shiftId);
  const clarify = (answer, awaiting, actions = []) => ({
    answer, actions, schedule_context: { ...context, awaiting },
  });
  if (!date || date === "invalid") {
    if (!date && (intent === "roster" || intent === "registered") && /\b(thang|tuan|nhieu nhat)\b/.test(words(question))) return null;
    return clarify(date ? "Ngày chưa hợp lệ. Bạn nhập lại theo dạng ngày/tháng/năm nhé."
      : "Bạn muốn kiểm tra ngày nào? Có thể nhập ngày/tháng/năm hoặc chọn bên dưới.", "date",
    [command("Hôm nay", "Hôm nay"), command("Ngày mai", "Ngày mai")]);
  }

  const [staff, shiftData, assigned, registered, roleData] = await Promise.all([
    db.query("SELECT e.employee_id, e.name, e.status, u.status AS enabled, " +
      "ARRAY(SELECT role_id FROM employee_role_assignments a WHERE a.employee_id=e.employee_id) AS roles " +
      "FROM employees e LEFT JOIN users u ON u.user_id=e.user_id ORDER BY e.name"),
    db.query("SELECT shift_id, shift_name, start_time, end_time FROM shifts ORDER BY start_time, shift_id"),
    db.query("SELECT s.employee_id, s.shift_id, s.status, s.work_date - $1::date AS day_offset, " +
      "s.role_id, r.role_name, sh.start_time, sh.end_time FROM schedules s JOIN shifts sh USING (shift_id) " +
      "LEFT JOIN roles r ON r.role_id=s.role_id WHERE s.work_date BETWEEN $1::date - 1 AND $1::date + 1 " +
      "AND s.status IN ('PUBLISHED','DRAFT')", [date]),
    db.query("SELECT employee_id, shift_id FROM employee_availability WHERE work_date=$1", [date]),
    db.query("SELECT role_id, role_name FROM roles ORDER BY length(role_name) DESC"),
  ]);
  const employees = staff.rows;
  const shifts = shiftData.rows;
  const work = assigned.rows;
  const published = work.filter((row) => row.day_offset === 0 && row.status === "PUBLISHED");
  const text = words(question.replace(/\b\d{1,4}[./-]\d{1,2}(?:[./-]\d{1,4})?\b/g, " "));
  const needsName = intent === "replace" ||
    (intent === "roster" && /\b(lich (lam )?cua|lam ca nao)\b/.test(text) && !/\bai lam\b/.test(text));
  const requestedShift = followup && (shiftReply || previous.awaiting === "shift") ? lookup : text;
  const specified = context.shiftId ? shifts.filter(s => s.shift_id === context.shiftId)
    : findShifts(requestedShift, shifts);
  let selected = specified.length ? specified : shifts;
  if (specified.length === 1) context.shiftId = specified[0].shift_id;
  let person;
  if (needsName) {
    const nameText = personReply && !dateInMessage ? lookup : text;
    const matches = context.employeeId ? employees.filter(e => e.employee_id === context.employeeId)
      : peopleNamed(nameText, employees, personReply && !dateInMessage);
    if (matches.length !== 1) {
      const onDuty = new Set(published.filter(row => selected.some(s => s.shift_id === row.shift_id))
        .map(row => row.employee_id));
      const choices = matches.length ? matches : employees.filter(p => onDuty.has(p.employee_id));
      const day = displayDate(date);
      const actions = choices.slice(0, 12).map(p =>
        command(p.name + " · #" + p.employee_id + (matches.length && onDuty.has(p.employee_id) ? " · Có ca" : ""), "NV " + p.employee_id));
      if (matches.length) {
        return clarify("Có " + matches.length + " nhân viên khớp tên. Chọn một người bên dưới hoặc nhập mã nhân viên để kiểm tra ngày " + day + ".", "person", actions);
      }
      const named = personReply && !dateInMessage ? original :
        original.match(/(?:^|[ ,])([\p{L}]+)\s+bận(?=$|[ .,?!])/iu)?.[1];
      const unknown = named ? "Mình không tìm thấy “" + named + "” trong danh sách nhân viên. " : "";
      if (!choices.length) {
        return clarify(unknown + "Chưa có ca đã công bố phù hợp ngày " + day + ". Bạn muốn kiểm tra ngày khác không?", "date",
          [command("Xem người đã đăng ký", "Ai đã đăng ký ngày " + day + "?")]);
      }
      return clarify(unknown + "Bạn muốn kiểm tra ai trong số những người có ca ngày " + day +
        "? Bạn cũng có thể nhập họ tên hoặc mã nhân viên.", "person", actions);
    }
    person = matches[0];
    context.employeeId = person.employee_id;
  }
  if (!specified.length && (/\bca (sang|chieu|toi|dem|trua|\d+)\b/.test(requestedShift) || shiftReply && followup)) {
    return clarify("Bạn muốn xem ca nào trong danh sách?", "shift",
      shifts.map((s) => command(s.shift_name, "Mã ca " + s.shift_id)));
  }
  const title = displayDate(date);
  if (person) {
    selected = selected.filter((shift) => published.some((row) =>
      row.employee_id === person.employee_id && row.shift_id === shift.shift_id));
    if (!selected.length) return {
      answer: person.name + " không có lịch đã công bố phù hợp ngày " + title + ".",
      data_sources: sources.slice(1, 2), schedule_context: context,
      actions: [command("Xem lịch ngày này", "Ai làm ngày " + title + "?")],
    };
  }
  if (!selected.length) return { answer: "Chưa có ca để kiểm tra." };
  const filterRole = !person && roleData.rows.find((r) => contains(text, words(r.role_name)));
  const active = employees.filter((p) => p.enabled !== false &&
    ["active", "1", "dang lam viec", "probation", "thu viec"].includes(fold(p.status)) &&
    (!filterRole || p.roles.includes(filterRole.role_id)));
  const highlights = [];
  const actions = [];
  for (const shift of selected) {
    const id = shift.shift_id;
    const caption = shift.shift_name + " (" + shift.start_time.slice(0, 5) + "–" + shift.end_time.slice(0, 5) + ")";
    const roster = published.filter((s) => s.shift_id === id);
    const absent = person && roster.find((s) => s.employee_id === person.employee_id);
    const signed = new Set(registered.rows.filter((row) => row.shift_id === id).map((row) => row.employee_id));
    const available = active.filter((p) => signed.has(p.employee_id) &&
      !work.some((s) => p.employee_id === s.employee_id && overlaps(shift, s, s.day_offset)));
    let names;
    if (intent === "roster") {
      names = roster.filter((row) => (!person || row.employee_id === person.employee_id) &&
          (!filterRole || row.role_id === filterRole.role_id))
        .map((row) => employees.find((p) => p.employee_id === row.employee_id)?.name + (row.role_name ? " · " + row.role_name : ""));
    } else if (intent === "replace" && absent?.role_id) {
      const qualified = available.filter((p) => p.roles.includes(absent.role_id));
      names = qualified.map((p) => p.name);
      const other = available.filter((p) => !p.roles.includes(absent.role_id));
      highlights.push(caption + " · " + absent.role_name + " — " +
        (names.length ? names.join(", ") : "Chưa có người đúng vai trò."));
      if (other.length) highlights.push("Đã đăng ký và không trùng giờ nhưng khác vai trò — " + other.map((p) => p.name).join(", "));
      continue;
    } else {
      const people = intent === "registered" ? active.filter((p) => signed.has(p.employee_id))
        : intent === "notRegistered" ? active.filter((p) => !signed.has(p.employee_id)) : available;
      names = people.map((p) => p.name);
    }
    highlights.push(caption + " · " + names.length + " người — " + (names.join(", ") || "Không có"));
  }
  const answers = {
    replace: "Người có thể thay " + person?.name,
    free: "Nhân viên đã đăng ký và chưa được xếp vào giờ này",
    registered: "Nhân viên đã đăng ký",
    notRegistered: "Nhân viên chưa đăng ký",
    roster: "Lịch đã công bố" + (person ? " của " + person.name : ""),
  };
  if (intent !== "roster") actions.push(command("Xem người đã xếp", "Ai làm ngày " + title + "?"));
  if (intent !== "free") actions.push(command("Xem người còn rảnh", "Ai rảnh ngày " + title + "?"));
  return {
    answer: answers[intent] + (filterRole ? " · " + filterRole.role_name : "") + " ngày " + title + "." +
      (["replace", "free"].includes(intent) ? " Đã kiểm tra đăng ký và loại các lịch trùng giờ, kể cả ca qua đêm." : ""),
    highlights, actions, data_sources: sources, schedule_context: context,
  };
}

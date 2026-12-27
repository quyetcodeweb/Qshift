import { answerConversation, isConversationRequest, isWorkQuestion } from "./qqConversation.service.js";
import { calendarAnswer, questionDate } from "./scheduleChat.service.js";
import { vietnamDateTimeParts, addDays, isScheduleActiveNow, queryOrEmpty, buildChatDataSources, normalizeVietnamese, action } from "./chatUtils.js";

function employeeChatError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function describePersonalSchedule(schedule) {
  return `${schedule.work_date} · ${schedule.shift_name || "Ca làm"} (${schedule.start_time || "--:--"} - ${
    schedule.end_time || "--:--"
  })`;
}

function employeeChatAction(label, path, description) {
  return action("navigate", label, path, description);
}

async function getEmployeeChatContext(authUser = {}) {
  const userId = authUser?.user_id || authUser?.id;
  if (!userId) {
    throw employeeChatError("Không xác định được phiên đăng nhập.", 401);
  }

  const employeeRows = await queryOrEmpty(
    `SELECT employee_id
     FROM employees
     WHERE user_id = $1
     LIMIT 1`,
    [userId],
  );
  const employee = employeeRows[0];
  if (!employee) {
    throw employeeChatError("Tài khoản này chưa được liên kết với hồ sơ nhân viên.", 403);
  }

  const now = vietnamDateTimeParts();
  const upcomingEnd = addDays(now.date, 7);
  const [todaySchedules, upcomingSchedules, todayAttendance, availabilityRequests, swapRequests, lateRequests] =
    await Promise.all([
      queryOrEmpty(
        `SELECT
           s.schedule_id,
           s.shift_id,
           sh.shift_name,
           TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
           TO_CHAR(sh.end_time, 'HH24:MI') AS end_time,
           TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date
         FROM schedules s
         LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
         WHERE s.employee_id = $1 AND s.status = 'PUBLISHED' AND s.work_date = $2
         ORDER BY sh.start_time ASC, s.schedule_id ASC`,
        [employee.employee_id, now.date],
      ),
      queryOrEmpty(
        `SELECT
           s.schedule_id,
           s.shift_id,
           sh.shift_name,
           TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
           TO_CHAR(sh.end_time, 'HH24:MI') AS end_time,
           TO_CHAR(s.work_date, 'YYYY-MM-DD') AS work_date
         FROM schedules s
         LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
         WHERE s.employee_id = $1 AND s.status = 'PUBLISHED' AND s.work_date BETWEEN $2 AND $3
         ORDER BY s.work_date ASC, sh.start_time ASC
         LIMIT 50`,
        [employee.employee_id, now.date, upcomingEnd],
      ),
      queryOrEmpty(
        `SELECT
           s.schedule_id,
           sh.shift_name,
           TO_CHAR(sh.start_time, 'HH24:MI') AS start_time,
           TO_CHAR(sh.end_time, 'HH24:MI') AS end_time,
           TO_CHAR(a.check_in, 'YYYY-MM-DD HH24:MI:SS') AS check_in,
           TO_CHAR(a.check_out, 'YYYY-MM-DD HH24:MI:SS') AS check_out,
           CASE
             WHEN a.check_in IS NULL AND (s.work_date + sh.start_time) > (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh') THEN 'UPCOMING'
             WHEN a.check_in IS NULL THEN 'NOT_CHECKED_IN'
             WHEN a.status = 'LATE' OR TRUNC(EXTRACT(EPOCH FROM (a.check_in - (s.work_date + sh.start_time))) / 60)::int > 0 THEN 'LATE'
             ELSE 'ON_TIME'
           END AS progress_status,
           CASE
             WHEN a.check_in IS NULL THEN NULL
             ELSE GREATEST(0, TRUNC(EXTRACT(EPOCH FROM (a.check_in - (s.work_date + sh.start_time))) / 60)::int)
           END AS late_minutes
         FROM schedules s
         LEFT JOIN shifts sh ON s.shift_id = sh.shift_id
         LEFT JOIN attendance a ON a.schedule_id = s.schedule_id
         WHERE s.employee_id = $1 AND s.status = 'PUBLISHED' AND s.work_date = $2
         ORDER BY sh.start_time ASC, s.schedule_id ASC`,
        [employee.employee_id, now.date],
      ),
      queryOrEmpty(
        `SELECT id, month, year, COALESCE(status, 'PENDING') AS status
         FROM availability_requests
         WHERE (employee_id = $1 OR user_id = $2)
           AND COALESCE(status, 'PENDING') IN ('PENDING', 'EDIT_PENDING', 'EDIT_APPROVED')
         ORDER BY created_at DESC, id DESC
         LIMIT 10`,
        [employee.employee_id, userId],
      ),
      queryOrEmpty(
        `SELECT swap_request_id, status, TO_CHAR(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI') AS created_at
         FROM shift_swap_requests
         WHERE requester_employee_id = $1 OR target_employee_id = $2
         ORDER BY created_at DESC, swap_request_id DESC
         LIMIT 10`,
        [employee.employee_id, employee.employee_id],
      ),
      queryOrEmpty(
        `SELECT late_request_id, status, requested_minutes
         FROM attendance_late_requests
         WHERE employee_id = $1 AND status = 'PENDING'
         ORDER BY created_at DESC, late_request_id DESC
         LIMIT 10`,
        [employee.employee_id],
      ),
    ]);

  return {
    now,
    today_schedules: todaySchedules,
    upcoming_schedules: upcomingSchedules,
    active_schedules: todaySchedules.filter((schedule) => isScheduleActiveNow(schedule, now)),
    today_attendance: todayAttendance,
    pending_requests: {
      availability: availabilityRequests,
      swaps: swapRequests.filter((request) => request.status === "PENDING_TARGET"),
      late: lateRequests,
    },
  };
}

function buildEmployeeChatAnswer(message, context) {
  const question = normalizeVietnamese(message);
  const guide = (answer, label, path) => ({
    answer, actions: [employeeChatAction(label, path)], highlights: [], followups: [], data_sources: [],
  });
  if (/(nhuong ca|lam thay|tim nguoi thay|thay ca|doi ca)/.test(question)) {
    return guide("Nếu muốn tìm người làm thay, bạn có thể đăng nhường ca. Bạn vẫn phụ trách ca đến khi lịch được chuyển thành công.",
      "Chọn ca của tôi", question.includes("doi ca") ? "/shifts?swap" : "/market?mine");
  }
  if (/(nhan (them )?ca|ca trong|lam them|ca bo sung)/.test(question)) {
    return guide("Mình đã lọc các ca theo vai trò và giờ làm của bạn. Bạn chọn ca rồi xác nhận để nhận thêm nhé.",
      "Xem ca phù hợp", "/market");
  }
  if (/(xin (di )?(tre|muon)|ket xe|tre \d+ phut|muon \d+ phut)/.test(question)) {
    const minutes = Number(question.match(/(\d+)\s*(?:phut|p\b)/)?.[1] || 15);
    if (![5,10,15,20,30,45,60].includes(minutes)) {
      return guide("Bạn chọn mức 5, 10, 15, 20, 30, 45 hoặc 60 phút trong biểu mẫu nhé.", "Chọn thời gian", "/attendance?late=15");
    }
    const date = questionDate(message, context.now.date);
    const candidates = context.upcoming_schedules.filter(row =>
      (!date || row.work_date === date) &&
      (row.work_date > context.now.date || row.start_time > context.now.time));
    const target = candidates.length === 1 ? candidates[0] : null;
    return guide("Mình đã chuẩn bị đơn xin trễ " + minutes + " phút" +
      (target ? " cho " + describePersonalSchedule(target) : "") + ". Bạn kiểm tra ca và nhấn gửi nhé.",
      "Kiểm tra đơn", "/attendance?late=" + minutes + (target ? "&shift=" + target.schedule_id : ""));
  }
  if (/lich ranh|dang ky (ca|lich)|ranh (tat ca|ca|moi|cac|buoi|thu|cuoi)/.test(question)) {
    const month = Number(question.match(/thang\s+(\d{1,2})\b/)?.[1]);
    const next = new Date(context.now.date);
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const request = context.pending_requests.availability.find(item => item.status !== "EDIT_PENDING" &&
      (!month || item.month === month) && (!question.includes("thang sau") ||
        (item.month === next.getUTCMonth()+1 && item.year === next.getUTCFullYear())));
    if (!request) return guide("Mình chưa thấy đợt đăng ký phù hợp đang mở. Bạn kiểm tra yêu cầu của quản lý nhé.", "Xem thông báo", "/notifications");
    const result = guide("Bạn có thể nhập lịch rảnh tháng " + request.month + "/" + request.year +
      ". Kiểm tra lại từng ngày trước khi lưu nhé.", "Mở lịch rảnh",
      "/availabilityPage?month=" + request.month + "&year=" + request.year);
    const time = question.match(/(?:ca|buoi)\s+(sang|trua|chieu|toi|dem)\b/)?.[1];
    const weekend = /(?:thu 7 va chu nhat|cuoi tuan)\s+(?:ranh )?ca ngay/.test(question);
    const except = [...question.matchAll(/ngay\s+(\d{1,2})\s+(?:minh |toi )?ban\b/g)].map(m => Number(m[1]));
    const rest = question.replace(/ngay\s+\d{1,2}\s+(?:minh |toi )?ban\b/g,"")
      .replace(/(?:thu 7 va chu nhat|cuoi tuan)\s+(?:ranh )?ca ngay/,"");
    if (time && /tat ca|moi (ngay|buoi)|hang ngay/.test(question) &&
        !/khong|tru |ban\b|thu \d|chu nhat|cuoi tuan|ngay \d/.test(rest) &&
        [...question.matchAll(/(?:ca|buoi)\s+(sang|trua|chieu|toi|dem)\b/g)].length === 1 &&
        except.every(day => day > 0 && day <= new Date(Date.UTC(request.year,request.month,0)).getUTCDate())) {
      result.actions[0].availability = { time, weekend, except, requestId: request.id };
      result.answer = "Mình đã chuẩn bị gợi ý theo ca cho tháng " + request.month + "/" + request.year +
        ". Mở lịch rảnh để xem và áp dụng trước khi gửi.";
    }
    return result;
  }

  const asksCurrentShift =
    /\b(dang lam|dang truc|dang trong ca|hien tai|bay gio)\b/.test(question) && !/cham cong|check ?(in|out)/.test(question);
  if (asksCurrentShift) {
    const active = context.active_schedules || [];
    return {
      answer: active.length
        ? `Hiện tại (${context.now.time}), bạn đang có ${active.length} ca: ${active
            .map(describePersonalSchedule)
            .join("; ")}.`
        : `Hiện tại (${context.now.time}), chưa thấy ca làm đã công bố nào của bạn đang diễn ra.`,
      highlights: active.length ? ["Thời gian được tính theo múi giờ Việt Nam."] : [],
      followups: ["Bạn có thể hỏi tiếp: Hôm nay tôi làm ca nào?"],
      actions: [employeeChatAction("Xem lịch của tôi", "/shifts", "Mở lịch làm việc cá nhân")],
      data_sources: buildChatDataSources(["active_schedules"]),
    };
  }

  const asksAttendance =
    /\b(cham cong|cham vao|cham ra|check ?in|check ?out|di tre)\b/.test(question);
  if (asksAttendance) {
    const records = context.today_attendance || [];
    const lateCount = records.filter((record) => record.progress_status === "LATE").length;
    const missingCount = records.filter((record) => record.progress_status === "NOT_CHECKED_IN").length;
    return {
      answer: records.length
        ? `Hôm nay bạn có ${records.length} ca chấm công: ${records.filter((record) => record.check_in).length} đã check-in, ${lateCount} đi trễ và ${missingCount} chưa check-in.`
        : "Hôm nay chưa có ca đã công bố để đối chiếu chấm công của bạn.",
      highlights: records.map((record) => {
        const status = record.progress_status === "LATE"
          ? `trễ ${record.late_minutes || 0} phút`
          : record.progress_status === "NOT_CHECKED_IN"
            ? "chưa check-in"
            : record.progress_status === "UPCOMING"
              ? "ca sắp tới"
              : "đúng giờ";
        return `${record.shift_name || "Ca làm"} (${record.start_time}): ${status}.`;
      }),
      followups: ["Bạn có thể mở chấm công để kiểm tra hoặc cập nhật theo quy định của công ty."],
      actions: [employeeChatAction("Xem chấm công", "/attendance", "Mở trang chấm công")],
      data_sources: buildChatDataSources(["today_attendance"]),
    };
  }

  const asksRequests =
    question.includes("yeu cau") || question.includes("doi ca") || question.includes("lich ranh") || question.includes("xin tre");
  if (asksRequests) {
    const requests = context.pending_requests || {};
    const total = (requests.availability?.length || 0) + (requests.swaps?.length || 0) + (requests.late?.length || 0);
    return {
      answer: total
        ? `Bạn đang có ${total} yêu cầu chờ xử lý.`
        : "Bạn hiện không có yêu cầu lịch rảnh, đổi ca hoặc xin trễ nào đang chờ xử lý.",
      highlights: total
        ? [
            `Lịch rảnh: ${requests.availability?.length || 0}.`,
            `Đổi ca: ${requests.swaps?.length || 0}.`,
            `Xin trễ: ${requests.late?.length || 0}.`,
          ]
        : [],
      followups: ["Bạn có thể mở trang lịch để gửi hoặc kiểm tra yêu cầu của mình."],
      actions: [employeeChatAction("Xem lịch của tôi", "/shifts", "Mở lịch và yêu cầu cá nhân")],
      data_sources: buildChatDataSources(["pending_requests"]),
    };
  }

  const date = questionDate(message, context.now.date);
  if (date && date !== context.now.date && /\b(lich|ca|lam|truc)\b/.test(question)) {
    if (date === "invalid") return { answer: "Bạn kiểm tra lại ngày, tháng và năm nhé." };
    if (date < context.now.date || date > addDays(context.now.date, 7)) {
      return { answer: "Ngày này nằm ngoài lịch 7 ngày tới. Bạn có thể xem lịch cá nhân theo tháng.",
        actions: [employeeChatAction("Xem lịch của tôi", "/shifts", "Mở lịch làm việc cá nhân")] };
    }
    const rows = context.upcoming_schedules.filter(item => item.work_date === date);
    const label = date.split("-").reverse().join("/");
    return {
      answer: rows.length ? "Ngày " + label + " bạn có " + rows.length + " ca đã công bố."
        : "Bạn chưa có ca đã công bố ngày " + label + ".",
      highlights: rows.map(describePersonalSchedule),
      data_sources: buildChatDataSources(["upcoming_schedules"]),
    };
  }

  const asksToday =
    date === context.now.date || /^(hom nay|today|lich|lich minh|lich toi)$/.test(question) ||
    (!/tuan|sap toi|7 ngay|ngay toi|thang/.test(question) &&
      /\b(lich cua|ca cua|lam ca|co ca|may ca|vao ca|tan ca|lich lam|di lam|gio lam|lam may gio)\b/.test(question));
  if (asksToday) {
    const schedules = context.today_schedules || [];
    return {
      answer: schedules.length
        ? `Hôm nay (${context.now.date}) bạn có ${schedules.length} ca: ${schedules
            .map(describePersonalSchedule)
            .join("; ")}.`
        : `Hôm nay (${context.now.date}) chưa có ca làm đã công bố cho bạn.`,
      highlights: schedules.length ? ["Lịch chỉ hiển thị các ca đã được công bố."] : [],
      followups: ["Bạn có thể hỏi tiếp: Lịch 7 ngày tới của tôi thế nào?"],
      actions: [employeeChatAction("Xem lịch của tôi", "/shifts", "Mở lịch làm việc cá nhân")],
      data_sources: buildChatDataSources(["today_schedules"]),
    };
  }

  const asksUpcoming =
    question.includes("tuan") || question.includes("sap toi") || question.includes("7 ngay") || question.includes("ngay toi");
  if (asksUpcoming) {
    const schedules = context.upcoming_schedules || [];
    return {
      answer: schedules.length
        ? `Trong 7 ngày tới, bạn có ${schedules.length} ca đã được công bố.`
        : "Bạn chưa có ca làm đã công bố trong 7 ngày tới.",
      highlights: schedules.slice(0, 8).map(describePersonalSchedule),
      followups: ["Bạn có thể mở lịch để xem toàn bộ các ca của mình."],
      actions: [employeeChatAction("Xem lịch của tôi", "/shifts", "Mở lịch làm việc cá nhân")],
      data_sources: buildChatDataSources(["upcoming_schedules"]),
    };
  }

  return {
    answer: "Bạn muốn mình kiểm tra ca nào hoặc ngày nào? Bạn có thể nói “mai mình làm ca nào?” hoặc mở lịch cá nhân nhé.",
    actions: [employeeChatAction("Mở lịch cá nhân", "/shifts")],
  };
}

export async function answerEmployeeChat({ message, user, history, scheduleContext, memoryUserId }) {
  if (user?.role !== "EMPLOYEE") {
    throw employeeChatError("Chỉ nhân viên mới có thể dùng trợ lý cá nhân.", 403);
  }
  if (!(user.user_id || user.id)) throw employeeChatError("Không xác định được phiên đăng nhập.", 401);

  const text = normalizeVietnamese(message).replace(/[^a-z0-9]+/g, " ").trim();
  const restricted = text.replace(/\b(viet|soan) email\b/g, "").replace(/\b(nang|chat|so|khoi|thoi) luong\b/g, "");
  if (/\b(luong|salary|payroll|nhan vien khac|danh sach nhan vien|so dien thoai|email|dia chi|ai dang lam|ai lam viec|ai lam ca|ai di lam|bao cao|thong ke|ho so nhan vien)\b/.test(restricted)) {
    return { answer: "Mình chỉ có thể tra cứu lịch, chấm công và yêu cầu của chính bạn. QQ không cung cấp lương hoặc thông tin riêng của người khác trong chat này." };
  }

  const now = vietnamDateTimeParts();
  const calendar = calendarAnswer(message, now, { calendar: scheduleContext?.calendar === true });
  if (calendar) return calendar;

  // Carry only the subject of a follow-up, never the identity or rows from the client.
  const followup = scheduleContext?.personalSchedule === true &&
    /^(?:(?:con|the|vay) )*(?:hom nay|mai|ngay mai|ngay kia|ngay mot|thu \w+|chu nhat|\d{1,2} \d{1,2}(?: \d{4})?)(?: thi sao)?$/.test(text);
  if (isConversationRequest(message) || (!followup && !isWorkQuestion(message) &&
      !/\b(ranh (tat ca|ca|moi|cac|buoi|thu|cuoi)|dang lam ca|dang lam khong)\b/.test(text))) {
    return answerConversation({ message, history, now, memoryUserId });
  }
  const context = await getEmployeeChatContext(user);
  // "Mai" in an employee's own schedule refers to tomorrow, not a colleague named Mai.
  const query = message.replace(/^mai\b/i, "ngày mai");
  const result = buildEmployeeChatAnswer(followup ? query + " lịch làm" : query, context);
  if (result.data_sources?.some(source => ["today_schedules", "upcoming_schedules", "active_schedules"].includes(source.key))) {
    result.schedule_context = { personalSchedule: true };
  }
  return result;
}

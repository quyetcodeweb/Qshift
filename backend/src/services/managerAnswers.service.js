import { vietnamDateTimeParts, buildChatDataSources, normalizeVietnamese, action } from "./chatUtils.js";

export function buildChatFallback(message, context) {
  const question = normalizeVietnamese(message);
  const asksIdentity =
    question.includes("ban la ai") ||
    question.includes("m la ai") ||
    question.includes("may la ai") ||
    question.includes("tro ly gi") ||
    question.includes("ai vay");

  if (asksIdentity) {
    return {
      answer:
        "Mình là QQ, AI quản lý của Qshift. QQ hỗ trợ admin phân tích lịch làm, kiểm tra chấm công, tóm tắt yêu cầu và gợi ý thao tác từ dữ liệu hệ thống.",
      highlights: [
        "QQ chỉ dùng dữ liệu Qshift trong hệ thống để hỗ trợ phiên làm việc này.",
        "Các quyết định như duyệt, hủy hoặc sửa lịch vẫn cần admin xác nhận.",
      ],
      followups: [
        "Bạn có thể hỏi: Bây giờ ai đang làm việc?",
        "Bạn có thể hỏi: Hôm nay có gì cần giải quyết?",
      ],
      actions: [
        action("navigate", "Tạo lịch", "/createSchedule", "Mở trang tạo lịch"),
        action("navigate", "Yêu cầu", "/shiftSwaps", "Mở trang xử lý yêu cầu"),
      ],
    };
  }

  const navigation = navigationActionFor(question);
  if (navigation) {
    return {
      answer: navigation.answer,
      highlights: navigation.highlights,
      followups: navigation.followups,
      actions: navigation.actions,
    };
  }

  if (isTaskQuestion(question)) {
    const tasks = context.tasks || [];
    const openTasks = tasks.filter((task) => Number(task.count) > 0);
    return {
      answer: openTasks.length
        ? `Hôm nay có ${openTasks.reduce((sum, task) => sum + Number(task.count || 0), 0)} việc cần xem: ${openTasks
            .map((task) => `${task.count} ${task.label}`)
            .join(", ")}.`
        : "Hôm nay chưa thấy việc nào cần admin xử lý ngay trong các luồng yêu cầu chính.",
      highlights: openTasks.map((task) => task.description),
      followups: [
        "Bạn có thể bấm nút bên dưới để đi thẳng tới màn hình xử lý.",
        "Mình không thực hiện thao tác xóa trong chat.",
      ],
      actions: openTasks.map((task) =>
        action("navigate", task.action_label, task.path, task.description),
      ),
    };
  }

  if (isLateAttendanceQuestion(question)) {
    const now = context.now || vietnamDateTimeParts();
    const lateRows = context.today_late_attendance || [];
    const todayAttendance = context.today_attendance || [];
    const pendingLateRequests = context.today_late_requests || [];
    const missingCheckins = todayAttendance.filter(
      (record) => !record.check_in && record.progress_status === "NOT_CHECKED_IN",
    );

    if (lateRows.length) {
      return {
        answer: `Hôm nay (${now.date}) có ${lateRows.length} ca được ghi nhận đi trễ.`,
        highlights: lateRows.map((record) => {
          const minutes = Number(record.late_minutes || 0);
          const lateText = minutes > 0 ? `trễ ${minutes} phút` : "trễ";
          return `${record.employee_name || `NV #${record.employee_id}`} - ${record.shift_name} (${record.start_time}): check-in ${record.check_in || "-"}, ${lateText}.`;
        }),
        followups: pendingLateRequests.length
          ? [`Ngoài ra có ${pendingLateRequests.length} yêu cầu xin trễ hôm nay đang chờ xử lý.`]
          : missingCheckins.length
            ? [`Có ${missingCheckins.length} ca đã tới giờ nhưng chưa check-in, cần kiểm tra riêng trước khi kết luận.`]
            : ["Bạn có muốn mở trang chấm công để xem chi tiết không?"],
        actions: [
          action("navigate", "Xem chấm công", "/attendance", "Mở trang chấm công hôm nay"),
          action("navigate", "Báo cáo chấm công", "/attendance/history", "Mở lịch sử chấm công"),
        ],
      };
    }

    return {
      answer: `Hôm nay (${now.date}) chưa ghi nhận nhân viên nào check-in trễ trong dữ liệu chấm công hiện có.`,
      highlights: [
        todayAttendance.length
          ? `Đã kiểm tra ${todayAttendance.length} ca có lịch hôm nay.`
          : "Hôm nay chưa có ca làm đã công bố để đối chiếu chấm công.",
        pendingLateRequests.length
          ? `Có ${pendingLateRequests.length} yêu cầu xin trễ hôm nay đang chờ duyệt.`
          : "Không thấy yêu cầu xin trễ hôm nay đang chờ duyệt.",
      ],
      followups: missingCheckins.length
        ? [`Có ${missingCheckins.length} ca đã tới giờ nhưng chưa check-in, nên cần kiểm tra vắng/chưa chấm công riêng.`]
        : ["Bạn có thể hỏi tiếp: Hôm nay ai chưa check-in?"],
      actions: [
        action("navigate", "Xem chấm công", "/attendance", "Mở trang chấm công hôm nay"),
        action("navigate", "Báo cáo chấm công", "/attendance/history", "Mở lịch sử chấm công"),
      ],
    };
  }

  if (isTodayWorkerCountQuestion(question)) {
    const todaySchedules = context.today_schedules || [];
    const now = context.now || vietnamDateTimeParts();
    const counts = new Map();

    todaySchedules.forEach((schedule) => {
      const key = schedule.employee_name || `NV #${schedule.employee_id}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);

    if (!sorted.length) {
      return {
        answer: `Hôm nay (${now.date}) chưa có nhân viên nào được xếp lịch làm việc.`,
        highlights: ["QQ đã kiểm tra lịch làm hôm nay trong hệ thống."],
        followups: ["Bạn có muốn mở lịch chung để kiểm tra ngày hôm nay không?"],
        actions: [
          action("navigate", "Xem lịch hôm nay", "/shifts", "Mở lịch chung"),
          action("navigate", "Tạo lịch", "/createSchedule", "Mở trang tạo/sửa lịch"),
        ],
      };
    }

    return {
      answer: `Hôm nay (${now.date}) có ${sorted.length} nhân viên làm việc, với tổng cộng ${todaySchedules.length} ca đã công bố.`,
      highlights: sorted
        .slice(0, 8)
        .map(([name, count]) => `${name}: ${count} ca`),
      followups: [
        "Bạn có thể hỏi tiếp: Bây giờ ai đang làm việc?",
        "Bạn có thể hỏi tiếp: Hôm nay có ai đi trễ không?",
      ],
      actions: [
        action("navigate", "Xem lịch hôm nay", "/shifts", "Mở lịch chung"),
        action("navigate", "Xem chấm công", "/attendance", "Mở trang chấm công"),
      ],
    };
  }

  if (isTodayLoadQuestion(question)) {
    const todaySchedules = context.today_schedules || [];
    const now = context.now || vietnamDateTimeParts();
    const counts = new Map();

    todaySchedules.forEach((schedule) => {
      const key = schedule.employee_name || `NV #${schedule.employee_id}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    const sorted = [...counts.entries()].sort((a, b) => {
      if (question.includes("it ca") || question.includes("ít ca")) return a[1] - b[1];
      return b[1] - a[1];
    });
    const top = sorted[0];

    if (!top) {
      return {
        answer: `Hôm nay (${now.date}) chưa có ca làm đã công bố trong hệ thống.`,
        highlights: [],
        followups: ["Bạn có thể mở trang tạo lịch để kiểm tra bộ lọc ngày hôm nay."],
        actions: [action("navigate", "Tạo lịch", "/createSchedule", "Mở trang tạo lịch")],
      };
    }

    const sameCount = sorted.filter((item) => item[1] === top[1]);
    const mode = question.includes("it ca") || question.includes("ít ca") ? "ít ca nhất" : "nhiều ca nhất";

    return {
      answer: `Hôm nay (${now.date}), ${sameCount
        .map(([name]) => name)
        .join(", ")} đang làm ${mode} với ${top[1]} ca.`,
      highlights: sameCount.map(([name, count]) => `${name}: ${count} ca`),
      followups: [
        "Bạn có muốn xem lịch làm việc hôm nay không?",
        `Bạn có muốn mở trang lịch để kiểm tra chi tiết ${sameCount[0][0]} không?`,
      ],
      actions: [
        action("navigate", "Xem lịch hôm nay", "/shifts", "Mở lịch làm hôm nay"),
        action("navigate", "Tạo lịch", "/createSchedule", "Mở trang tạo/sửa lịch"),
      ],
    };
  }

  const asksCurrentWorkers =
    question.includes("dang lam") ||
    question.includes("dang") ||
    question.includes("bay gio") ||
    question.includes("hien tai") ||
    question.includes("dang truc") ||
    question.includes("ai lam viec");

  if (asksCurrentWorkers) {
    const activeSchedules = context.active_schedules || [];
    const now = context.now || vietnamDateTimeParts();
    const answer = activeSchedules.length
      ? `Hiện tại (${now.time}, ${now.date}) đang có ${activeSchedules.length} nhân viên làm việc: ${activeSchedules
          .map(
            (item) =>
              `${item.employee_name || `NV #${item.employee_id}`} - ${item.shift_name} (${item.start_time} - ${item.end_time})`,
          )
          .join("; ")}.`
      : `Hiện tại (${now.time}, ${now.date}) không thấy nhân viên nào đang trong ca làm đã công bố.`;

    return {
      answer,
      highlights: [],
      followups: activeSchedules.length
        ? ["Kiểm tra trang chấm công để xác nhận nhân viên đã check-in."]
        : ["Kiểm tra lịch hôm nay hoặc ca qua đêm nếu bạn kỳ vọng đang có người làm."],
      actions: [
        action("navigate", "Chấm công", "/attendance", "Mở trang chấm công"),
        action("navigate", "Lịch làm", "/shifts", "Mở lịch làm"),
      ],
    };
  }

  return {
    answer: "Mình chưa hiểu rõ câu này. Bạn muốn kiểm tra lịch làm, tìm người thay ca hay xem các yêu cầu đang chờ?",
    highlights: [], followups: [], data_sources: [],
    actions: [
      { type: "ask", label: "Lịch ngày mai", prompt: "Ai làm ngày mai?" },
      { type: "ask", label: "Tìm người thay ca", prompt: "Ai có thể thay ca hôm nay?" },
      { type: "ask", label: "Việc cần xử lý", prompt: "Hôm nay có gì cần xử lý?" },
    ],
  };
}

function displayEmployeeName(row = {}) {
  return row.employee_name || `Nhân viên #${row.employee_id}`;
}

function scopeText(context = {}, isToday = false) {
  if (isToday) return `hôm nay (${context.now?.date || ""})`;
  const month = context.scope?.month;
  const year = context.scope?.year;
  return month && month !== "all" && year && year !== "all"
    ? `tháng ${month}/${year}`
    : "phạm vi lịch đang xem";
}

function groupScheduleRows(rows = [], keyForRow, valueName) {
  const grouped = new Map();
  rows.forEach((row) => {
    const key = keyForRow(row);
    if (!key) return;
    const item = grouped.get(key) || { name: valueName(row), count: 0, days: new Set() };
    item.count += Number(row.shift_count || 1);
    if (row.work_date) item.days.add(row.work_date);
    grouped.set(key, item);
  });
  return [...grouped.values()].map((item) => ({
    ...item,
    day_count: item.days.size || Number(item.work_day_count || 0),
  }));
}

export function buildDataReasoningFallback(message, context = {}) {
  const question = normalizeVietnamese(message);
  const isToday = question.includes("hom nay") || question.includes("today");
  const scheduleRows = isToday
    ? groupScheduleRows(
        context.today_schedules || [],
        (row) => row.employee_id,
        displayEmployeeName,
      )
    : (context.schedule_workload || []).map((row) => ({
        name: displayEmployeeName(row),
        count: Number(row.shift_count || 0),
        day_count: Number(row.work_day_count || 0),
      }));
  const scope = scopeText(context, isToday);

  const asksShiftDensity =
    (question.includes("ca nao") || question.includes("ca gi") || question.includes("shift")) &&
    (question.includes("dong") ||
      question.includes("nhieu nguoi") ||
      question.includes("it nguoi") ||
      question.includes("thieu nguoi"));

  if (asksShiftDensity) {
    const rows = isToday
      ? groupScheduleRows(
          context.today_schedules || [],
          (row) => row.shift_id,
          (row) => row.shift_name || `Ca #${row.shift_id}`,
        )
      : (context.shift_workload || []).map((row) => ({
          name: row.shift_name || `Ca #${row.shift_id}`,
          count: Number(row.employee_count || 0),
          day_count: Number(row.work_day_count || 0),
        }));
    const wantsLowest = question.includes("it nguoi") || question.includes("thieu nguoi");
    const sorted = [...rows].sort((a, b) =>
      wantsLowest ? a.count - b.count : b.count - a.count,
    );
    const leading = sorted[0];

    if (!leading) {
      return {
        answer: `Chưa có lịch đã công bố trong ${scope} để so sánh mật độ từng ca.`,
        highlights: [],
        followups: ["Bạn có thể tạo hoặc công bố lịch trước khi kiểm tra phân bổ ca."],
        actions: [action("navigate", "Tạo lịch", "/createSchedule", "Mở trang tạo lịch")],
        data_sources: buildChatDataSources([isToday ? "today_schedules" : "schedule_scope"]),
      };
    }

    const tied = sorted.filter((row) => row.count === leading.count).slice(0, 3);
    return {
      answer: `${tied.map((row) => row.name).join(", ")} đang có ${
        wantsLowest ? "ít" : "nhiều"
      } nhân sự được xếp nhất trong ${scope}: ${leading.count} lượt phân công.`,
      highlights: sorted.slice(0, 4).map((row) => `${row.name}: ${row.count} lượt phân công`),
      followups: ["Số liệu là lượt phân công; cần đối chiếu yêu cầu nhân sự của từng ca trước khi kết luận thiếu người."],
      actions: [action("navigate", "Xem lịch làm việc", "/shifts", "Mở lịch làm việc")],
      data_sources: buildChatDataSources([isToday ? "today_schedules" : "schedule_scope"]),
    };
  }

  const asksWorkload =
    question.includes("nhieu ca") ||
    question.includes("it ca") ||
    question.includes("qua tai") ||
    question.includes("phan bo ca") ||
    question.includes("lam nhieu nhat") ||
    question.includes("lam it nhat");

  if (asksWorkload) {
    const wantsLowest =
      question.includes("it ca") || question.includes("lam it nhat");
    const sorted = [...scheduleRows].sort((a, b) =>
      wantsLowest ? a.count - b.count : b.count - a.count,
    );
    const leading = sorted[0];

    if (!leading) {
      return {
        answer: `Chưa có lịch đã công bố trong ${scope} để phân tích tải ca theo nhân viên.`,
        highlights: [],
        followups: ["Bạn có thể chọn một phạm vi có lịch đã công bố rồi hỏi lại."],
        actions: [action("navigate", "Xem lịch làm việc", "/shifts", "Mở lịch làm việc")],
        data_sources: buildChatDataSources([isToday ? "today_schedules" : "schedule_scope"]),
      };
    }

    const tied = sorted.filter((row) => row.count === leading.count).slice(0, 3);
    const total = sorted.reduce((sum, row) => sum + row.count, 0);
    return {
      answer: `${tied.map((row) => row.name).join(", ")} có ${
        wantsLowest ? "ít" : "nhiều"
      } ca nhất trong ${scope}: ${leading.count} ca.`,
      highlights: [
        `Tổng ${total} ca đã công bố cho ${sorted.length} nhân viên.`,
        ...sorted.slice(0, 4).map((row) => `${row.name}: ${row.count} ca${row.day_count ? ` / ${row.day_count} ngày` : ""}`),
      ],
      followups: ["Bạn có thể hỏi tiếp: Ca nào đang đông hoặc ít người nhất?"],
      actions: [action("navigate", "Xem lịch làm việc", "/shifts", "Mở lịch làm việc")],
      data_sources: buildChatDataSources([isToday ? "today_schedules" : "schedule_scope"]),
    };
  }

  const asksUpcoming =
    question.includes("tuan nay") ||
    question.includes("sap toi") ||
    question.includes("7 ngay") ||
    question.includes("ngay toi");
  if (asksUpcoming) {
    const rows = context.operational?.upcoming_schedules_7d || [];
    const byDate = groupScheduleRows(
      rows,
      (row) => row.work_date,
      (row) => row.work_date,
    );
    if (!byDate.length) {
      return {
        answer: "Chưa có lịch đã công bố trong 7 ngày tới.",
        highlights: [],
        followups: ["Bạn có thể mở trang tạo lịch để kiểm tra và công bố lịch."],
        actions: [action("navigate", "Tạo lịch", "/createSchedule", "Mở trang tạo lịch")],
        data_sources: buildChatDataSources(["upcoming_schedules"]),
      };
    }
    return {
      answer: `Trong 7 ngày tới có ${rows.length} lượt phân công trên ${byDate.length} ngày đã có lịch.`,
      highlights: byDate.slice(0, 7).map((row) => `${row.name}: ${row.count} ca`),
      followups: ["Bạn có thể hỏi tiếp về tải ca hoặc nhân sự trong ngày cụ thể."],
      actions: [action("navigate", "Xem lịch làm việc", "/shifts", "Mở lịch làm việc")],
      data_sources: buildChatDataSources(["upcoming_schedules"]),
    };
  }

  const asksAttendanceOverview =
    !isLateAttendanceQuestion(question) &&
    (question.includes("cham cong") ||
      question.includes("check in") ||
      question.includes("checkin") ||
      question.includes("vang mat"));
  if (asksAttendanceOverview) {
    const summary = context.context_summary?.attendance_today || {};
    const total = Number(context.today_attendance?.length || 0);
    return {
      answer: total
        ? `Hôm nay có ${total} bản ghi chấm công: ${summary.checked_in || 0} đang trong ca, ${
            summary.completed || 0
          } đã kết thúc, ${summary.late || 0} đi trễ và ${summary.not_checked_in || 0} chưa check-in.`
        : "Hôm nay chưa có bản ghi chấm công để tổng hợp.",
      highlights: total
        ? [
            `Đúng giờ: ${summary.on_time || 0}.`,
            `Ca sắp tới: ${summary.upcoming || 0}.`,
          ]
        : [],
      followups: ["Bạn có thể hỏi tiếp: Hôm nay có ai đi trễ không?"],
      actions: [action("navigate", "Xem chấm công", "/attendance", "Mở trang chấm công")],
      data_sources: buildChatDataSources(["today_attendance"]),
    };
  }

  const asksPayroll = question.includes("luong") || question.includes("payroll");
  if (asksPayroll) {
    const rows = context.operational?.payroll_records || [];
    const totalSalary = rows.reduce((sum, row) => sum + Number(row.total_salary || 0), 0);
    const totalHours = rows.reduce((sum, row) => sum + Number(row.total_hours || 0), 0);
    return {
      answer: rows.length
        ? `Đã tìm thấy ${rows.length} bản ghi lương gần đây, tổng ${totalHours.toLocaleString("vi-VN")} giờ và ${totalSalary.toLocaleString("vi-VN")} VNĐ.`
        : "Chưa có bản ghi lương để tổng hợp.",
      highlights: rows.slice(0, 5).map(
        (row) => `${row.employee_name || "Nhân viên"} · ${row.month}/${row.year}: ${Number(row.total_salary || 0).toLocaleString("vi-VN")} VNĐ`,
      ),
      followups: ["Bạn có thể hỏi tiếp về nhân viên hoặc kỳ lương cụ thể."],
      actions: [action("navigate", "Mở bảng lương", "/payroll?tab=salary", "Mở trang bảng lương")],
      data_sources: buildChatDataSources(["payroll_records"]),
    };
  }

  const asksEmployeeDirectory =
    question.includes("danh sach nhan vien") || question.includes("ho so nhan vien") || question.includes("tai khoan nhan vien");
  if (asksEmployeeDirectory) {
    const rows = context.operational?.employee_directory || [];
    return {
      answer: rows.length
        ? `Hệ thống có ${rows.length} hồ sơ nhân viên trong danh mục hiện tại.`
        : "Chưa có hồ sơ nhân viên để hiển thị.",
      highlights: rows.slice(0, 8).map(
        (row) => `${row.name || "Nhân viên"} · ${row.employee_status || "Chưa rõ trạng thái"} · ${row.account_role || "Chưa có tài khoản"}`,
      ),
      followups: ["Bạn có thể nêu tên nhân viên để QQ tra cứu chi tiết hơn khi dữ liệu phù hợp."],
      actions: [action("navigate", "Mở quản lý nhân viên", "/employeePage", "Mở hồ sơ nhân viên")],
      data_sources: buildChatDataSources(["employee_directory"]),
    };
  }

  const asksAttendanceHistory =
    question.includes("lich su cham cong") || question.includes("cham cong gan day");
  if (asksAttendanceHistory) {
    const rows = context.operational?.attendance_history || [];
    return {
      answer: rows.length
        ? `Đã tìm thấy ${rows.length} bản ghi chấm công gần đây trong phạm vi tra cứu.`
        : "Chưa có bản ghi chấm công lịch sử để hiển thị.",
      highlights: rows.slice(0, 8).map(
        (row) => `${row.work_date || "-"} · ${row.employee_name || "Nhân viên"} · ${row.shift_name || "Ca làm"} · vào ${row.check_in || "-"}`,
      ),
      followups: ["Bạn có thể hỏi tiếp về một nhân viên hoặc ngày cụ thể."],
      actions: [action("navigate", "Mở lịch sử chấm công", "/attendance/history", "Mở lịch sử chấm công")],
      data_sources: buildChatDataSources(["attendance_history"]),
    };
  }

  return null;
}

function isTaskQuestion(question) {
  return (
    question.includes("hom nay co gi") ||
    question.includes("can giai quyet") ||
    question.includes("viec can lam") ||
    question.includes("can xu ly") ||
    question.includes("xu ly yeu cau") ||
    question.includes("co gi can")
  );
}

function isTodayLoadQuestion(question) {
  return (
    question.includes("hom nay") &&
    (question.includes("nhieu ca") ||
      question.includes("nhiều ca") ||
      question.includes("it ca") ||
      question.includes("ít ca") ||
      question.includes("lam may ca") ||
      question.includes("làm mấy ca"))
  );
}

function isTodayWorkerCountQuestion(question) {
  return (
    (question.includes("hom nay") || question.includes("today")) &&
    (question.includes("bao nhieu nguoi") ||
      question.includes("may nguoi") ||
      question.includes("so nguoi") ||
      question.includes("bao nhieu nhan vien") ||
      question.includes("may nhan vien")) &&
    (question.includes("lam viec") ||
      question.includes("di lam") ||
      question.includes("lam") ||
      question.includes("co lich"))
  );
}

function isLateAttendanceQuestion(question) {
  return (
    (question.includes("hom nay") || question.includes("today")) &&
    (question.includes("di tre") ||
      question.includes("tre khong") ||
      question.includes("tre ca") ||
      question.includes("muon") ||
      question.includes("check-in tre") ||
      question.includes("checkin tre") ||
      question.includes("late"))
  );
}

function navigationActionFor(question) {
  if (question.includes("xoa") || question.includes("xóa")) {
    return {
      answer:
        "Mình không hỗ trợ thao tác xóa trong chat. Nếu cần xóa, admin hãy vào đúng màn hình và xác nhận trực tiếp.",
      highlights: ["Đây là giới hạn an toàn để tránh xóa nhầm dữ liệu vận hành."],
      followups: ["Mình vẫn có thể mở trang liên quan để bạn tự kiểm tra."],
      actions: [action("navigate", "Mở yêu cầu", "/shiftSwaps", "Mở trang yêu cầu")],
    };
  }

  const routes = [
    {
      keys: ["them nhan vien", "sua nhan vien", "nhan vien", "nhan su"],
      answer: "Mình có thể mở trang nhân sự để admin thêm hoặc sửa thông tin nhân viên.",
      label: "Nhân sự",
      path: "/employeePage",
    },
    {
      keys: ["them lich", "sua lich", "tao lich", "xep lich", "lich lam"],
      answer: "Mình có thể mở trang tạo lịch để admin thêm, sửa hoặc tự động xếp lịch.",
      label: "Tạo lịch",
      path: "/createSchedule",
    },
    {
      keys: ["yeu cau", "doi ca", "lich ranh", "xin nghi", "phan hoi"],
      answer: "Mình có thể mở trang yêu cầu để admin xử lý đổi ca, lịch rảnh và phản hồi.",
      label: "Yêu cầu",
      path: "/shiftSwaps",
    },
    {
      keys: ["cham cong", "di tre"],
      answer: "Mình có thể mở trang chấm công để admin kiểm tra trạng thái hôm nay.",
      label: "Chấm công",
      path: "/attendance",
    },
    {
      keys: ["luong", "bang luong", "payroll"],
      answer: "Mình có thể mở trang lương để admin kiểm tra bảng lương và phản hồi.",
      label: "Lương",
      path: "/payroll?tab=salary",
    },
    {
      keys: ["thong ke", "bao cao"],
      answer: "Mình có thể mở trang thống kê để admin xem báo cáo tổng quan.",
      label: "Thống kê",
      path: "/statistics",
    },
  ];

  const matched = routes.find((route) => route.keys.some((key) => question.includes(key)));
  if (!matched) return null;

  return {
    answer: matched.answer,
    highlights: ["Mình sẽ không tự ghi dữ liệu nếu chưa có màn hình xác nhận từ admin."],
    followups: ["Sau khi mở trang, bạn có thể thao tác thêm/sửa trực tiếp ở form của hệ thống."],
    actions: [action("navigate", matched.label, matched.path, matched.answer)],
  };
}

export function shouldUseImmediateLocalAnswer(message) {
  const question = normalizeVietnamese(message);
  return (
    question.includes("ban la ai") ||
    question.includes("m la ai") ||
    question.includes("may la ai") ||
    question.includes("tro ly gi") ||
    question.includes("ai vay") ||
    question.includes("xoa") ||
    question.includes("xóa")
  );
}

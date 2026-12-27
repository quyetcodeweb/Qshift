// Lock screens may be visible to others. Do not forward salary amounts, names,
// reasons for rejection, or free text from managers to a device.
const templates = {
  AVAILABILITY_FILL_REQUEST: ["Yêu cầu nhập lịch rảnh", "Quản lý yêu cầu bạn nhập lịch rảnh", "/availabilityPage"],
  AVAILABILITY_FILL_REMINDER: ["Nhắc nhập lịch rảnh", "Bạn chưa hoàn tất lịch rảnh", "/availabilityPage"],
  AVAILABILITY_EDIT_APPROVED: ["Đã duyệt chỉnh sửa", "Bạn có thể sửa lịch rảnh", "/availabilityPage"],
  AVAILABILITY_EDIT_REJECTED: ["Lịch rảnh", "Quản lý đã từ chối yêu cầu sửa lịch rảnh"],
  AVAILABILITY_APPROVED: ["Lịch rảnh", "Quản lý đã duyệt lịch rảnh"],
  AVAILABILITY_REJECTED: ["Lịch rảnh", "Quản lý đã từ chối lịch rảnh"],
  SHIFT_SWAP_TARGET_REQUEST: ["Đề nghị đổi ca", "Bạn có yêu cầu đổi ca mới. Mở để phản hồi.", "/shifts?swap=1"],
  SHIFT_SWAP_TARGET_REJECTED: ["Đổi ca", "Đề nghị đổi ca của bạn đã bị từ chối."],
  SHIFT_SWAP_APPROVED: ["Đổi ca thành công", "Lịch làm của bạn đã được cập nhật.", "/shifts"],
  SHIFT_SWAP_ADMIN_CANCELLED: ["Đổi ca", "Quản lý đã hủy yêu cầu đổi ca."],
  SHIFT_SWAP_ADMIN_REVERTED: ["Đổi ca", "Quản lý đã hoàn tác đổi ca.", "/shifts"],
  SUPPLEMENTAL_SHIFT_REQUEST: ["Đăng ký ca bổ sung", "Có ca bổ sung mới. Mở Chợ ca để xem.", "/market"],
  SUPPLEMENTAL_SHIFT_ACCEPTED: ["Đã nhận ca bổ sung", "Ca mới đã được thêm vào lịch làm.", "/shifts"],
  SCHEDULE_NOTE: ["Ghi chú lịch làm", "Quản lý đã gửi thông báo về lịch làm của bạn."],
  ATTENDANCE_LATE_APPROVED: ["Chấm công", "Yêu cầu đi trễ của bạn đã được duyệt.", "/attendance"],
  ATTENDANCE_LATE_REJECTED: ["Chấm công", "Yêu cầu đi trễ của bạn đã bị từ chối.", "/attendance"],
  PAYROLL_ADJUSTMENT: ["Bảng lương", "Có điều chỉnh mới trong bảng lương của bạn.", "/payroll"],
  PAYROLL_FEEDBACK_RESPONSE: ["Bảng lương", "Quản lý đã phản hồi ý kiến của bạn.", "/payroll"],
};

export function notificationContent({ type, message, month, year }) {
  const [title, body, path = "/notifications"] = templates[type] || ["Qshift", "Bạn có thông báo mới."];
  if (type?.startsWith("AVAILABILITY_") && templates[type]) {
    const period = month && year ? " tháng " + month + "/" + year : "";
    const link = path === "/availabilityPage" && period
      ? path + "?month=" + month + "&year=" + year : "/notifications";
    return { title, body: body + period + ".", path: link };
  }
  // These messages are generated exclusively from schedule dates and fixed labels.
  if (["SCHEDULE_PUBLISHED", "SCHEDULE_CHANGED"].includes(type)) {
    const period = message.match(/tháng (\d{1,2})\/(\d{4})/) || message.match(/\d{4}-\d{2}-\d{2}/);
    const date = period?.length === 3 ? period[2] + "-" + period[1].padStart(2, "0") + "-01" : period?.[0];
    return { title: "Lịch làm việc", body: message, path: date ? "/shifts?date=" + date : "/shifts" };
  }
  if (type === "SHIFT_MARKET") {
    const label = message.split(" · ")[0];
    const known = ["Đã nhận ca", "Đã nhường ca", "Đã hủy nhường ca", "Quản lý từ chối chuyển ca", "Đã rút đề nghị nhận ca"];
    return { title: "Chợ ca", body: known.includes(label) ? label + "." : "Có cập nhật về đề nghị nhận ca.", path: "/market" };
  }
  return { title, body, path };
}

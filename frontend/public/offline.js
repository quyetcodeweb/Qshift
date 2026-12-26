function showSaved() {
  const list = document.querySelector("ul");
  list.replaceChildren();
  const notice = document.getElementById("notice");
  try {
    const user = JSON.parse(localStorage.getItem("user"));
    const schedule = JSON.parse(localStorage.getItem("qshift.agenda"));
    const payload = localStorage.getItem("token").split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const session = JSON.parse(atob(payload));
    if (!schedule?.owner || user?.role !== "EMPLOYEE" || schedule.owner !== user.user_id ||
        session.user_id !== user.user_id || !(session.exp * 1000 > Date.now())) throw new Error();
    notice.textContent = "Bản chỉ đọc cập nhật lúc " + new Date(schedule.saved).toLocaleString("vi-VN") +
      ". Lịch thực tế có thể đã thay đổi. Cần mạng để chấm công.";
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10);
    for (const row of schedule.shifts) {
      if (row.work_date < today && row.end_time > row.start_time) continue;
      const item = document.createElement("li");
      const time = document.createElement("b");
      time.textContent = row.start_time.slice(0,5) + " – " + row.end_time.slice(0,5) +
        (row.end_time <= row.start_time ? " (+1)" : "");
      item.append([row.work_date.split("-").reverse().join("/"), row.shift_name, row.role_name].filter(Boolean).join(" · "), time);
      list.append(item);
    }
    if (!list.childElementCount) notice.textContent += " Chưa có ca sắp tới.";
  } catch { notice.textContent = "Chưa có lịch hoặc phiên đã hết hạn. Kết nối mạng và đăng nhập lại để cập nhật."; }
}
window.addEventListener("pageshow", showSaved);
window.addEventListener("storage", showSaved);
window.addEventListener("online", () => window.location.replace("/"));
setInterval(showSaved, 60000);

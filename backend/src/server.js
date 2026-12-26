import { pushKey, runPush } from "./services/push.service.js";
import app from "./app.js";
import { runMigrations } from "./utils/migrate.js";
import { scanMissingAttendanceNotificationsIfStale } from "./controllers/attendance.controller.js";

await runMigrations();
const interval = Number(process.env.ATTENDANCE_SCAN_MINUTES || 0);
if (interval > 0) {
  setInterval(scanMissingAttendanceNotificationsIfStale, interval * 60000).unref();
}
if (pushKey()) {
  setInterval(() => runPush().catch(() => console.warn("[push] Chưa gửi được nhắc ca.")), 60000).unref();
}
const port = process.env.PORT || 5000;
app.listen(port, () => console.log("Server running on port " + port));

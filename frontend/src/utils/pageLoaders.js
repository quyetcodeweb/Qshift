// Share import functions between React.lazy and navigation intent. Only code
// is prefetched. Requests for user data still run when the page mounts.
export const pages = {
  "/market": () => import("../pages/ShiftMarket"),
  "/employeePage": () => import("../pages/EmployeePage"),
  "/shifts": () => import("../pages/ShiftsCalendar"),
  "/availabilityPage": () => import("../pages/AvailabilityPage"),
  "/notifications": () => import("../pages/NotificationPage"),
  "/createSchedule": () => import("../pages/CreateSchedule"),
  "/attendance": () => import("../pages/AttendancePage"),
  "/attendance/history": () => import("../pages/AttendanceHistoryPage"),
  "/profile": () => import("../pages/ProfilePage"),
  "/payroll": () => import("../pages/PayrollPage"),
  "/shiftSwaps": () => import("../pages/ShiftSwapManagementPage"),
  "/statistics": () => import("../pages/StatisticsPage"),
};

const started = new Set();
export function preparePage(event) {
  if (navigator.connection?.saveData) return;
  const link = event.target.closest?.("a[href]");
  if (!link || link.origin !== location.origin) return;
  const path = link.pathname;
  if (!pages[path] || path === location.pathname || started.has(path)) return;
  started.add(path);
  pages[path]().catch(() => started.delete(path));
}

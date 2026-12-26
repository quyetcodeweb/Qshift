import {
  BanknotesIcon,
  BellIcon,
  CalendarDaysIcon,
  ChartBarSquareIcon,
  ClipboardDocumentCheckIcon,
  ClockIcon,
  DocumentTextIcon,
  HomeIcon,
  UserCircleIcon,
  UserGroupIcon,
  UsersIcon,
} from "@heroicons/react/24/outline";

export const ADMIN_NAVIGATION = [
  {
    label: "Tổng quan",
    items: [{ to: "/", label: "Tổng quan", icon: HomeIcon, end: true }],
  },
  {
    label: "Quản lý",
    items: [
      { to: "/employeePage", label: "Nhân sự", icon: UsersIcon },
      { to: "/createSchedule", label: "Xếp lịch", icon: ClipboardDocumentCheckIcon },
      { to: "/market", label: "Chợ ca", icon: UserGroupIcon },
      { to: "/shifts", label: "Lịch làm việc", icon: CalendarDaysIcon },
      { to: "/availabilityPage", label: "Khả dụng", icon: DocumentTextIcon },
    ],
  },
  {
    label: "Vận hành",
    items: [
      { to: "/attendance", label: "Chấm công", icon: ClockIcon },
      { to: "/payroll?tab=salary", path: "/payroll", label: "Tính lương", icon: BanknotesIcon },
      { to: "/shiftSwaps", label: "Yêu cầu", icon: ClipboardDocumentCheckIcon },
      { to: "/statistics", label: "Phân tích", icon: ChartBarSquareIcon },
    ],
  },
];

export const EMPLOYEE_NAVIGATION = (hasAvailabilityAccess) => [
  {
    label: "Công việc",
    items: [
      { to: "/", label: "Hôm nay", icon: HomeIcon, end: true },
      { to: "/market", label: "Chợ ca", icon: UserGroupIcon },
      { to: "/shifts", label: "Lịch làm việc", icon: CalendarDaysIcon },
      ...(hasAvailabilityAccess
        ? [{ to: "/availabilityPage", label: "Khả dụng", icon: DocumentTextIcon }]
        : []),
      { to: "/attendance", label: "Chấm công", icon: ClockIcon },
      { to: "/attendance/history", label: "Lịch sử công", icon: ClipboardDocumentCheckIcon },
    ],
  },
  {
    label: "Tài khoản",
    items: [
      { to: "/payroll", label: "Lương", icon: BanknotesIcon },
      { to: "/profile", label: "Hồ sơ", icon: UserCircleIcon },
    ],
  },
];

export function getNavigation(role, hasAvailabilityAccess) {
  return role === "ADMIN"
    ? ADMIN_NAVIGATION
    : EMPLOYEE_NAVIGATION(hasAvailabilityAccess);
}

export function getMobilePrimaryNavigation(role, hasAvailabilityAccess) {
  if (role === "ADMIN") {
    return [
      { to: "/", label: "Tổng quan", icon: HomeIcon, end: true },
      { to: "/employeePage", label: "Nhân sự", icon: UserGroupIcon },
      { to: "/shifts", label: "Lịch", icon: CalendarDaysIcon },
      { to: "/attendance", label: "Chấm công", icon: ClockIcon },
    ];
  }

  return [
    { to: "/", label: "Hôm nay", icon: HomeIcon, end: true },
    { to: "/shifts", label: "Lịch", icon: CalendarDaysIcon },
    ...(hasAvailabilityAccess
      ? [{ to: "/availabilityPage", label: "Khả dụng", icon: DocumentTextIcon }]
      : []),
    { to: "/attendance", label: "Chấm công", icon: ClockIcon },
    { to: "/payroll", label: "Lương", icon: BanknotesIcon },
  ].slice(0, 4);
}

export const NOTIFICATIONS_ITEM = {
  to: "/notifications",
  label: "Thông báo",
  icon: BellIcon,
};

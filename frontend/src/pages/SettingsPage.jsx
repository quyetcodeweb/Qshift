import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BanknotesIcon,
  BellIcon,
  ClockIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import PageHeader from "../components/ui/PageHeader";
import SecuritySettings from "../components/settings/SecuritySettings";
import EmailNotificationSettings from "../components/settings/EmailNotificationSettings";
import AttendanceSettings from "../components/settings/AttendanceSettings";
import PayrollSettings from "../components/settings/PayrollSettings";
import { getRole, getUser } from "../utils/auth";

const TABS = [
  { id: "security", label: "Tài khoản & bảo mật", icon: ShieldCheckIcon, group: "Cá nhân", component: SecuritySettings },
  { id: "notifications", label: "Email thông báo", icon: BellIcon, group: "Cá nhân", component: EmailNotificationSettings, roles: ["EMPLOYEE"] },
  { id: "attendance", label: "Chấm công", icon: ClockIcon, group: "Hệ thống", component: AttendanceSettings, roles: ["ADMIN"] },
  { id: "payroll", label: "Tính lương", icon: BanknotesIcon, group: "Hệ thống", component: PayrollSettings, roles: ["ADMIN"] },
];

export default function SettingsPage() {
  const role = getRole();
  const user = useMemo(() => getUser() || {}, []);
  const [searchParams, setSearchParams] = useSearchParams();

  const tabs = TABS.filter((tab) => !tab.roles || tab.roles.includes(role));
  const groups = [...new Set(tabs.map((tab) => tab.group))];
  const activeTab = tabs.find((tab) => tab.id === searchParams.get("tab")) || tabs[0];
  const ActiveComponent = activeTab.component;

  const selectTab = (id) => setSearchParams({ tab: id }, { replace: true });

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <PageHeader
        eyebrow="Cài đặt"
        title="Cài đặt"
        description={
          role === "ADMIN"
            ? "Quản lý bảo mật tài khoản và các thiết lập vận hành chung cho toàn bộ cửa hàng."
            : "Quản lý bảo mật tài khoản và cách bạn nhận thông báo từ QShift."
        }
      />

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <nav aria-label="Mục cài đặt" className="lg:sticky lg:top-0 lg:w-64 lg:shrink-0">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:gap-5 lg:overflow-visible lg:px-0 lg:pb-0">
            {groups.map((group) => (
              <div key={group} className="flex shrink-0 gap-2 lg:flex-col lg:gap-1">
                <p className="hidden px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400 lg:block">
                  {group}
                </p>
                {tabs
                  .filter((tab) => tab.group === group)
                  .map((tab) => {
                    const Icon = tab.icon;
                    const active = tab.id === activeTab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => selectTab(tab.id)}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-11 shrink-0 items-center gap-3 whitespace-nowrap rounded-lg border px-3 text-left text-sm font-semibold transition-colors lg:border-transparent ${
                          active
                            ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-950 lg:bg-transparent"
                        }`}
                      >
                        <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                        {tab.label}
                      </button>
                    );
                  })}
              </div>
            ))}
          </div>
        </nav>

        <div className="min-w-0 flex-1">
          <ActiveComponent key={activeTab.id} user={user} />
        </div>
      </div>
    </div>
  );
}

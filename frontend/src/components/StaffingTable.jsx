import { ArrowUturnLeftIcon } from "@heroicons/react/24/outline";
import { weekdayKey } from "../../../shared/shiftPlan.mjs";
import { rulesFor, shortDate } from "../utils/roleAllocation";
import {
  DAYS_OF_WEEK, inheritedLabel, isWeekday, resolvedValue, scopeValue, weekdayName,
} from "../utils/shiftPlan";

export default function StaffingTable({
  detailed, demand, shifts, staffing, plan, onCount, onRoles,
}) {
  const scopes = detailed ? Object.keys(demand) : ["", ...DAYS_OF_WEEK.map((_, i) => String(i + 1))];
  return (
    <div className="max-h-[42vh] overflow-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[38rem] text-left text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-semibold text-slate-600">
          <tr>
            <th className="px-3 py-3">{detailed ? "Ngày" : "Phạm vi"}</th>
            {shifts.map((shift) => (
              <th key={shift.shift_id} className="min-w-36 px-3 py-3 text-center">
                {shift.shift_name}
                <div className="mt-1 font-normal text-slate-500">
                  {shift.start_time?.slice(0, 5)} – {shift.end_time?.slice(0, 5)}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {scopes.map((scope) => {
            const key = detailed ? weekdayKey(scope) : scope;
            const label = !scope ? "Mức chung" : isWeekday(scope) ? weekdayName(key) : shortDate(scope);
            return (
              <tr key={scope || "base"} className={!scope ? "bg-blue-50" : Number(key) > 5 ? "bg-amber-50/40" : ""}>
                <th scope="row" className="whitespace-nowrap px-3 py-2 font-semibold text-slate-800">
                  {label}
                  {detailed && <div className="text-xs font-normal text-slate-500">{weekdayName(key)}</div>}
                  {!scope && <div className="text-xs font-normal text-blue-700">Mọi ngày</div>}
                </th>
                {shifts.map(({ shift_id: id, shift_name: name }) => {
                  const ownCount = scope && scopeValue(staffing, id, scope) !== undefined;
                  const ownRoles = scope && scopeValue(plan, id, scope) !== undefined;
                  const count = resolvedValue(staffing, id, scope) ?? 0;
                  const roleText = Object.values(rulesFor(plan, id, scope))
                    .map((role) => `${role.required_count} ${role.role_name}`).join(" · ");
                  const reset = `Dùng lại số người theo ${inheritedLabel(staffing, id, scope)}`;
                  return (
                    <td key={id} className="px-2 py-2 text-center">
                      <div className="relative inline-flex items-center">
                        <input type="number" min="0" step="1" inputMode="numeric"
                          aria-label={`Số người ${name} · ${label}`} value={count}
                          onFocus={(event) => event.target.select()}
                          onChange={(event) => onCount(scope, id, event.target.value)}
                          className={`h-9 w-16 rounded-lg border bg-white text-center font-semibold tabular-nums outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 ${
                            ownCount ? "border-blue-400 text-blue-800" : "border-slate-300 text-slate-800"
                          }`} />
                        {ownCount && (
                          <button type="button" aria-label={`${reset} · ${name} · ${label}`} title={reset}
                            onClick={() => onCount(scope, id, null)}
                            className="absolute left-full ml-1 rounded-md p-1.5 text-blue-700 hover:bg-blue-100">
                            <ArrowUturnLeftIcon className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      <button type="button" aria-label={`Phân bổ ${name} · ${label}`}
                        onClick={() => onRoles({ shiftId: id, date: scope })}
                        className="mx-auto mt-1 block max-w-48 text-xs text-blue-700 hover:underline">
                        {ownRoles && <strong>Riêng · </strong>}
                        {roleText || (ownRoles ? "Không giới hạn" : "Chọn vai trò")}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

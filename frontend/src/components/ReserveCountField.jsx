export default function ReserveCountField({ value, onChange, disabled, monthly = false }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <span>
        <span className="block text-sm font-bold text-slate-900">Nhân viên dự phòng mỗi ca</span>
        <span className="mt-1 block text-xs font-medium leading-5 text-slate-600">
          {monthly
            ? "Áp dụng cho các ca có nhu cầu trong tháng này. Xếp sau ca chính và không tính vào thống kê ca làm."
            : "Mức mặc định khi xếp tự động. Có thể chỉnh riêng từng tháng."}
          {" "}Nhập 0 để tắt.
        </span>
      </span>
      <input type="number" min="0" step="1" inputMode="numeric" value={value}
        disabled={disabled} onFocus={event => event.target.select()}
        onChange={event => onChange(Math.min(2147483647, Math.max(0, Math.trunc(Number(event.target.value)))))}
        className="h-11 w-20 shrink-0 rounded-lg border border-slate-300 bg-white text-center text-base font-bold text-indigo-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200" />
    </label>
  );
}

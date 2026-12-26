export const settingRows = [
  {
    key: "balance_scheduling",
    title: "Xếp lịch cân bằng",
    note: "Ưu tiên người có ít ca trong tháng, tính cả ca đã công bố và ca nháp đã gán.",
  },
  {
    key: "prefer_consecutive_shifts",
    title: "Ưu tiên liền ca",
    note: "Ưu tiên ca cách nhau tối đa 15 phút, kể cả qua đêm. Khi bật cân bằng, có thể ưu tiên ghép một cặp nếu chênh lệch không quá một ca hoặc một ngày làm.",
  },
  {
    key: "balance_by_workday",
    title: "Cân bằng theo ngày làm",
    note: "Người có ít ngày làm trong tháng được ưu tiên. Nhiều ca cùng ngày chỉ tính một ngày, theo ngày bắt đầu ca.",
  },
  {
    key: "productivity_attention",
    title: "Chú ý năng suất",
    note: "Hạn chế 3 ca liên tục khi có người phù hợp thay thế. Nếu chỉ còn một người đủ điều kiện, hệ thống vẫn có thể xếp để tránh thiếu ca.",
  },
];

export function modeSummary(settings) {
  const selected = settingRows.filter(item => settings?.[item.key]);
  return selected.length ? selected.map(item => item.title).join(" · ") : "Không bật tùy chọn ưu tiên";
}

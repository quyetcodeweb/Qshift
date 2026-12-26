import database from "../config/db.js";
import { isTemplatePlan } from "../services/roleAllocation.js";

export async function listRoleTemplates(req, res) {
  try {
    const { rows } = await database.query(
      `SELECT template_id, name, plan FROM role_allocation_templates
       WHERE user_id = $1 ORDER BY template_id DESC`, [req.user.user_id],
    );
    res.json(rows);
  } catch {
    res.status(500).json({ message: "Không tải được mẫu phân bổ." });
  }
}

export async function createRoleTemplate(req, res) {
  const { name, plan } = req.body || {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100 || !isTemplatePlan(plan)) {
    return res.status(400).json({ message: "Kiểm tra tên mẫu, số người và phân bổ vai trò." });
  }
  try {
    const { rows } = await database.query(
      `INSERT INTO role_allocation_templates (user_id, name, plan)
       VALUES ($1, $2, $3) ON CONFLICT (user_id, name) DO NOTHING
       RETURNING template_id, name, plan`,
      [req.user.user_id, name.trim(), {
        base: plan.base, weekdays: plan.weekdays, days: plan.days, staffing: plan.staffing,
      }],
    );
    if (!rows.length) {
      return res.status(409).json({ message: "Tên này đã dùng cho mẫu xếp lịch hoặc mẫu phân bổ. Hãy chọn tên khác." });
    }
    res.status(201).json(rows[0]);
  } catch {
    res.status(500).json({ message: "Không lưu được mẫu phân bổ." });
  }
}

export async function deleteRoleTemplate(req, res) {
  try {
    const { rowCount } = await database.query(
      "DELETE FROM role_allocation_templates WHERE user_id = $1 AND template_id = $2",
      [req.user.user_id, req.params.id],
    );
    if (!rowCount) return res.status(404).json({ message: "Không tìm thấy mẫu phân bổ." });
    res.json({ success: true });
  } catch {
    res.status(500).json({ message: "Không xóa được mẫu phân bổ." });
  }
}

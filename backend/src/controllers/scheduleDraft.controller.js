import database from "../config/db.js";

export async function saveDraftWithName(req, res) {
  try {
    const { name, month, year, shifts } = req.body;
    const userId = req.user?.user_id;

    if (!name || !shifts) {
      return res.status(400).json({ message: "name and shifts are required" });
    }

    const connection = await database.connect();

    try {
      await connection.query("BEGIN");

      // Create draft record
      const draftResult = await connection.query(
        `INSERT INTO draft_schedules (name, month, year, created_by)
         VALUES ($1, $2, $3, $4) RETURNING draft_id`,
        [name, month, year, userId]
      );

      const draftId = draftResult.rows[0].draft_id;

      // Insert draft items
      for (const shift of shifts) {
        const {
          employee_id,
          shift_id,
          work_date,
          role_id = null,
        } = shift;

        await connection.query(
          `INSERT INTO draft_schedule_items (draft_id, employee_id, shift_id, work_date, role_id, is_reserve)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [draftId, employee_id, shift_id, work_date, shift.is_reserve ? null : role_id, shift.is_reserve === true]
        );
      }

      await connection.query("COMMIT");

      res.json({
        draft_id: draftId,
        name,
        message: "Bản nháp đã được lưu",
        count: shifts.filter(row => !row.is_reserve).length,
      });
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("[saveDraftWithName] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getDraftsList(req, res) {
  try {

    const { rows: drafts } = await database.query(
      `SELECT
        ds.draft_id,
        ds.name,
        ds.month,
        ds.year,
        COUNT(dsi.id) FILTER (WHERE NOT dsi.is_reserve) AS shift_count,
        COUNT(dsi.id) FILTER (WHERE dsi.is_reserve) AS reserve_count,
        ds.created_at,
        u.username as created_by
      FROM draft_schedules ds
      LEFT JOIN draft_schedule_items dsi ON ds.draft_id = dsi.draft_id
      LEFT JOIN users u ON ds.created_by = u.user_id
      GROUP BY ds.draft_id, u.username
      ORDER BY ds.created_at DESC`
    );

    res.json(drafts);
  } catch (error) {
    console.error("[getDraftsList] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function getDraftDetail(req, res) {
  try {

    const { draft_id } = req.params;

    const { rows: draft } = await database.query(
      `SELECT * FROM draft_schedules WHERE draft_id = $1`,
      [draft_id]
    );

    if (!draft.length) {
      return res.status(404).json({ message: "Draft not found" });
    }

    const { rows: items } = await database.query(
      `SELECT
        dsi.id,
        dsi.draft_id,
        dsi.employee_id,
        e.name as employee_name,
        dsi.shift_id,
        sh.shift_name,
        TO_CHAR(sh.start_time, 'HH24:MI:SS') as start_time,
        TO_CHAR(sh.end_time, 'HH24:MI:SS') as end_time,
        dsi.work_date,
        dsi.role_id,
        dsi.is_reserve,
        r.role_name
      FROM draft_schedule_items dsi
      LEFT JOIN employees e ON dsi.employee_id = e.employee_id
      LEFT JOIN shifts sh ON dsi.shift_id = sh.shift_id
      LEFT JOIN roles r ON dsi.role_id = r.role_id
      WHERE dsi.draft_id = $1
      ORDER BY dsi.work_date, dsi.shift_id, dsi.is_reserve`,
      [draft_id]
    );

    res.json({
      draft: draft[0],
      items,
    });
  } catch (error) {
    console.error("[getDraftDetail] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function updateDraftByName(req, res) {
  try {

    const { draft_id } = req.params;
    const { name, month, year, shifts } = req.body;

    if (!name || !month || !year || !Array.isArray(shifts)) {
      return res.status(400).json({ message: "name, month, year, shifts are required" });
    }

    const connection = await database.connect();

    try {
      await connection.query("BEGIN");

      const { rows: existing } = await connection.query(
        "SELECT draft_id FROM draft_schedules WHERE draft_id = $1",
        [draft_id]
      );

      if (!existing.length) {
        await connection.query("ROLLBACK");
        return res.status(404).json({ message: "Draft not found" });
      }

      await connection.query(
        `UPDATE draft_schedules
         SET name = $1, month = $2, year = $3
         WHERE draft_id = $4`,
        [name, month, year, draft_id]
      );

      await connection.query(
        "DELETE FROM draft_schedule_items WHERE draft_id = $1",
        [draft_id]
      );

      for (const shift of shifts) {
        const {
          employee_id,
          shift_id,
          work_date,
          role_id = null,
        } = shift;

        if (!employee_id || !shift_id || !work_date) {
          continue;
        }

        await connection.query(
          `INSERT INTO draft_schedule_items (draft_id, employee_id, shift_id, work_date, role_id, is_reserve)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [draft_id, employee_id, shift_id, String(work_date).slice(0, 10), shift.is_reserve ? null : role_id || null, shift.is_reserve === true]
        );
      }

      await connection.query("COMMIT");
      res.json({ message: "Bản nháp đã được cập nhật", count: shifts.filter(row => !row.is_reserve).length });
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("[updateDraftByName] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

export async function deleteDraftByName(req, res) {
  try {

    const { draft_id } = req.params;

    await database.query(
      `DELETE FROM draft_schedules WHERE draft_id = $1`,
      [draft_id]
    );

    res.json({ message: "Đã xóa bản nháp" });
  } catch (error) {
    console.error("[deleteDraftByName] Error:", error);
    res.status(500).json({ message: error.message });
  }
}

import db from "../config/db.js";

export const getUsers = async () => {
  const { rows } = await db.query(`
    SELECT
      u.user_id,
      u.username,
      u.role,
      u.status,
      u.created_at,
      e.employee_id,
      e.name AS employee_name
    FROM users u
    LEFT JOIN employees e ON e.user_id = u.user_id
    ORDER BY u.user_id ASC
  `);
  return rows;
};

export const getUserById = async (id) => {
  const { rows } = await db.query("SELECT * FROM users WHERE user_id=$1", [id]);
  return rows[0] || null;
};

export const getEmployeeByUserId = async (userId) => {
  const { rows } = await db.query(
    "SELECT employee_id, email, name FROM employees WHERE user_id=$1 LIMIT 1",
    [userId],
  );
  return rows[0] || null;
};

export const countAdmins = async () => {
  const { rows } = await db.query(
    "SELECT COUNT(*) as total FROM users WHERE role='ADMIN'"
  );
  return Number(rows[0]?.total || 0);
};

export const updateUser = async (id, data) => {
  const { username, password, role, status } = data;

  await db.query(
    `UPDATE users 
     SET username=$1, password=$2, role=$3, status=$4
     WHERE user_id=$5`,
    [username, password, role, status, id]
  );
};

export const updatePassword = async (id, password) => {
  await db.query("UPDATE users SET password=$1 WHERE user_id=$2", [password, id]);
};

export const deleteUser = async (id) => {
  await db.query("DELETE FROM users WHERE user_id = $1", [id]);
};

export const toggleUserStatus = async (id, status) => {
  await db.query(
    "UPDATE users SET status=$1 WHERE user_id=$2",
    [status, id]
  );
};

import db from "../config/db.js";

function toSqlDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    return value.slice(0, 10) || null;
  }
  return null;
}

export const createEmployee = async (data) => {
  const {
    user_id,
    name,
    email,
    phone,
    avatar_url,
    address,
    birth_date,
    gender,
    emergency_contact,
    emergency_phone,
    hourly_rate,
    hire_date,
    status,
  } = data;

  await db.query(
    `INSERT INTO employees 
    (user_id, name, email, phone, avatar_url, address, birth_date, gender, emergency_contact, emergency_phone, hourly_rate, hire_date, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      user_id,
      name,
      email,
      phone,
      avatar_url || null,
      address || null,
      birth_date || null,
      gender || null,
      emergency_contact || null,
      emergency_phone || null,
      hourly_rate,
      toSqlDate(hire_date),
      status,
    ]
  );
};

export const getEmployees = async ({ compact = false } = {}) => {
  const { rows } = await db.query(`
    SELECT
      e.employee_id,
      e.user_id,
      e.name,
      e.email,
      e.phone,
      ${compact ? "" : "e.avatar_url,"}
      CAST(e.hourly_rate AS TEXT) AS hourly_rate,
      TO_CHAR(e.birth_date, 'YYYY-MM-DD') AS birth_date,
      TO_CHAR(e.hire_date, 'YYYY-MM-DD') AS hire_date,
      e.status,
      e.avatar_url IS NOT NULL AND e.avatar_url <> '' AS has_avatar,
      u.username
    FROM employees e
    JOIN users u ON e.user_id = u.user_id
    ORDER BY e.name ASC
  `);
  return rows;
};

export const getEmployeeByUserId = async (userId) => {
  const { rows } = await db.query(
    `
      SELECT e.*, u.username
      FROM employees e
      JOIN users u ON e.user_id = u.user_id
      WHERE e.user_id = $1
    `,
    [userId]
  );
  return rows[0] || null;
};

export const getEmployeeById = async (employeeId) => {
  const { rows } = await db.query(
    `
      SELECT
        e.employee_id,
        e.user_id,
        e.name,
        e.email,
        e.phone,
        e.avatar_url,
        e.address,
        e.birth_date,
        e.gender,
        e.emergency_contact,
        e.emergency_phone,
        e.hourly_rate,
        e.hire_date,
        e.status,
        e.avatar_url IS NOT NULL AND e.avatar_url <> '' AS has_avatar,
        u.username
      FROM employees e
      JOIN users u ON e.user_id = u.user_id
      WHERE e.employee_id = $1
    `,
    [employeeId]
  );
  return rows[0] || null;
};

export const updateEmployee = async (employeeId, data) => {
  const {
    name,
    email,
    phone,
    avatar_url,
    address,
    birth_date,
    gender,
    emergency_contact,
    emergency_phone,
    hourly_rate,
    hire_date,
    status,
  } = data;

  await db.query(
    `UPDATE employees
     SET name = $1, email = $2, phone = $3, avatar_url = $4, address = $5, birth_date = $6, gender = $7, emergency_contact = $8, emergency_phone = $9, hourly_rate = $10, hire_date = $11, status = $12
     WHERE employee_id = $13`,
    [
      name,
      email,
      phone,
      avatar_url || null,
      address || null,
      toSqlDate(birth_date),
      gender || null,
      emergency_contact || null,
      emergency_phone || null,
      hourly_rate,
      toSqlDate(hire_date),
      status,
      employeeId,
    ]
  );

  return getEmployeeById(employeeId);
};

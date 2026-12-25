import db from "../config/db.js";

export const findAll = async () => {
  const { rows } = await db.query("SELECT * FROM employees");
  return rows;
};

export const create = async (data) => {
  const result = await db.query(
    "INSERT INTO employees (user_id, name, email, phone, hourly_rate) VALUES ($1, $2, $3, $4, $5) RETURNING employee_id",
    [data.user_id, data.name, data.email, data.phone, data.hourly_rate]
  );
  return result;
};
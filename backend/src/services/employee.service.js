import bcrypt from "bcrypt";
import db from "../config/db.js";
import * as employeeModel from "../models/employee.model.js";
import * as userService from "./user.service.js";
import { verifyOtp } from "./emailNotification.service.js";
export const createEmployee = async (data) => {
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

  // validate
  if (!phone) throw new Error("Phone is required");

  // tạo username + password
  const username = phone;
  const rawPassword = `A${phone.slice(-5)}`;
  const hashedPassword = await bcrypt.hash(rawPassword, 10);

  const conn = await db.connect();

  try {
    await conn.query("BEGIN");

    // 1. tạo user
    const userResult = await conn.query(
      `INSERT INTO users (username, password, role)
       VALUES ($1, $2, 'EMPLOYEE') RETURNING user_id`,
      [username, hashedPassword]
    );

    const user_id = userResult.rows[0].user_id;

    // 2. tạo employee
    const employeeResult = await conn.query(
      `INSERT INTO employees 
      (user_id, name, email, phone, avatar_url, address, birth_date, gender, emergency_contact, emergency_phone, hourly_rate, hire_date, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING employee_id`,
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
        hourly_rate || 0,
        hire_date || null,
        status,
      ]
    );

    await conn.query("COMMIT");

    return {
      employee_id: employeeResult.rows[0].employee_id,
      user_id,
      username,
      rawPassword,
    };
  } catch (err) {
    await conn.query("ROLLBACK");
    throw err;
  } finally {
    conn.release();
  }
  
};
export const getEmployees = async (options) => {
  return await employeeModel.getEmployees(options);
};

export const getMyProfile = async (userId) => {
  return await employeeModel.getEmployeeByUserId(userId);
};

export const updateEmployee = async (employeeId, data) => {
  const existing = await employeeModel.getEmployeeById(employeeId);
  return await employeeModel.updateEmployee(employeeId, {
    ...existing,
    ...data,
  });
};

export const verifyEmployeeEmailChangeOtp = async (userId, otpCode) => {
  if (!otpCode) {
    const error = new Error("Vui lòng nhập mã OTP đã gửi tới email cũ");
    error.statusCode = 400;
    throw error;
  }
  return verifyOtp({
    userId,
    purpose: "email_change",
    code: otpCode,
  });
};

export const getEmployeeById = async (employeeId) => {
  return await employeeModel.getEmployeeById(employeeId);
};

export const deleteEmployee = async (employeeId) => {
  const employee = await employeeModel.getEmployeeById(employeeId);

  if (!employee) {
    throw new Error("Employee not found");
  }

  return await userService.deleteUser(employee.user_id);
};

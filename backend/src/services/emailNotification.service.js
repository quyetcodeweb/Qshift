import crypto from "crypto";
import nodemailer from "nodemailer";
import database from "../config/db.js";

export const EMAIL_TYPES = [
  "schedule",
  "attendance",
  "attendance_reminder",
  "bell",
  "shift_swap",
  "admin_reminder",
  "payroll",
  "availability",
  "security",
];

const DEFAULT_PREFS = {
  schedule: true,
  attendance: true,
  attendance_reminder: true,
  bell: true,
  shift_swap: true,
  admin_reminder: true,
  payroll: true,
  availability: true,
  security: true,
};

let transporter;

function smtpReady() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
  if (!smtpReady()) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === undefined
        ? port === 465
        : String(process.env.SMTP_SECURE) === "true",
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return transporter;
}

export function normalizePrefs(value = {}) {
  return EMAIL_TYPES.reduce((prefs, key) => {
    prefs[key] = value[key] === undefined ? DEFAULT_PREFS[key] : Boolean(value[key]);
    return prefs;
  }, {});
}

export async function getEmailPreferences(employeeId) {
  const { rows } = await database.query(
    "SELECT * FROM employee_email_preferences WHERE employee_id = $1",
    [employeeId],
  );
  return normalizePrefs(rows[0] || {});
}

export async function saveEmailPreferences(employeeId, prefs) {
  const normalized = normalizePrefs(prefs);
  await database.query(
    `INSERT INTO employee_email_preferences
      (employee_id, schedule, attendance, attendance_reminder, bell, shift_swap, admin_reminder, payroll, availability, security)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (employee_id) DO UPDATE SET
      schedule = EXCLUDED.schedule,
      attendance = EXCLUDED.attendance,
      attendance_reminder = EXCLUDED.attendance_reminder,
      bell = EXCLUDED.bell,
      shift_swap = EXCLUDED.shift_swap,
      admin_reminder = EXCLUDED.admin_reminder,
      payroll = EXCLUDED.payroll,
      availability = EXCLUDED.availability,
      security = EXCLUDED.security`,
    [
      employeeId,
      normalized.schedule,
      normalized.attendance,
      normalized.attendance_reminder,
      normalized.bell,
      normalized.shift_swap,
      normalized.admin_reminder,
      normalized.payroll,
      normalized.availability,
      normalized.security,
    ],
  );
  return normalized;
}

// Employee usernames are usually phone numbers. Accept only a single mailbox.
export function recipientEmail(value) {
  const email = typeof value === "string" ? value.trim() : "";
  if (!email || email.length > 254 || email.includes("..")) return null;
  return /^[^\s@,;:<>()"\\[\]]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(email) ? email : null;
}

export async function sendEmail({ to, subject, text, html }) {
  const recipient = recipientEmail(to);
  if (!recipient) return { sent: false, reason: "missing_email" };
  const mailer = getTransporter();
  if (!mailer) {
    console.warn("[email] SMTP is not configured; skipped:", subject);
    return { sent: false, reason: "smtp_not_configured" };
  }

  await mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: recipient,
    subject,
    text,
    html: html || `<p>${String(text || "").replace(/\n/g, "<br/>")}</p>`,
  });
  return { sent: true };
}

export async function sendEmployeeEmail(employeeId, type, { subject, text, html }, connection = database) {
  if (!EMAIL_TYPES.includes(type)) return { sent: false, reason: "unknown_type" };
  const { rows } = await connection.query(
    `SELECT COALESCE(NULLIF(btrim(e.email), ''), NULLIF(u.username, '')) AS email,
            p.${type} AS enabled
     FROM employees e
     LEFT JOIN users u ON u.user_id = e.user_id
     LEFT JOIN employee_email_preferences p ON p.employee_id = e.employee_id
     WHERE e.employee_id = $1
     LIMIT 1`,
    [employeeId],
  );
  const row = rows[0];
  if (!recipientEmail(row?.email)) return { sent: false, reason: "missing_email" };
  const enabled = row.enabled === null || row.enabled === undefined ? DEFAULT_PREFS[type] : Boolean(row.enabled);
  if (!enabled) return { sent: false, reason: "disabled" };
  return sendEmail({ to: row.email, subject, text, html });
}

export async function sendUserEmail(userId, type, payload, connection = database) {
  const { rows } = await connection.query(
    "SELECT employee_id FROM employees WHERE user_id = $1 LIMIT 1",
    [userId],
  );
  const employee = rows[0];
  if (!employee?.employee_id) return { sent: false, reason: "missing_employee" };
  return sendEmployeeEmail(employee.employee_id, type, payload, connection);
}

function hashOtp(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

export async function createAndSendOtp({ userId, employeeId, purpose, targetEmail }) {
  if (!targetEmail) {
    const error = new Error("Tài khoản chưa có email để nhận mã OTP");
    error.statusCode = 400;
    throw error;
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const expires = new Date(Date.now() + 10 * 60 * 1000);
  await database.query(
    `INSERT INTO email_otps (user_id, employee_id, purpose, target_email, otp_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, employeeId || null, purpose, targetEmail, hashOtp(code), expires],
  );

  const payload = {
    subject: "Mã xác minh Qshift",
    text: `Mã xác minh của bạn là ${code}. Mã có hiệu lực trong 10 phút.`,
  };
  const sent = employeeId
    ? await sendEmployeeEmail(employeeId, "security", payload)
    : await sendEmail({ to: targetEmail, ...payload });
  if (!sent.sent) {
    const reasonMessage = sent.reason === "disabled"
      ? "Bạn đã tắt email bảo mật trong cài đặt thông báo"
      : "Không thể gửi email xác minh. Kiểm tra email hồ sơ hoặc cấu hình SMTP";
    const error = new Error(reasonMessage);
    error.statusCode = 500;
    throw error;
  }

  return { message: "Đã gửi mã OTP tới email" };
}

export async function verifyOtp({ userId, purpose, code }) {
  const { rows } = await database.query(
    `SELECT otp_id, otp_hash
     FROM email_otps
     WHERE user_id = $1
       AND purpose = $2
       AND consumed_at IS NULL
       AND expires_at > NOW()
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId, purpose],
  );
  const otp = rows[0];
  if (!otp || otp.otp_hash !== hashOtp(code)) {
    const error = new Error("Mã OTP không đúng hoặc đã hết hạn");
    error.statusCode = 400;
    throw error;
  }
  await database.query("UPDATE email_otps SET consumed_at = NOW() WHERE otp_id = $1", [otp.otp_id]);
  return true;
}

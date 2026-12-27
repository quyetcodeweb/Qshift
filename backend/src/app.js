import marketRoutes from "./routes/market.routes.js";
import personalRoutes from "./routes/personal.routes.js";
import express from "express";
import cors from "cors";
import shiftRoutes from "./routes/shift.routes.js";
import userRoutes from "./routes/user.routes.js";
import employeeRoutes from "./routes/employee.routes.js";
import authRoutes from "./routes/auth.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import availabilityPage from "./routes/availability.routes.js";
import scheduleRoutes from "./routes/schedule.routes.js";
import rolesRoutes from "./routes/roles.routes.js";
import attendanceRoutes from "./routes/attendance.routes.js";
import payrollRoutes from "./routes/payroll.routes.js";
import shiftSwapRoutes from "./routes/shiftSwap.routes.js";
import pool from "./config/db.js";
import { verifyAdmin, verifyToken } from "./middlewares/auth.middleware.js";

const app = express();

const configuredOrigins = (process.env.FRONTEND_URLS || process.env.FRONTEND_URL || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins = [
  "https://qshift.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  ...configuredOrigins,
];

app.use(
  cors((req, callback) => {
    const origin = req.get("origin");
    // Preview deployments and custom domains serve the UI and API together.
    if (!origin || origin === `https://${req.get("host")}`) {
      return callback(null, { origin: false });
    }
    if (!allowedOrigins.includes(origin)) return callback(new Error("Not allowed by CORS"));
    callback(null, { origin, credentials: true });
  }),
);
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "Qshift backend is running" });
});

app.get("/api/db-check", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT 1 AS result");
    res.json({
      success: true,
      data: rows,
    });
  } catch (err) {
    console.error("DB CHECK ERROR:", err);

    res.status(500).json({ success: false, message: "Database unavailable" });
  }
});

app.use("/api/market", marketRoutes);
app.use("/api/personal", personalRoutes);
app.use("/api/shifts", shiftRoutes);
app.use("/api/users", userRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/availability", availabilityPage);
app.use("/api/schedules", scheduleRoutes);
app.use("/api/roles", rolesRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/payroll", payrollRoutes);
app.use("/api/shift-swaps", shiftSwapRoutes);
// Failure to initialize an optional assistant must not block login or other APIs.
app.use("/api/ai", async (req, res, next) => {
  const { default: aiRoutes } = await import("./routes/ai.routes.js");
  return aiRoutes(req, res, next);
});

export default app;

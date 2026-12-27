import express from "express";
import { readPolicy, updatePolicy } from "../services/pushPolicy.js";
import {
  sendAvailabilityRequest,
  getNotifications,
  markRead,
  markAllRead,
  deleteNotifications,
} from "../controllers/notification.controller.js";
import { verifyAdmin, verifyToken } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.get("/push-policy", verifyToken, verifyAdmin, async (_req, res) => {
  res.set("Cache-Control", "no-store").json(await readPolicy());
});
router.patch("/push-policy", verifyToken, verifyAdmin, async (req, res) => {
  const policy = await updatePolicy(req.body);
  if (!policy) return res.status(400).json({ message: "Thiết lập thông báo không hợp lệ." });
  res.json(policy);
});

router.post("/send", verifyToken, verifyAdmin, sendAvailabilityRequest);
router.get("/", verifyToken, getNotifications);
router.patch("/read-all", verifyToken, markAllRead);
router.delete("/", verifyToken, deleteNotifications);
router.patch("/:id", verifyToken, markRead);

export default router;

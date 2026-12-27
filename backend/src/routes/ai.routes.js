import express from "express";
import libraryRoutes from "./qqLibrary.routes.js";
import {
  employeeChatController,
  managerChatController,
  previewAssistantController,
  scheduleInputController,
} from "../controllers/ai.controller.js";
import { verifyAdmin, verifyEmployee, verifyToken } from "../middlewares/auth.middleware.js";

const router = express.Router();
router.use("/library", libraryRoutes);

router.post("/manager-chat", verifyToken, verifyAdmin, managerChatController);
router.post("/schedule-input", verifyToken, verifyAdmin, scheduleInputController);
router.post("/preview-assist", verifyToken, verifyAdmin, previewAssistantController);
router.post("/employee-chat", verifyToken, verifyEmployee, employeeChatController);

export default router;

import express from "express";
import {
  employeeChatController,
  managerChatController,
} from "../controllers/ai.controller.js";
import { verifyAdmin, verifyEmployee, verifyToken } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.post("/manager-chat", verifyToken, verifyAdmin, managerChatController);
router.post("/employee-chat", verifyToken, verifyEmployee, employeeChatController);

export default router;

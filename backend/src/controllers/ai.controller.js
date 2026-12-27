import {
  answerEmployeeChat,
  answerManagerChat,
  answerPreviewRequest,
  interpretScheduleInput,
} from "../services/ai.service.js";

export async function previewAssistantController(req, res) {
  try {
    res.json(await answerPreviewRequest(req.body));
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ message: error.message });
    console.error("[ai.preview]", error);
    res.status(500).json({ message: "QQ chưa kiểm tra được lịch. Bạn thử lại nhé." });
  }
}

export async function scheduleInputController(req, res) {
  const message = String(req.body?.message || "").trim();
  if (!message || message.length > 1500) {
    return res.status(400).json({ message: "Nhập nhu cầu trong khoảng 1–1500 ký tự." });
  }
  try {
    res.json(await interpretScheduleInput(message));
  } catch {
    res.status(500).json({ message: "QQ không đọc được nhu cầu. Bạn có thể nhập trực tiếp từng ca." });
  }
}

export async function managerChatController(req, res) {
  try {
    const message = String(req.body?.message || "").trim();
    if (!message || message.length > 4000) {
      return res.status(400).json({ message: "Tin nhắn cần có từ 1 đến 4.000 ký tự." });
    }

    const result = await answerManagerChat({
      message,
      scheduleContext: req.body?.schedule_context,
      history: Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [],
      month: req.body?.month || "all",
      year: req.body?.year || "all",
      user: req.user,
    });
    res.json(result);
  } catch (error) {
    console.error("[ai.managerChat]", error);
    res.status(500).json({ message: error.message });
  }
}

export async function employeeChatController(req, res) {
  try {
    const message = String(req.body?.message || "").trim();
    if (!message || message.length > 4000) {
      return res.status(400).json({ message: "Tin nhắn cần có từ 1 đến 4.000 ký tự." });
    }

    const result = await answerEmployeeChat({
      message, user: req.user,
      history: Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [],
      scheduleContext: req.body?.schedule_context,
    });
    res.json(result);
  } catch (error) {
    console.error("[ai.employeeChat]", error);
    res.status(error.statusCode || 500).json({ message: error.message });
  }
}

import database from "../config/db.js";
import { answerScheduleQuestion, fold } from "./scheduleChat.service.js";
import { assistPreview } from "./previewAssistant.service.js";
import { inputSchema, localScheduleInput, validateScheduleInput } from "./scheduleInput.service.js";
import { vietnamDateTimeParts } from "./chatUtils.js";
import { answerConversation, chatHistory, isConversationRequest, isWorkQuestion } from "./qqConversation.service.js";
import { callAI } from "./aiProvider.service.js";
import { getManagerTasks, getRequesterContext, buildContextSummary, getOperationalContext, getScheduleContext } from "./managerContext.service.js";
import { buildChatFallback, buildDataReasoningFallback, shouldUseImmediateLocalAnswer } from "./managerAnswers.service.js";
import { answerWithQQTools } from "./managerTools.service.js";

export function answerPreviewRequest(input) {
  return assistPreview(input, callAI);
}

export async function interpretScheduleInput(message) {
  const [{ rows: shifts }, { rows: roles }] = await Promise.all([
    database.query("SELECT shift_id, shift_name FROM shifts ORDER BY start_time, shift_id"),
    database.query("SELECT role_id, role_name FROM roles"),
  ]);
  const fallback = localScheduleInput(message, shifts, roles);
  const parsed = fallback.shifts.length ? fallback : await callAI({
    schema: inputSchema,
    fallback,
    system: "Trích xuất nhu cầu nhân sự cho một phạm vi đã chọn trong Qshift. " +
      "Chỉ dùng mã ca và vai trò trong danh mục. Không tự suy đoán số người hoặc thêm ca không được yêu cầu. " +
      "Mỗi ca có tổng count riêng, roles nằm trong tổng đó. Vai trò mặc định required, ưu tiên là preferred. " +
      "Nếu có ngày/thứ trong câu, yêu cầu chọn phạm vi trên giao diện. Nếu mơ hồ, sai tên hoặc thiếu tổng, trả shifts rỗng và hỏi lại bằng tiếng Việt trong clarification. Khi đủ dữ liệu, clarification rỗng.",
    user: JSON.stringify({ shifts, roles, message }),
  });
  return validateScheduleInput(parsed, shifts, roles);
}

function hideProviderText(value) {
  return String(value || "")
    .replace(/\bGemini\b/gi, "QQ")
    .replace(/\bOpenAI\b/gi, "QQ")
    .replace(/\bbackend\b/gi, "hệ thống")
    .replace(/GEMINI_API_KEY|OPENAI_API_KEY/gi, "cấu hình AI")
    .replace(/generativelanguage\.googleapis\.com|api\.openai\.com/gi, "dịch vụ AI")
    .replace(/quota\/model của cấu hình AI/gi, "cấu hình AI")
    .replace(/quota\/model của API key/gi, "cấu hình AI")
    .replace(/API key/gi, "cấu hình AI")
    .replace(/Kiểm tra kết nối mạng từ hệ thống tới dịch vụ AI hoặc cấu hình AI\./gi, "QQ đang cần thêm dữ liệu hoặc kết nối ổn định hơn để trả lời linh hoạt.")
    .replace(/Cấu hình cấu hình AI để assistant trả lời linh hoạt hơn từ dữ liệu hệ thống\./gi, "QQ đang dùng phân tích cơ bản từ dữ liệu hiện có.");
}

function hideProviderDetails(payload = {}) {
  const cleaned = {
    ...payload,
    answer: hideProviderText(payload.answer),
    highlights: (payload.highlights || []).map(hideProviderText),
    followups: (payload.followups || []).map(hideProviderText),
    data_sources: (payload.data_sources || []).map((item) => ({
      ...item,
      label: hideProviderText(item.label),
    })),
    actions: (payload.actions || []).map((item) => ({
      ...item,
      label: hideProviderText(item.label),
      description: hideProviderText(item.description),
      prompt: hideProviderText(item.prompt),
    })),
  };

  delete cleaned.ai_provider;
  delete cleaned.ai_model;
  delete cleaned.ai_status;
  delete cleaned.fallback_reason;
  delete cleaned.qq_tools;
  return cleaned;
}

export async function answerManagerChat({
  message, memoryUserId,
  scheduleContext,
  history = [],
  month,
  year,
  user,
}) {
  const now = vietnamDateTimeParts();
  if (isConversationRequest(message)) return answerConversation({ message, history, now, memoryUserId });
  const text = fold(message).replace(/[^a-z0-9]+/g, " ").trim();
  const workHistory = chatHistory(history, false);
  const operationalQuestion = isWorkQuestion(message) ||
    /\b(hom nay co gi|can xu ly|can giai quyet|viec can lam|can duyet|phe duyet|ho so|tai khoan|vai tro|tong hop|qua tai|vang mat|so dien thoai|email|xoa|nghi phep|cong viec hom nay|doanh thu|danh sach|nhieu nhat|it nhat|ai tre|ai di muon|ai chua|ai dang|cong thang)\b/.test(text) ||
    (history.at(-1)?.conversation === false && /^(con|the|vay|chi tiet|tom tat|bao nhieu|ai|nhung ai|cho toi xem|loc|tiep tuc)\b/.test(text));
  const scheduleAnswer = await answerScheduleQuestion({
    message, today: now.date, time: now.time, previous: scheduleContext,
  });
  if (scheduleAnswer) return scheduleAnswer;
  if (!operationalQuestion) return answerConversation({ message, history, now, memoryUserId });
  const context = await getScheduleContext({
    month: month && month !== "all" ? month : Number(now.date.slice(5, 7)),
    year: year && year !== "all" ? year : Number(now.date.slice(0, 4)),
  });
  const tasks = await getManagerTasks();
  const requester = await getRequesterContext(user);
  const operational = await getOperationalContext({ now: context.now });
  const context_summary = buildContextSummary({
    context,
    tasks,
    operational,
    requester,
  });
  const compactContext = {
    context_summary,
    requester,
    operational,
    ...context,
    employees: (context.employees || []).slice(0, 500),
    schedules: (context.schedules || []).slice(0, 1000),
    today_schedules: context.today_schedules || [],
    today_attendance: context.today_attendance || [],
    today_late_attendance: context.today_late_attendance || [],
    today_late_requests: context.today_late_requests || [],
    availability: (context.availability || []).slice(0, 30),
    tasks,
  };
  const fallback =
    buildDataReasoningFallback(message, compactContext) ||
    buildChatFallback(message, compactContext);

  if (shouldUseImmediateLocalAnswer(message)) {
    return hideProviderDetails({
      ...fallback,
      ai_status: "local",
      ai_provider: "qshift-rules",
    });
  }

  return hideProviderDetails(await answerWithQQTools({
    message,
    history: workHistory,
    compactContext,
    fallback,
  }));
}

export { answerEmployeeChat } from "./employeeChat.service.js";
export { getScheduleContext } from "./managerContext.service.js";

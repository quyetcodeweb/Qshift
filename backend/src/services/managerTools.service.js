import { compactJson, safeText, buildChatDataSources } from "./chatUtils.js";
import { callAI } from "./aiProvider.service.js";

const QQ_TOOL_DEFINITIONS = [
  {
    name: "today_schedules",
    description: "Lịch làm đã công bố trong ngày hôm nay, dùng cho câu hỏi ai làm, bao nhiêu người làm, bao nhiêu ca hôm nay.",
  },
  {
    name: "active_schedules",
    description: "Các ca đang diễn ra tại thời điểm hiện tại, dùng cho câu hỏi bây giờ ai đang làm hoặc đang trực.",
  },
  {
    name: "today_attendance",
    description: "Dữ liệu chấm công hôm nay, gồm check-in, check-out, đi trễ, chưa check-in và ca sắp tới.",
  },
  {
    name: "pending_requests",
    description: "Các yêu cầu đang chờ admin xử lý: đổi ca, lịch rảnh, phản hồi lương, xin trễ.",
  },
  {
    name: "employees",
    description: "Danh sách nhân viên và thống kê trạng thái nhân sự.",
  },
  {
    name: "schedule_scope",
    description: "Lịch trong phạm vi tháng/năm hiện tại của chat, dùng cho câu hỏi tổng quan lịch hoặc phân bổ ca.",
  },
  {
    name: "upcoming_schedules",
    description: "Lịch 7 ngày tới, dùng cho câu hỏi sắp tới có gì hoặc tuần này ai làm.",
  },
  {
    name: "shift_catalog",
    description: "Danh mục ca làm, giờ bắt đầu/kết thúc và màu ca.",
  },
  {
    name: "employee_directory",
    description: "Hồ sơ, tài khoản, trạng thái và vai trò của toàn bộ nhân viên; chỉ dành cho admin.",
  },
  {
    name: "attendance_history",
    description: "Lịch sử chấm công gần đây của toàn hệ thống, gồm giờ vào/ra và trạng thái; chỉ dành cho admin.",
  },
  {
    name: "payroll_records",
    description: "Bảng lương, tổng giờ và phản hồi lương; chỉ dành cho admin.",
  },
  {
    name: "admin_requests",
    description: "Toàn bộ yêu cầu đổi ca, nghỉ phép, lịch rảnh, xin trễ và phản hồi lương; chỉ dành cho admin.",
  },
];

const QQ_TOOL_NAMES = QQ_TOOL_DEFINITIONS.map((tool) => tool.name);

function uniqueEmployeeCount(schedules = []) {
  return new Set(schedules.map((item) => item.employee_id).filter(Boolean)).size;
}

function executeQQTools(toolNames = [], compactContext = {}) {
  const names = [...new Set(toolNames)].filter((name) => QQ_TOOL_NAMES.includes(name));
  const selectedNames = names.length ? names : ["today_schedules", "today_attendance", "pending_requests"];
  const results = {};

  for (const name of selectedNames) {
    if (name === "today_schedules") {
      const rows = compactContext.today_schedules || [];
      results[name] = {
        summary: {
          schedule_count: rows.length,
          employee_count: uniqueEmployeeCount(rows),
          date: compactContext.now?.date || null,
        },
        rows,
      };
    } else if (name === "active_schedules") {
      const rows = compactContext.active_schedules || [];
      results[name] = {
        summary: {
          active_count: rows.length,
          employee_count: uniqueEmployeeCount(rows),
          time: compactContext.now?.time || null,
          date: compactContext.now?.date || null,
        },
        rows,
      };
    } else if (name === "today_attendance") {
      const rows = compactContext.today_attendance || [];
      results[name] = {
        summary: compactContext.context_summary?.attendance_today || {},
        late_rows: compactContext.today_late_attendance || [],
        late_requests: compactContext.today_late_requests || [],
        rows,
      };
    } else if (name === "pending_requests") {
      results[name] = {
        summary: compactContext.context_summary?.pending_tasks || [],
        samples: compactContext.operational?.pending_request_samples || {},
      };
    } else if (name === "employees") {
      results[name] = {
        status_counts: compactContext.operational?.employee_status_counts || [],
        rows: compactContext.employees || [],
      };
    } else if (name === "schedule_scope") {
      const rows = compactContext.schedules || [];
      results[name] = {
        summary: {
          schedule_count: rows.length,
          employee_count: uniqueEmployeeCount(rows),
          scope: compactContext.scope || {},
        },
        rows,
      };
    } else if (name === "upcoming_schedules") {
      const rows = compactContext.operational?.upcoming_schedules_7d || [];
      results[name] = {
        summary: {
          schedule_count: rows.length,
          employee_count: uniqueEmployeeCount(rows),
        },
        rows,
      };
    } else if (name === "shift_catalog") {
      results[name] = {
        rows: compactContext.operational?.shift_catalog || [],
      };
    } else if (name === "employee_directory") {
      results[name] = {
        rows: compactContext.operational?.employee_directory || [],
      };
    } else if (name === "attendance_history") {
      results[name] = {
        rows: compactContext.operational?.attendance_history || [],
      };
    } else if (name === "payroll_records") {
      results[name] = {
        rows: compactContext.operational?.payroll_records || [],
      };
    } else if (name === "admin_requests") {
      results[name] = compactContext.operational?.admin_requests || {};
    }
  }

  return {
    selected_tools: selectedNames,
    results,
  };
}

async function planQQTools({ message, history, compactContext, fallback }) {
  const plannerFallback = {
    selected_tools: ["today_schedules", "today_attendance", "pending_requests"],
    reason: "QQ chọn bộ dữ liệu mặc định để kiểm tra lịch, chấm công và yêu cầu.",
  };

  const plan = await callAI({
    fallback: plannerFallback,
    schema: {
      name: "qq_tool_plan",
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          selected_tools: {
            type: "array",
            items: {
              type: "string",
              enum: QQ_TOOL_NAMES,
            },
          },
          reason: { type: "string" },
        },
        required: ["selected_tools", "reason"],
      },
    },
    system:
      "You are QQ's tool planner for Qshift. Select only the internal data tools needed to answer the user's Vietnamese question. Do not answer the user. Return JSON only.",
    user: compactJson(
      {
        question: safeText(message),
        recent_chat: history,
        context_summary: compactContext.context_summary,
        available_tools: QQ_TOOL_DEFINITIONS,
      },
      7000,
    ),
  });

  if (plan?.ai_status === "fallback" && fallback) {
    return plannerFallback;
  }

  return {
    selected_tools: Array.isArray(plan.selected_tools) && plan.selected_tools.length
      ? plan.selected_tools
      : plannerFallback.selected_tools,
    reason: plan.reason || plannerFallback.reason,
  };
}

export async function answerWithQQTools({
  message,
  history,
  compactContext,
  fallback,
}) {
  const plan = await planQQTools({
    message,
    history,
    compactContext,
    fallback,
  });
  const toolRun = executeQQTools(plan.selected_tools, compactContext);

  const answer = await callAI({
    fallback,
    schema: {
      name: "qq_agent_answer",
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          answer: { type: "string" },
          highlights: { type: "array", items: { type: "string" } },
          followups: { type: "array", items: { type: "string" } },
          actions: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                type: { type: "string", enum: ["navigate", "prompt"] },
                label: { type: "string" },
                path: { type: "string" },
                description: { type: "string" },
                prompt: { type: "string" },
              },
              required: ["type", "label", "path", "description", "prompt"],
            },
          },
        },
        required: ["answer", "highlights", "followups", "actions"],
      },
    },
    system:
      "You are QQ, Qshift's AI manager. Always answer in Vietnamese. Use the tool_results JSON as the source of truth. Be direct, natural and useful. If the selected tools do not contain enough data, say exactly what is missing in user-friendly language. Never mention providers, API keys, backend, model, quota, or internal technical details. Never create delete actions and never approve/reject on behalf of admin.",
    user: compactJson(
      {
        question: safeText(message),
        recent_chat: history,
        context_summary: compactContext.context_summary,
        tool_plan: plan,
        tool_results: toolRun,
        navigation_rules: {
          schedule: "/shifts",
          create_schedule: "/createSchedule",
          attendance: "/attendance",
          attendance_history: "/attendance/history",
          requests: "/shiftSwaps",
          employees: "/employeePage",
          payroll: "/payroll?tab=salary",
          statistics: "/statistics",
        },
      },
      18000,
    ),
  });

  return {
    ...answer,
    data_sources:
      Array.isArray(answer.data_sources)
        ? answer.data_sources
        : buildChatDataSources(toolRun.selected_tools),
    qq_tools: toolRun.selected_tools,
  };
}

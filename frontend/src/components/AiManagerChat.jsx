import { AnimatePresence, motion as Motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowPathIcon, BookOpenIcon, ArrowUpRightIcon, CalendarDaysIcon, ChartBarIcon,
  ChatBubbleLeftRightIcon, ChevronDownIcon, ClockIcon, UserGroupIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import { useNavigate } from "react-router-dom";
import api from "../services/api";
import { getRole } from "../utils/auth";
import { QQ, QQAnswer, QQSendIcon, QQThinking } from "./QQ";
import "./qqChat.css";
import QQLibrary from "./QQLibrary";
import { LAUNCHER_SIZE, useQQDrag } from "./useQQDrag";

const QUICK_PROMPTS = {
  admin: [
    [ChatBubbleLeftRightIcon, "Kể mình nghe một chuyện vui đi QQ!"],
    [UserGroupIcon, "Ngày mai ai có thể thay ca?"],
    [CalendarDaysIcon, "Ai đã đăng ký nhưng chưa được xếp ca ngày mai?"],
    [ClockIcon, "Hôm nay có gì cần xử lý?"],
    [UserGroupIcon, "Hôm nay ai chưa đăng ký ca?"],
    [CalendarDaysIcon, "Ai làm ngày mai?"],
    [ChartBarIcon, "Ai làm nhiều ca nhất tháng này?"],
    [UserGroupIcon, "Ca nào đang có nhiều nhân sự nhất?"],
    [ChartBarIcon, "Tóm tắt bảng lương gần đây"],
  ],
  employee: [
    [ChatBubbleLeftRightIcon, "Kể mình nghe một chuyện vui đi QQ!"],
    [ClockIcon, "Mình xin trễ 15 phút"],
    [CalendarDaysIcon, "Có ca nào mình nhận thêm được không?"],
    [CalendarDaysIcon, "Hôm nay tôi làm ca nào?"],
    [ClockIcon, "Hiện tại tôi có đang trong ca không?"],
    [ChartBarIcon, "Tình hình chấm công hôm nay của tôi thế nào?"],
    [ClockIcon, "Tôi có yêu cầu nào đang chờ xử lý không?"],
  ],
};

function Welcome({ isAdmin, onPrompt, onSchedule }) {
  const [expanded, setExpanded] = useState(false);
  const prompts = isAdmin ? QUICK_PROMPTS.admin : QUICK_PROMPTS.employee;
  return (
    <div className="qq-welcome">
      <div className="qq-greeting">
        <QQ mood="hello" size={108} />
        <div>
          <h3>Chào bạn, mình là QQ!</h3>
          <p>{isAdmin ? "Mình có thể trò chuyện, giúp bạn xếp lịch và tìm người thay ca."
            : "Bạn cứ kể mình nghe chuyện hôm nay, hoặc hỏi mình về lịch làm và chấm công nhé."}</p>
        </div>
      </div>
      {isAdmin && (
        <button type="button" onClick={onSchedule} className="qq-start qq-stagger">
          <CalendarDaysIcon /> Xếp lịch cùng QQ <ArrowUpRightIcon />
        </button>
      )}
      <div className="qq-prompt-heading">
        <h3>Thử hỏi QQ</h3>
        {prompts.length > 4 && (
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Thu gọn" : "Xem thêm"} <ChevronDownIcon />
          </button>
        )}
      </div>
      {prompts.slice(0, expanded ? prompts.length : 4).map((prompt, i) => {
        const [Icon, text] = prompt;
        return (
          <button key={text} type="button" className="qq-prompt qq-stagger"
            style={{ "--qq-delay": (i % 4) * 45 + "ms" }} onClick={() => onPrompt(text)}>
            <Icon /> <span>{text}</span> <ArrowUpRightIcon />
          </button>
        );
      })}
    </div>
  );
}

function Message({ item, animate, busy, onAction }) {
  const sent = item.role === "user";
  if (sent) return (
    <article aria-label="Bạn" className={"qq-outgoing" + (animate ? " qq-sent" : "")}>
      {item.content}
    </article>
  );

  return (
    <article aria-label="QQ" className={"qq-incoming" + (animate ? " qq-received" : "")}>
      <QQ mood={animate && !item.error ? "happy" : "quiet"} size={38} />
      <div className="qq-bubble">
        {animate ? <QQAnswer>{item.content}</QQAnswer> : <span className="qq-answer">{item.content}</span>}
        {!!item.highlights?.length && (
          <ul className="qq-highlights">
            {item.highlights.map((line, i) => (
              <li key={i} className={animate ? "qq-stagger" : ""} style={{ "--qq-delay": 150 + Math.min(i, 7) * 40 + "ms" }}>
                {line}
              </li>
            ))}
          </ul>
        )}
        {!!item.dataSources?.length && (
          <div className="qq-sources">
            <p>Đã kiểm tra</p>
            {item.dataSources.map(source => source.excerpt
              ? <details key={source.key}><summary>{source.label}</summary><blockquote>{source.excerpt}</blockquote></details>
              : <span key={source.key || source.label}>{source.label}</span>)}
          </div>
        )}
        {item.followups?.map((line, i) => <p className="qq-hint" key={i}>{line}</p>)}
        {!!item.actions?.length && (
          <div className={"qq-actions" + (animate ? " qq-stagger" : "")}>
            {item.actions.map((action, i) => (
              <button key={i} type="button" disabled={busy}
                onClick={() => onAction(action, item.scheduleContext)}
                title={action.description || action.label}>
                {action.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function authHeaders() {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function AiManagerChat() {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const threadRef = useRef(null);
  const followRef = useRef(true);
  const role = getRole();
  const isAdmin = role === "ADMIN";
  const isEmployee = role === "EMPLOYEE";
  const [library, setLibrary] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState([]);
  const [firstAnimated, setFirstAnimated] = useState(0);
  const reduced = useReducedMotion();
  const { dragging, launcherProps } = useQQDrag(open, reduced);

  useEffect(() => {
    if (open && !library && window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
  }, [open, library]);

  useLayoutEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + "px";
  }, [message, open, library]);

  useLayoutEffect(() => {
    const thread = threadRef.current;
    if (!open || !thread) return;
    if (items.length === 0) {
      thread.scrollTop = 0;
      return;
    }
    // Follow new messages unless the reader scrolled back. Keep long answers at their start.
    if (!followRef.current && !busy) return;
    const latest = thread.querySelector(".qq-log > :last-child");
    const target = busy || !latest ? thread.scrollHeight : latest.offsetTop - 12;
    thread.scrollTo({ top: target, behavior: reduced || items.length <= firstAnimated ? "instant" : "smooth" });
  }, [open, items, busy, firstAnimated, reduced, library]);

  if (!isAdmin && !isEmployee) return null;

  const focusComposer = () => inputRef.current?.focus({ preventScroll: true });
  const closeChat = () => {
    setOpen(false);
    window.requestAnimationFrame(() => launcherRef.current?.focus({ preventScroll: true }));
  };

  const sendMessage = async (prompt = message, context = items.at(-1)?.scheduleContext) => {
    const text = prompt.trim();
    if (!text || busy) return;

    const nextItems = [...items, { role: "user", content: text }];
    followRef.current = true;
    setFirstAnimated(items.length);
    setItems(nextItems);
    focusComposer();
    setMessage("");
    setBusy(true);

    try {
      const res = await api.post(
        isAdmin ? "/ai/manager-chat" : "/ai/employee-chat",
        {
          message: text,
          schedule_context: context,
          history: items.slice(-8).map((item, index, recent) =>
            item.private || recent[index + 1]?.private ? { role: item.role, content: "", private: true }
              : { role: item.role, content: item.content, conversation: item.conversation }),
        },
        { headers: authHeaders() },
      );
      const data = res.data || {};
      setItems((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.answer || "QQ chưa có phản hồi phù hợp.",
          highlights: data.highlights || [],
          followups: data.followups || [],
          actions: data.actions || [],
          conversation: data.conversation === true,
          private: data.private === true,
          scheduleContext: data.schedule_context,
          dataSources: data.data_sources || [],
        },
      ]);
    } catch (error) {
      setItems((prev) => [
        ...prev,
        {
          role: "assistant",
          error: true,
          actions: [{ type: "prompt", prompt: text, label: "Thử lại câu hỏi này" }],
          content:
            error.response?.data?.message ||
            "QQ chưa thể truy xuất dữ liệu lúc này. Vui lòng thử lại.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const askQuickPrompt = (prompt) => {
    setMessage(prompt);
    focusComposer();
  };

  const runAction = (action, context) => {
    if (!action) return;
    if (isAdmin && action.type === "ask") {
      sendMessage(action.prompt, context || null);
      return;
    }
    if (isAdmin && action.type === "schedule") {
      navigate("/createSchedule", { state: { startAssistant: true } });
      setOpen(false);
      return;
    }

    if (action.type === "navigate" && action.path) {
      navigate(action.path, { state: { availability: action.availability } });
      setOpen(false);
      return;
    }

    if (action.type === "prompt" && action.prompt) {
      askQuickPrompt(action.prompt);
    }
  };

  const resetConversation = () => {
    setItems([]);
    setMessage("");
    focusComposer();
  };

  const handleLauncherClick = () => {
    if (open) return closeChat();
    followRef.current = true;
    setFirstAnimated(items.length);
    setOpen(true);
  };

  const welcome = items.length === 0;
  const mood = busy ? "thinking" : message ? "listening" : "idle";
  const hidden = reduced ? { opacity: 0 } : { opacity: 0, scale: 0.91, y: 15 };
  return (
    <>
      <AnimatePresence>
        {open && (
          <Motion.section id="qq-chat" aria-label="Trợ lý QQ" className="qq-panel"
            onKeyDown={e => { if (e.key === "Escape" && !e.nativeEvent.isComposing) closeChat(); }}
            initial={hidden} animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={reduced ? { duration: 0 } : {
              type: "spring", stiffness: 375, damping: 29, opacity: { duration: .15 },
            }}
            exit={{ ...hidden, transition: { duration: reduced ? 0 : .18 } }}>
            {library ? <QQLibrary admin={isAdmin} back={() => { setLibrary(false); focusComposer(); }}/> : <>
            <header className="qq-topbar qq-assist-header">
              <QQ mood={mood} size={44} />
              <div className="min-w-0 flex-1">
                <h2>QQ</h2>
                <p>{isAdmin ? "Trợ lý quản trị" : "Trợ lý cá nhân"}</p>
              </div>
              {isAdmin && !welcome && (
                <button type="button" onClick={() => runAction({ type: "schedule" })}
                  disabled={busy} aria-label="Xếp lịch cùng QQ" title="Xếp lịch cùng QQ">
                  <CalendarDaysIcon />
                </button>
              )}
              <button type="button" onClick={() => setLibrary(true)} disabled={busy}
                aria-label={isAdmin ? "Tài liệu và bộ nhớ của QQ" : "Bộ nhớ của QQ"} title="Thư viện QQ">
                <BookOpenIcon />
              </button>
              <button type="button" onClick={resetConversation} disabled={busy || (welcome && !message)}
                aria-label="Tạo cuộc trò chuyện mới" title="Tạo cuộc trò chuyện mới">
                <ArrowPathIcon />
              </button>
              <button type="button" onClick={closeChat} aria-label="Đóng QQ" title="Đóng (Esc)">
                <XMarkIcon />
              </button>
            </header>

            <div className="qq-thread" ref={threadRef}
              onWheel={e => { if (e.deltaY < 0) followRef.current = false; }}
              onTouchMove={() => { followRef.current = false; }}
              onPointerDown={e => { if (e.target === e.currentTarget) followRef.current = false; }}
              onScroll={e => {
                const thread = e.currentTarget;
                if (thread.scrollHeight - thread.scrollTop - thread.clientHeight < 32) followRef.current = true;
              }}>
              {welcome && <Welcome isAdmin={isAdmin} onPrompt={askQuickPrompt}
                onSchedule={() => runAction({ type: "schedule" })} />}
              <div role="log" aria-label="Tin nhắn" aria-relevant="additions" className="qq-log">
                {items.map((item, i) => (
                  <Message key={i} item={item} busy={busy} onAction={runAction} animate={i >= firstAnimated} />
                ))}
              </div>
              {busy && (
                <div className="qq-incoming qq-received" role="status">
                  <QQ mood="thinking" size={38} />
                  <div className="qq-bubble"><QQThinking>QQ đang nghĩ</QQThinking></div>
                </div>
              )}
            </div>

            <footer className="qq-footer">
              <form className="qq-composer" onSubmit={e => { e.preventDefault(); sendMessage(); }}>
                <textarea ref={inputRef} rows={1} value={message} aria-label="Nhắn tin cho QQ"
                  onChange={e => setMessage(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  maxLength={4000} placeholder="Nhắn QQ chuyện gì cũng được…"
                />
                <button type="submit" disabled={busy || !message.trim()} aria-label="Gửi tin nhắn">
                  <QQSendIcon busy={busy} />
                </button>
              </form>
              <p>Enter để gửi · Shift + Enter để xuống dòng</p>
            </footer>
            </>}
          </Motion.section>
        )}
      </AnimatePresence>
      <button ref={launcherRef} type="button" onClick={handleLauncherClick}
        {...launcherProps} className="qq-launcher" data-dragging={dragging}
        aria-label={open ? "Thu gọn QQ" : "Mở QQ"} aria-expanded={open}
        aria-controls={open ? "qq-chat" : undefined} title={open ? "Thu gọn QQ" : "Trò chuyện với QQ"}>
        {open ? <ChevronDownIcon /> : (
          <>
            <QQ size={LAUNCHER_SIZE} mood={dragging ? "carried" : busy ? "thinking" : "idle"} />
            <span className="qq-chat-mark" aria-hidden="true"><i /><i /><i /></span>
          </>
        )}
      </button>
    </>
  );
}

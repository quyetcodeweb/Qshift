import { useEffect, useId, useRef } from "react";
import { PaperAirplaneIcon } from "@heroicons/react/24/outline";
import "./qq.css";

// Separate head, eyes and flippers let QQ react without moving the surrounding UI.
export function QQ({ mood = "idle", size = 48, className = "" }) {
  const carried = mood === "carried";
  const id = useId().replace(/:/g, "");
  const paint = name => "url(#" + id + name + ")";
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" focusable="false"
      className={"qq-bird " + className} data-mood={mood}>
      <defs>
        <radialGradient id={id + "coat"} cx=".32" cy=".15" r=".9">
          <stop stopColor="#8178f5" />
          <stop offset=".56" stopColor="#514bc1" />
          <stop offset="1" stopColor="#352c82" />
        </radialGradient>
        <linearGradient id={id + "snow"} x2=".25" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".78" stopColor="#fffaf4" />
          <stop offset="1" stopColor="#e5e2fc" />
        </linearGradient>
        <linearGradient id={id + "mint"} x2=".1" y2="1">
          <stop stopColor="#89f4d5" />
          <stop offset="1" stopColor="#2cb6ac" />
        </linearGradient>
        <linearGradient id={id + "sun"} x2=".1" y2="1">
          <stop stopColor="#ffdf70" />
          <stop offset="1" stopColor="#ff9844" />
        </linearGradient>
      </defs>
      <g className="qq-swing">
      {carried && (
        <g fill={paint("mint")} stroke="#168782" strokeWidth="2" strokeLinejoin="round">
          <path d="M82 79Q104 59 94 12L106 11Q123 64 90 86Z" />
          <path d="M95 74Q110 53 101 20" fill="none" stroke="#c0ffea" strokeWidth="3" />
        </g>
      )}
      <ellipse className="qq-shadow" cx="60" cy="110" rx="36" ry="5" fill="#362888" opacity=".15" />
      <g className="qq-body">
        <g className="qq-feet" fill={paint("sun")} stroke="#eb8736" strokeWidth="1.6">
          <ellipse cx="42" cy="105" rx="12" ry="6" transform="rotate(-12 42 105)" />
          <ellipse cx="78" cy="105" rx="12" ry="6" transform="rotate(12 78 105)" />
        </g>
        <g fill={paint("coat")} stroke="#352c82" strokeWidth="2">
          <path className="qq-left" d="M30 67C18 67 7 88 13 92Q19 96 34 81Z" />
          <g className="qq-wing">
            <path d="M88 72C99 67 109 54 113 60C118 68 106 85 91 85Z" />
            <path d="M103 68L110 62" stroke="#aaa4ff" strokeLinecap="round" />
          </g>
          <path d="M27 73C21 92 31 107 60 107S99 92 93 73Z" />
        </g>
        <ellipse cx="60" cy="91" rx="23" ry="14.5" fill={paint("snow")} />
        <g stroke="#178f92" strokeWidth="1.6" fill={paint("mint")}>
          {!carried && <path d="M76 80Q78 97 91 99L96 90Q87 88 85 77Z" />}
          <path d="M25 69Q60 80 95 69Q101 82 89 85Q60 92 31 85Q19 82 25 69Z" />
        </g>
        <g className="qq-head">
          <path fill={paint("coat")} stroke="#352c82" strokeWidth="2.3" strokeLinejoin="round"
            d="M52 16C49 12 45 9 41 9Q48 4 59 12Q63 5 73 6Q68 10 67 15C91 18 103 34 103 55C103 75 85 82 60 82C35 82 17 75 17 55C17 34 31 19 52 16Z" />
          <path d="M27 38Q33 25 48 22" stroke="#b0a8ff" opacity=".78" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          <path fill={paint("snow")} d="M60 41C47 26 26 34 24 55C22 71 37 79 60 79C83 79 98 71 96 55C94 34 73 26 60 41Z" />
          <g className="qq-face">
            <g fill="#ff9ca5" opacity=".8">
              <ellipse cx="35" cy="63" rx="6.5" ry="3.8" />
              <ellipse cx="85" cy="63" rx="6.5" ry="3.8" />
            </g>
            <g className="qq-eyes">
              {[43, 77].map(x => (
                <g key={x}>
                  <ellipse cx={x} cy="54" rx="5.9" ry="7.5" fill="#211945" />
                  <circle cx={x - 1.5} cy="51" r="2.3" fill="white" />
                  <circle cx={x + 2} cy="57" r="1.15" fill="#aeacff" />
                </g>
              ))}
            </g>
            <path className="qq-smile" d="M37 56Q43 46 49 56M71 56Q77 46 83 56" stroke="#211945" strokeWidth="3.8" strokeLinecap="round" fill="none" />
            <g className="qq-beak">
              {carried ? <ellipse cx="60" cy="63" rx="5" ry="6" fill="#883c55" stroke="#ffad43" strokeWidth="3" /> : <>
              <path d="M52 60Q60 53 68 60Q60 73 52 60Z" fill={paint("sun")} stroke="#e98436" strokeWidth="1.3" />
              <path d="M55 61Q60 63 65 61" fill="none" stroke="#e98436" strokeWidth="1.1" />
              </>}
            </g>
          </g>
        </g>
        {carried && <path d="M80 79Q97 77 104 60L100 78Q95 84 83 86Z" fill={paint("mint")} stroke="#178f92" strokeWidth="1.6" />}
        <path d="M82 74L85 79L91 80L87 85L88 91L82 88L76 91L77 85L73 80L79 79Z"
          fill={paint("sun")} stroke="#fffbe7" strokeWidth="1.6" strokeLinejoin="round" />
      </g>
      </g>
      {carried && (
        <g className="qq-grip" stroke="#3d337c" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
          <path d="M96 14L80 2L87 -6L103 10Z" fill={paint("mint")} stroke="#168782" />
          <path d="M91 5Q98 0 109 4Q119 7 117 17Q116 28 103 29L93 28Q83 27 82 20Q80 16 84 14Q81 7 91 5Z" fill={paint("snow")} />
          <path d="M84 14L94 14Q101 16 95 21L89 21M92 6L91 12M101 5L100 13M110 7L108 14" fill="none" />
          <path d="M117 6L123 0M122 15L129 14" stroke="#ffb62e" strokeWidth="4" />
        </g>
      )}
      <g className="qq-glints" fill="#ffbe39">
        <path d="M15 22Q16 31 23 32Q16 33 15 42Q14 33 7 32Q14 31 15 22Z" />
        <path d="M102 9Q103 19 111 20Q103 21 102 31Q101 21 93 20Q101 19 102 9Z" />
        <circle cx="112" cy="34" r="2.5" fill="#2cb6ac" />
      </g>
    </svg>
  );
}

export function QQThinking({ children = "QQ đang xem giúp bạn" }) {
  return (
    <span className="qq-thinking">
      {children}
      <span className="qq-dots" aria-hidden="true"><i /><i /><i /></span>
    </span>
  );
}

export function QQSendIcon({ busy }) {
  const plane = useRef(null);
  useEffect(() => {
    if (!busy || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Let the flight finish even when the server replies in less than one animation.
    plane.current?.animate?.([
      { transform: "none" },
      { transform: "translate(-3px,2px) rotate(-10deg)", offset: .16 },
      { transform: "translate(22px,-20px) rotate(-26deg) scale(.55)", opacity: 0, offset: .47 },
      { transform: "translate(-14px,10px) scale(.65)", opacity: 0, offset: .48 },
      { transform: "none", opacity: 1 },
    ], { duration: 550, easing: "ease-in-out" });
  }, [busy]);
  return (
    <span className="qq-plane" ref={plane} aria-hidden="true">
      <PaperAirplaneIcon />
    </span>
  );
}

// Reveal phrases in place. The complete, selectable response is available immediately.
export function QQAnswer({ children }) {
  if (typeof children !== "string" || !children) return children;
  const words = children.match(/\S+\s*|\s+/g) || [];
  const stride = Math.max(2, Math.ceil(words.length / 14));
  const phrases = [];
  for (let i = 0; i < words.length; i += stride) {
    phrases.push(<span key={i} style={{ "--qq-delay": i / stride * 32 + "ms" }}>{words.slice(i, i + stride).join("")}</span>);
  }
  return <span className="qq-answer">{phrases}</span>;
}

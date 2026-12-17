(() => {
  const cfg = window.AI_OFFICE_CONFIG || {};
  const BASE = (cfg.RELAY_BASE_URL || "").replace(/\/+$/, "");

  const TOKEN_KEY = "ai_office_session_token";
  const USER_KEY = "ai_office_session_user";
  const MODE_KEY = "ai_office_room_mode";
  const TURNS_KEY = "ai_office_room_turns_v2";
  const PARTICIPANTS_KEY = "ai_office_room_participants_v9";
  const ACTIVE_ROOM_KEY = "ai_office_active_room";
  const HIDDEN_ROOMS_KEY = "ai_office_hidden_rooms_v1";
  const SUMMARY_OPEN_KEY = "ai_office_summary_open";

  // 의사 방 식별자 (실제 meeting_id가 아닌 화면용 값)
  const NEW_ROOM = "__new_meeting__";
  const LEGACY_ROOM = "__legacy__";

  const SPEAKERS = {
    "agent-room": { label: "메타 뮤즈", who: "muse", avatar: "M" },
    "pickle": { label: "피클AI", who: "pickle", avatar: "ㅊ" },
    "codex": { label: "Codex", who: "codex", avatar: "CX" },
    "claude-code": { label: "Claude Code", who: "claude-code", avatar: "CC" },
    "naver-bird": { label: "네이버 버드", who: "naver-bird", avatar: "🐦" },
    "gemini": { label: "제미나이", who: "gemini", avatar: "♊" },
    "exaone": { label: "엑사원", who: "exaone", avatar: "EX" },
    "manus": { label: "마누스", who: "manus", avatar: "MN" },
    "grok": { label: "그록봇", who: "grok", avatar: "G" },
    "claude": { label: "클로드", who: "claude", avatar: "C" },
    "gpt": { label: "ChatGPT Dots", who: "gpt", avatar: "D" },
    "web": { label: "웹 대시보드", who: "muse", avatar: "M" }
  };

  // Every participant a meeting can have, in the order the pills are shown.
  // 고른 순서대로 말하고, 메타 뮤즈는 들어 있으면 맨 앞에서 회의를 연다.
  const PARTICIPANT_ORDER = [
    "agent-room",
    "pickle",
    "codex",
    "claude-code",
    "naver-bird",
    "gemini",
    "exaone",
    "manus",
    "claude",
    "grok",
    "gpt"
  ];
  // A new meeting opens with Meta Muse + Pickle + Codex + Claude Code + Naver Bird (the rest off).
  const DEFAULT_PARTICIPANTS = ["agent-room", "pickle", "codex", "claude-code", "naver-bird"];
  const BOT_SOURCES = ["gemini", "exaone", "manus", "claude", "grok", "gpt"];

  let directSource = "agent-room";
  let roomMode = sessionStorage.getItem(MODE_KEY) || "single";
  let meetingTurns = Number(sessionStorage.getItem(TURNS_KEY) || "10");
  if (![4, 6, 8, 10].includes(meetingTurns)) meetingTurns = 10;

  let selectedParticipants = loadParticipants();

  let hiddenFeedIds = new Set();
  let lastHiddenSnapshot = null;
  let directTimer = null;
  let roomTimer = null;
  let quickTimer = null;

  // --- 회의방 상태 ---
  let feedItems = [];
  let currentRooms = [];
  let activeRoomId = NEW_ROOM;
  let roomPickedOnce = false;
  let feedLoaded = false;
  let forceScroll = true;

  // 숨긴 회의는 이 브라우저에만 저장한다 (릴레이 상태는 그대로 둔다)
  let hiddenRoomIds = loadHiddenRooms();
  let showHiddenRooms = false;
  let summaryOpen = loadSummaryOpen();

  const $ = (id) => document.getElementById(id);

  function loadHiddenRooms() {
    try {
      const raw = JSON.parse(localStorage.getItem(HIDDEN_ROOMS_KEY) || "[]");
      return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
    } catch {
      return new Set();
    }
  }

  function saveHiddenRooms() {
    try {
      localStorage.setItem(HIDDEN_ROOMS_KEY, JSON.stringify([...hiddenRoomIds]));
    } catch {
      // 저장이 막혀 있어도 이번 화면에서는 숨김 상태를 유지한다
    }
  }

  function loadSummaryOpen() {
    const saved = sessionStorage.getItem(SUMMARY_OPEN_KEY);
    if (saved !== null) return saved !== "0";
    // 좁은 화면에서는 펼친 카드가 대화를 덮으니 기본은 접어 둔다
    return !(window.matchMedia && window.matchMedia("(max-width: 899px)").matches);
  }

  function loadParticipants() {
    let saved = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(PARTICIPANTS_KEY) || "null");
    } catch {
      saved = null;
    }
    if (!Array.isArray(saved)) return [...DEFAULT_PARTICIPANTS];
    const picked = PARTICIPANT_ORDER.filter((s) => saved.includes(s));
    return picked.length ? picked : [...DEFAULT_PARTICIPANTS];
  }

  function getToken() {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  }

  function clearSessionAndShowLogin(msg = "") {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    stopPolling();
    $("dashboard").hidden = true;
    $("login-gate").hidden = false;
    const errEl = $("login-error");
    if (msg) {
      errEl.textContent = msg;
      errEl.hidden = false;
    } else {
      errEl.hidden = true;
    }
  }

  async function apiFetch(path, options = {}) {
    const token = getToken();
    const headers = {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`
    };
    if (options.body && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(`${BASE}${path}`, { ...options, headers });
    if (res.status === 401) {
      clearSessionAndShowLogin("세션이 만료되었어요. 다시 로그인해 주세요.");
      throw new Error("Unauthorized");
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(txt || `HTTP ${res.status}`);
    }
    return res.json();
  }

  function formatTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  }

  // 회의방 목록은 좁으니 24시간제로 짧게 찍는다. 오늘이 아니면 날짜도 붙인다.
  function formatStamp(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hhmm = d.toLocaleTimeString("ko-KR", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit"
    });
    return sameDay ? hhmm : `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`;
  }

  function timeValue(iso) {
    if (!iso) return 0;
    const t = new Date(iso).getTime();
    return Number.isNaN(t) ? 0 : t;
  }

  function stripFirstTurnPrefix(text) {
    return (text || "").replace(/^\[자동 회의 \d+\/\d+\]\s*주제:\s*/u, "");
  }

  function speaker(source) {
    return SPEAKERS[source] || { label: "참가자", who: "muse", avatar: "?" };
  }

  function speakerLabel(source) {
    return speaker(source).label;
  }

  // '엑사원은' / '마누스는' - 받침에 따라 은/는을 고른다.
  function eunNeun(word) {
    const ch = (word || "").trim().slice(-1);
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      return (code - 0xac00) % 28 === 0 ? "는" : "은";
    }
    return "는";
  }

  // --- Tab 1: 비서실 지시 ---
  async function loadDirectReplies() {
    if (!getToken()) return;
    try {
      const feedData = await apiFetch("/api/agent-chat/feed");
      const items = (feedData.items || []).filter((it) => !it.meeting_id);
      const unackedDoneIds = items
        .filter((it) => (it.status === "done" || it.status === "failed") && !it.acked)
        .map((it) => it.id);

      renderDirectList(
        items.filter((it) => it.message && it.message.trim()).slice().reverse()
      );

      if (unackedDoneIds.length > 0) {
        await apiFetch("/api/muse-chat/ack", {
          method: "POST",
          body: JSON.stringify({ ids: unackedDoneIds })
        });
      }
      $("direct-status").textContent = `방금 확인했어요 (${formatTime(new Date().toISOString())})`;
    } catch (err) {
      if (err.message !== "Unauthorized") {
        $("direct-status").textContent = "답변 확인 중 오류가 발생했어요";
      }
    }
  }

  function renderDirectList(items) {
    const wrap = $("direct-list");
    wrap.innerHTML = "";
    if (!items.length) {
      wrap.innerHTML = `<div class="empty-state">아직 보낸 지시가 없어요.</div>`;
      return;
    }
    for (const it of items) {
      const card = document.createElement("div");
      card.className = "direct-item";

      const meta = document.createElement("div");
      meta.className = "direct-meta";
      const targetName = speakerLabel(it.source);
      const stateClass = it.status === "done" ? "done" : it.status === "failed" ? "failed" : "pending";
      const stateText = it.status === "done" ? "답변 완료" : it.status === "failed" ? "응답 실패" : "대기 중";
      meta.innerHTML = `
        <span>${targetName} · ${formatTime(it.created_at)}</span>
        <span class="badge ${stateClass}">${stateText}</span>
      `;

      const q = document.createElement("div");
      q.className = "direct-q";
      q.textContent = it.message;

      card.appendChild(meta);
      card.appendChild(q);

      if (it.reply) {
        const a = document.createElement("div");
        a.className = `direct-a ${speaker(it.source).who}`;
        a.textContent = it.reply;
        card.appendChild(a);
      } else if (it.error) {
        const e = document.createElement("div");
        e.className = "direct-err";
        e.textContent = `⚠️ ${it.error}`;
        card.appendChild(e);
      }
      wrap.appendChild(card);
    }
  }

  // --- Tab 2: 에이전트 채팅방 (회의방 단위) ---

  // 피드 전체를 회의방 단위로 묶는다. meeting_id가 없는 단건 메시지는 한 방에 모은다.
  function buildRooms(items) {
    const meetings = new Map();
    const legacyItems = [];

    for (const it of items) {
      if (!it.meeting_id) {
        legacyItems.push(it);
        continue;
      }
      let room = meetings.get(it.meeting_id);
      if (!room) {
        room = { id: it.meeting_id, items: [], topic: "", maxTurns: 1, participants: [] };
        meetings.set(it.meeting_id, room);
      }
      room.items.push(it);
      if (!room.topic && it.topic) room.topic = String(it.topic);
      const maxT = Number(it.max_turns || 1);
      if (maxT > room.maxTurns) room.maxTurns = maxT;
      // 회의를 만든 쪽이 정한 실제 참가자 순서(relay feed의 participants)
      if (Array.isArray(it.participants)) {
        for (const p of it.participants) {
          const key = typeof p === "string" ? p.trim() : "";
          if (key && !room.participants.includes(key)) room.participants.push(key);
        }
      }
    }

    const rooms = [];
    for (const room of meetings.values()) {
      room.items.sort(
        (a, b) => Number(a.turn_index || 1) - Number(b.turn_index || 1) || timeValue(a.created_at) - timeValue(b.created_at)
      );
      const last = room.items[room.items.length - 1];
      const lastTurn = room.items.reduce((m, it) => Math.max(m, Number(it.turn_index || 1)), 1);
      const hasPending = room.items.some((it) => it.status === "pending");
      const hasFailed = room.items.some((it) => it.status === "failed");
      const status = hasPending ? "pending" : hasFailed ? "failed" : "done";
      rooms.push({
        id: room.id,
        kind: "meeting",
        title: meetingTitle(room),
        items: room.items,
        participants: room.participants,
        info: `${lastTurn}/${room.maxTurns}턴`,
        maxTurns: room.maxTurns,
        status,
        statusText: hasPending ? "진행 중" : hasFailed ? "일부 실패" : "완료",
        timeText: formatStamp(last.created_at),
        sortAt: timeValue(last.created_at)
      });
    }

    if (legacyItems.length) {
      legacyItems.sort((a, b) => timeValue(a.created_at) - timeValue(b.created_at));
      const last = legacyItems[legacyItems.length - 1];
      const hasPending = legacyItems.some((it) => it.status === "pending");
      rooms.push({
        id: LEGACY_ROOM,
        kind: "legacy",
        title: "단건 메시지 모음",
        items: legacyItems,
        info: `${legacyItems.length}건`,
        maxTurns: 1,
        status: hasPending ? "pending" : "misc",
        statusText: hasPending ? "대기 중" : "단건",
        timeText: formatStamp(last.created_at),
        sortAt: timeValue(last.created_at)
      });
    }

    rooms.sort((a, b) => b.sortAt - a.sortAt);
    for (const room of rooms) room.hidden = hiddenRoomIds.has(room.id);
    return rooms;
  }

  function meetingTitle(room) {
    const first = room.items[0];
    const raw = (room.topic || (first ? stripFirstTurnPrefix(first.message) : "") || "").trim();
    const lines = raw
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) return "제목 없는 회의";
    // 실제 주제는 "자 이번에는:" 같은 짧은 도입 문장 뒤에 본문이 오는 경우가 많다.
    // 한 줄짜리 짧은 꼬리표 대신 내용이 있는 첫 줄을 제목으로 쓴다.
    const pick = lines.find((line) => line.length >= 12) || lines[0];
    return pick.length > 60 ? `${pick.slice(0, 60)}…` : pick;
  }

  function roomById(id) {
    return currentRooms.find((r) => r.id === id) || null;
  }

  // 지금 이 회의방에 실제로 참여 중인 AI 목록.
  // 릴레이 피드의 participants(회의를 만들 때 정한 순서)를 먼저 쓰고,
  // 그 값이 없는 옛 회의는 메시지 발신자에서 모아 대신한다.
  function roomParticipants(room) {
    if (!room || room.kind !== "meeting") return [];
    const out = [];
    const push = (src) => {
      const key = typeof src === "string" ? src.trim() : "";
      if (key && !out.includes(key)) out.push(key);
    };
    (Array.isArray(room.participants) ? room.participants : []).forEach(push);
    if (!out.length) {
      for (const it of room.items) {
        push(it.source);
        push(it.prev_speaker);
      }
    }
    return out;
  }

  function participantLabel(source) {
    return SPEAKERS[source] ? SPEAKERS[source].label : String(source);
  }

  // --- 회의 요약(핵심 결론 + AI별 담당 업무) ---
  const CONCLUSION_HINTS = ["결론", "정리하면", "최종", "따라서", "그래서", "핵심", "우선", "먼저", "요약", "정리해"];
  const ACTION_HINTS = [
    "실행",
    "적용",
    "진행",
    "확인",
    "정리",
    "이동",
    "공유",
    "업로드",
    "다운로드",
    "설치",
    "검증",
    "테스트",
    "제안",
    "담당",
    "맡",
    "처리",
    "준비",
    "체크",
    "삭제",
    "백업",
    "설정",
    "스크립트",
    "자동화",
    "측정",
    "비교",
    "전환",
    "작성",
    "발송",
    "예약",
    "추출",
    "분리",
    "정리하기"
  ];

  function cleanReplyText(text) {
    return (text || "")
      .replace(/^\[[^\]]*\d+\/\d+\]\s*/u, "")
      .replace(/[*_`#]+/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function sentencesOf(text) {
    // lookbehind 없는 문장 나누기 (구형 사파리에서도 문법 오류가 나지 않도록)
    const out = [];
    for (const chunk of cleanReplyText(text).split(/\s\|\s/u)) {
      const pieces = chunk.split(/([.!?。！？])\s+/u);
      let buf = "";
      for (const piece of pieces) {
        buf += piece;
        if (/^[.!?。！？]$/u.test(piece)) {
          out.push(buf);
          buf = "";
        }
      }
      if (buf.trim()) out.push(buf);
    }
    return out
      .map((s) => s.replace(/^[\s\-•*·>]+/u, "").trim())
      .filter((s) => s.length > 6);
  }

  function trimTo(text, max) {
    const s = (text || "").trim();
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const space = cut.lastIndexOf(" ");
    return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
  }

  // 실행안으로 보기 좋은 문장을 고른다 (실행 동사·적당한 길이에 가중치)
  function scoreSentence(sentence) {
    let score = 0;
    if (ACTION_HINTS.some((h) => sentence.includes(h))) score += 2;
    if (sentence.length >= 30 && sentence.length <= 200) score += 2;
    else if (sentence.length < 18) score -= 2;
    if (sentence.length < 30 && /(입니다|했습니다|합니다)\.?$/u.test(sentence)) score -= 1;
    if (sentence.startsWith("[") || sentence.startsWith("(")) score -= 1;
    return score;
  }

  function pickTaskSentence(sentences) {
    let best = sentences[0] || "";
    let bestScore = -Infinity;
    sentences.forEach((sentence, index) => {
      const score = scoreSentence(sentence) - index * 0.001;
      if (score > bestScore) {
        bestScore = score;
        best = sentence;
      }
    });
    return best;
  }

  // 답변 원문에서 핵심 결론 1~2문장과 발언자별 실행안을 추려낸다 (규칙 기반)
  function buildMeetingSummary(room) {
    const done = room.items.filter(
      (it) => it.status === "done" && cleanReplyText(it.reply).length > 0
    );
    if (!done.length) return null;

    const last = done[done.length - 1];
    const lastSents = sentencesOf(last.reply);
    const hinted = lastSents.filter((s) => CONCLUSION_HINTS.some((h) => s.includes(h)));
    let pick = "";
    let pickScore = -1;
    for (const sentence of hinted) {
      const fits = sentence.length >= 40 && sentence.length <= 230 ? sentence.length : 0;
      if (fits > pickScore) {
        pickScore = fits;
        pick = sentence;
      }
    }
    if (!pick) pick = lastSents[0] || "";

    let conclusion = pick;
    const nextIdx = lastSents.indexOf(pick) + 1;
    const second = lastSents[nextIdx];
    if (pick && second && pick.length + second.length <= 230) {
      conclusion = `${pick} ${second}`;
    }
    conclusion = trimTo(conclusion, 260);

    const latestBySource = new Map();
    for (const it of done) latestBySource.set(it.source, it);
    const tasks = [];
    for (const [src, it] of latestBySource) {
      const sents = sentencesOf(it.reply);
      if (!sents.length) continue;
      tasks.push({ source: src, text: trimTo(pickTaskSentence(sents), 150) });
    }

    return {
      conclusion,
      tasks,
      doneCount: done.length,
      total: room.items.reduce((m, it) => Math.max(m, Number(it.turn_index || 1)), 1),
      maxTurns: room.maxTurns,
      running: room.items.some((it) => it.status === "pending")
    };
  }

  function renderSummary(room) {
    const box = $("room-summary");
    const summary = room && room.kind === "meeting" ? buildMeetingSummary(room) : null;
    box.innerHTML = "";
    if (!summary) {
      box.hidden = true;
      return;
    }
    box.hidden = false;

    const head = document.createElement("div");
    head.className = "summary-head";
    const title = document.createElement("span");
    title.className = "summary-title";
    title.textContent = "🤝 회의 요약";

    const state = document.createElement("span");
    state.className = `badge ${summary.running ? "pending" : "done"}`;
    state.textContent = summary.running
      ? `진행 중 ${summary.total}/${summary.maxTurns}`
      : `완료 ${summary.maxTurns}/${summary.maxTurns}`;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "summary-toggle";
    toggle.textContent = summaryOpen ? "접기 ▲" : "펼치기 ▼";
    toggle.setAttribute("aria-expanded", String(summaryOpen));
    toggle.addEventListener("click", () => {
      summaryOpen = !summaryOpen;
      sessionStorage.setItem(SUMMARY_OPEN_KEY, summaryOpen ? "1" : "0");
      renderSummary(roomById(activeRoomId));
    });

    head.appendChild(title);
    head.appendChild(state);

    // 이 방에 실제로 들어와 있는 AI — 배지 바로 옆에 작게 붙인다.
    const participants = roomParticipants(room);
    if (participants.length) {
      const names = participants.map(participantLabel);
      const people = document.createElement("span");
      people.className = "summary-participants";
      people.title = `회의 참여자: ${names.join(", ")}`;

      const pLabel = document.createElement("span");
      pLabel.className = "summary-participants-label";
      pLabel.textContent = "참여:";
      people.appendChild(pLabel);
      people.appendChild(document.createTextNode(" "));

      participants.forEach((src, index) => {
        if (index) people.appendChild(document.createTextNode(" · "));
        const name = document.createElement("span");
        name.className = `summary-name ${speaker(src).who}`;
        name.textContent = names[index];
        people.appendChild(name);
      });
      head.appendChild(people);
    }

    head.appendChild(toggle);
    box.appendChild(head);

    if (!summaryOpen) return;

    const body = document.createElement("div");
    body.className = "summary-body";

    if (summary.conclusion) {
      const cLabel = document.createElement("div");
      cLabel.className = "summary-label";
      cLabel.textContent = "📌 핵심 결론";
      const cText = document.createElement("p");
      cText.className = "summary-conclusion";
      cText.textContent = summary.conclusion;
      body.appendChild(cLabel);
      body.appendChild(cText);
    }

    if (summary.tasks.length) {
      const tLabel = document.createElement("div");
      tLabel.className = "summary-label";
      tLabel.textContent = "🤖 AI별 담당 업무";
      body.appendChild(tLabel);

      const list = document.createElement("ul");
      list.className = "summary-tasks";
      for (const task of summary.tasks) {
        const sp = speaker(task.source);
        const li = document.createElement("li");
        li.className = "summary-task";

        const avatar = document.createElement("span");
        avatar.className = `summary-avatar ${sp.who}`;
        avatar.textContent = sp.avatar;

        const name = document.createElement("span");
        name.className = `summary-name ${sp.who}`;
        name.textContent = sp.label;

        const text = document.createElement("span");
        text.className = "summary-task-text";
        text.textContent = task.text;

        li.appendChild(avatar);
        li.appendChild(name);
        li.appendChild(text);
        list.appendChild(li);
      }
      body.appendChild(list);
    }

    const note = document.createElement("div");
    note.className = "summary-note";
    note.textContent = "각 AI 답변에서 자동으로 추려낸 요약이에요.";
    body.appendChild(note);

    box.appendChild(body);
  }

  function sectionLabel(text) {
    const el = document.createElement("div");
    el.className = "rooms-section";
    el.textContent = text;
    return el;
  }

  function roomListButton(room) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `room-item${room.id === activeRoomId ? " active" : ""}`;
    btn.dataset.roomId = room.id;
    if (room.id === activeRoomId) btn.setAttribute("aria-current", "true");
    const title = document.createElement("span");
    title.className = "room-item-title";
    title.textContent = `${room.kind === "legacy" ? "📌" : "🤝"} ${room.title}`;

    const meta = document.createElement("span");
    meta.className = "room-item-meta";
    const badge = document.createElement("span");
    badge.className = `badge ${room.status}`;
    badge.textContent = room.statusText;
    const info = document.createElement("span");
    info.textContent = room.info;
    const time = document.createElement("span");
    time.className = "room-item-time";
    time.textContent = room.timeText;
    meta.appendChild(badge);
    meta.appendChild(info);
    meta.appendChild(time);

    btn.appendChild(title);
    btn.appendChild(meta);
    btn.addEventListener("click", () => selectRoom(room.id));
    return btn;
  }

  // 방 버튼 + 숨기기/복원 버튼을 한 줄에 묶는다 (버튼 안에 버튼을 넣을 수 없다)
  function roomRow(room, isHidden = false) {
    const row = document.createElement("div");
    row.className = "room-row";
    row.appendChild(roomListButton(room));

    const action = document.createElement("button");
    action.type = "button";
    action.className = `room-action${isHidden ? " restore" : ""}`;
    action.title = isHidden ? "목록에 다시 보이기" : "목록에서 숨기기 (이 브라우저에만 저장돼요)";
    action.setAttribute("aria-label", action.title);
    action.textContent = isHidden ? "↺" : "🗑";
    action.addEventListener("click", (event) => {
      event.stopPropagation();
      if (isHidden) unhideRoom(room.id);
      else hideRoom(room.id);
    });
    row.appendChild(action);
    return row;
  }

  function hideRoom(id) {
    hiddenRoomIds.add(id);
    saveHiddenRooms();
    if (activeRoomId === id) {
      const nextVisible = buildRooms(feedItems).filter((r) => !r.hidden);
      activeRoomId = nextVisible.length ? nextVisible[0].id : NEW_ROOM;
      forceScroll = true;
      sessionStorage.setItem(ACTIVE_ROOM_KEY, activeRoomId);
    }
    renderRoomsAndFeed();
  }

  function unhideRoom(id) {
    hiddenRoomIds.delete(id);
    saveHiddenRooms();
    renderRoomsAndFeed();
  }

  function hiddenRoomsToggle() {
    const hiddenCount = currentRooms.filter((r) => r.hidden).length;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rooms-hidden-toggle";
    btn.setAttribute("aria-pressed", String(showHiddenRooms));
    btn.textContent = showHiddenRooms
      ? "↩ 숨긴 회의 닫기"
      : `🗂 숨긴 회의 ${hiddenCount}개 보기`;
    btn.addEventListener("click", () => {
      showHiddenRooms = !showHiddenRooms;
      renderRoomList(currentRooms);
    });
    return btn;
  }

  function renderRoomList(rooms) {
    const listEl = $("rooms-list");
    const prevScroll = listEl.scrollTop;
    listEl.innerHTML = "";

    // 1) 새 회의
    const newEntry = document.createElement("button");
    newEntry.type = "button";
    newEntry.className = `room-item room-new${activeRoomId === NEW_ROOM ? " active" : ""}`;
    newEntry.addEventListener("click", startNewMeeting);
    const newTitle = document.createElement("span");
    newTitle.className = "room-item-title";
    newTitle.textContent = "➕ 새 회의";
    const newMeta = document.createElement("span");
    newMeta.className = "room-item-meta";
    newMeta.textContent = "새 안건으로 시작";
    newEntry.appendChild(newTitle);
    newEntry.appendChild(newMeta);
    listEl.appendChild(newEntry);

    // 2) 자동 회의방 (숨긴 방은 기본으로 목록에서 빼 둔다)
    const visibleRooms = rooms.filter((r) => !r.hidden);
    const hiddenRooms = rooms.filter((r) => r.hidden);
    const meetingRooms = visibleRooms.filter((r) => r.kind === "meeting");
    const legacyRooms = visibleRooms.filter((r) => r.kind === "legacy");

    listEl.appendChild(sectionLabel(`🤝 회의방 ${meetingRooms.length}`));
    if (!meetingRooms.length) {
      const hint = document.createElement("div");
      hint.className = "rooms-empty";
      hint.textContent = "아직 만든 회의방이 없어요. ‘+ 새 회의’로 시작해 보세요.";
      listEl.appendChild(hint);
    } else {
      meetingRooms.forEach((room) => listEl.appendChild(roomRow(room)));
    }

    // 3) meeting_id가 없는 구형 단건 메시지
    if (legacyRooms.length) {
      listEl.appendChild(sectionLabel("📌 기타 · 단건"));
      legacyRooms.forEach((room) => listEl.appendChild(roomRow(room)));
    }

    // 4) 숨긴 회의 (보관함) — 토글로 열어야 보인다
    if (hiddenRooms.length) {
      listEl.appendChild(hiddenRoomsToggle());
      if (showHiddenRooms) {
        listEl.appendChild(sectionLabel(`🗂 숨긴 회의 ${hiddenRooms.length}`));
        hiddenRooms.forEach((room) => listEl.appendChild(roomRow(room, true)));
      }
    }

    listEl.scrollTop = prevScroll;
  }

  function createBubbleRow({ who, avatarText, senderName, text, timeText, turnBadge }) {
    const row = document.createElement("div");
    row.className = `msg-row ${who === "me" ? "me" : "agent"}`;

    const avatar = document.createElement("div");
    avatar.className = `avatar ${who}`;
    avatar.textContent = avatarText;

    const col = document.createElement("div");
    col.className = "msg-col";

    const senderLine = document.createElement("div");
    senderLine.className = "sender-line";
    const nameSpan = document.createElement("span");
    nameSpan.className = `sender-name ${who}`;
    nameSpan.textContent = senderName;
    senderLine.appendChild(nameSpan);

    if (turnBadge) {
      const b = document.createElement("span");
      b.className = "badge turn";
      b.textContent = turnBadge;
      senderLine.appendChild(b);
    }
    if (timeText) {
      const t = document.createElement("span");
      t.textContent = timeText;
      senderLine.appendChild(t);
    }

    const bubble = document.createElement("div");
    bubble.className = `bubble ${who}`;
    bubble.textContent = text;

    col.appendChild(senderLine);
    col.appendChild(bubble);

    if (who === "me") {
      row.appendChild(col);
      row.appendChild(avatar);
    } else {
      row.appendChild(avatar);
      row.appendChild(col);
    }
    return row;
  }

  function appendFeedItem(feedEl, it) {
    const isMeeting = Boolean(it.meeting_id);
    const turnBadge = isMeeting ? `회의 ${it.turn_index}/${it.max_turns}` : "";
    const sp = speaker(it.source);

    const hasPrompt = Boolean(it.message && it.message.trim());
    if (isMeeting && Number(it.turn_index) >= 2) {
      const pillRow = document.createElement("div");
      pillRow.className = "relay-pill-row";
      const pill = document.createElement("span");
      pill.className = "relay-pill";
      pill.textContent = `🤝 회의 ${it.turn_index}/${it.max_turns} · ${sp.label}에게 전달 중`;
      pillRow.appendChild(pill);
      feedEl.appendChild(pillRow);
    } else if (!isMeeting && !hasPrompt) {
      // 참가자가 스스로 방에 남긴 말(/api/muse-chat/say): 묻는 말 없이 발화만 보여요.
      // (아래 발화 버블이 그대로 그려집니다)
    } else {
      const text = isMeeting ? stripFirstTurnPrefix(it.message) : it.message;
      let initiatorLabel = "나";
      if (it.initiated_by && String(it.initiated_by).trim()) {
        const rawInit = String(it.initiated_by).trim();
        const initSp = speaker(rawInit);
        const display =
          rawInit === "pickle"
            ? "피클"
            : initSp && initSp.label !== rawInit
            ? initSp.label
            : rawInit;
        initiatorLabel = `나(${display})`;
      }
      feedEl.appendChild(
        createBubbleRow({
          who: "me",
          avatarText: "나",
          senderName: initiatorLabel,
          text,
          timeText: formatTime(it.created_at),
          turnBadge
        })
      );
    }

    if (it.status === "done" && it.reply) {
      feedEl.appendChild(
        createBubbleRow({
          who: sp.who,
          avatarText: sp.avatar,
          senderName: sp.label,
          text: it.reply,
          timeText: formatTime(it.replied_at),
          turnBadge
        })
      );
    } else if (it.status === "failed") {
      const failRow = document.createElement("div");
      failRow.className = "relay-pill-row";
      const failPill = document.createElement("span");
      failPill.className = "relay-pill failed";
      failPill.textContent = `⚠️ ${sp.label} 응답 실패 · ${it.error || "사유 미상"}`;
      failRow.appendChild(failPill);
      feedEl.appendChild(failRow);
    }
  }

  // 피드가 안쪽으로 스크롤되면(데스크톱·긴 회의) 피드 기준으로, 아니면 모바일처럼
  // 페이지가 스크롤되니 화면 기준으로 "맨 아래를 보고 있는지"를 판단한다.
  function feedScrolls(feedEl) {
    return feedEl.scrollHeight > feedEl.clientHeight + 4;
  }

  function isNearBottom(feedEl) {
    if (feedScrolls(feedEl)) {
      return feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 90;
    }
    const docGap = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
    return docGap < 140;
  }

  function scrollToLatest(feedEl) {
    if (feedScrolls(feedEl)) {
      feedEl.scrollTop = feedEl.scrollHeight;
      return;
    }
    const rect = feedEl.getBoundingClientRect();
    const target = window.scrollY + rect.bottom - window.innerHeight + 16;
    if (target > window.scrollY) window.scrollTo(0, target);
  }

  function renderActiveRoom() {
    const feedEl = $("chat-feed");
    const prevTop = feedEl.scrollTop;
    const wasNearBottom = isNearBottom(feedEl);

    feedEl.innerHTML = "";
    const room = roomById(activeRoomId);

    if (!room) {
      const blank = document.createElement("div");
      blank.className = "room-blank";
      const icon = document.createElement("div");
      icon.className = "room-blank-icon";
      icon.textContent = "✨";
      const title = document.createElement("p");
      title.className = "room-blank-title";
      title.textContent = "새 회의를 시작해요";
      const desc = document.createElement("p");
      desc.className = "room-blank-desc";
      desc.textContent =
        "아래에 안건이나 질문을 입력하면 이 자리에 새 회의방이 열리고, 그 회의 답변만 보여요.";
      blank.appendChild(icon);
      blank.appendChild(title);
      blank.appendChild(desc);
      feedEl.appendChild(blank);
    } else {
      const visible = room.items.filter((it) => !hiddenFeedIds.has(it.id));
      if (!visible.length) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent =
          room.kind === "legacy" ? "보여줄 단건 메시지가 없어요." : "이 회의방에 보이는 메시지가 없어요.";
        feedEl.appendChild(empty);
      } else {
        visible.forEach((it) => appendFeedItem(feedEl, it));
      }
    }

    if (forceScroll || wasNearBottom) {
      scrollToLatest(feedEl);
    } else {
      feedEl.scrollTop = prevTop;
    }
    forceScroll = false;
  }

  function updateRoomChrome() {
    const room = roomById(activeRoomId);
    const title = room ? room.title : "새 회의";
    $("room-current-title").textContent = title;
    $("room-mobile-title").textContent = title;

    const hasPending = room ? room.items.some((it) => it.status === "pending") : false;
    $("room-status").textContent = hasPending
      ? "다음 답변을 기다려요"
      : `동기화 완료 (${formatTime(new Date().toISOString())})`;

    const canClear = Boolean(room && room.items.length);
    $("room-clear-btn").hidden = !canClear;
  }

  function renderRoomsAndFeed() {
    currentRooms = buildRooms(feedItems);

    if (!roomPickedOnce) {
      if (!feedLoaded) {
        // 첫 동기화 전에는 자리만 잡아 둔다. 방 선택은 피드가 온 뒤에 한 번만 한다.
        activeRoomId = NEW_ROOM;
      } else {
        roomPickedOnce = true;
        let saved = null;
        try {
          saved = sessionStorage.getItem(ACTIVE_ROOM_KEY);
        } catch {
          saved = null;
        }
        if (saved && currentRooms.some((r) => r.id === saved)) {
          activeRoomId = saved;
          forceScroll = true;
        } else if (currentRooms.length) {
          activeRoomId = currentRooms[0].id;
          forceScroll = true;
        } else {
          activeRoomId = NEW_ROOM;
        }
      }
    } else if (activeRoomId !== NEW_ROOM && !roomById(activeRoomId)) {
      // 방이 사라졌어요 (릴레이 초기화·보관 한도 초과 등) → 가장 최근 방으로
      activeRoomId = currentRooms.length ? currentRooms[0].id : NEW_ROOM;
      forceScroll = true;
      sessionStorage.setItem(ACTIVE_ROOM_KEY, activeRoomId);
    }

    renderRoomList(currentRooms);
    renderActiveRoom();
    renderSummary(roomById(activeRoomId));
    updateRoomChrome();
  }

  async function loadRoomFeed() {
    if (!getToken()) return;
    try {
      const data = await apiFetch("/api/agent-chat/feed");
      feedItems = data.items || [];
      feedLoaded = true;
      renderRoomsAndFeed();
    } catch (err) {
      if (err.message !== "Unauthorized") {
        $("room-status").textContent = "동기화 중 오류가 발생했어요";
      }
    }
  }

  function selectRoom(id) {
    activeRoomId = id;
    forceScroll = true;
    sessionStorage.setItem(ACTIVE_ROOM_KEY, id);
    closeRoomsDrawer();
    renderRoomsAndFeed();
  }

  function startNewMeeting() {
    activeRoomId = NEW_ROOM;
    sessionStorage.setItem(ACTIVE_ROOM_KEY, NEW_ROOM);
    closeRoomsDrawer();
    renderRoomsAndFeed();
    const input = $("room-input");
    if (input) input.focus();
  }

  function openRoomsDrawer() {
    $("rooms-panel").classList.add("open");
    $("rooms-scrim").hidden = false;
    $("rooms-toggle-btn").setAttribute("aria-expanded", "true");
  }

  function closeRoomsDrawer() {
    $("rooms-panel").classList.remove("open");
    $("rooms-scrim").hidden = true;
    $("rooms-toggle-btn").setAttribute("aria-expanded", "false");
  }

  function syncModeUI() {
    sessionStorage.setItem(MODE_KEY, roomMode);
    sessionStorage.setItem(TURNS_KEY, String(meetingTurns));
    sessionStorage.setItem(PARTICIPANTS_KEY, JSON.stringify(selectedParticipants));

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === roomMode);
    });
    document.querySelectorAll(".turn-pill").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.turns) === meetingTurns);
    });
    document.querySelectorAll("#participant-pills .pill").forEach((btn) => {
      btn.classList.toggle("active", selectedParticipants.includes(btn.dataset.source));
    });

    const isMeeting = roomMode === "meeting";
    $("turn-pills").hidden = !isMeeting;
    $("participant-row").hidden = !isMeeting;

    if (!isMeeting) {
      $("mode-helper").textContent = "메타 뮤즈에게 1회 질문을 보냅니다.";
      $("room-input").placeholder = "질문을 입력하세요...";
      return;
    }

    const names = selectedParticipants.map((s) => speakerLabel(s));
    const botNames = selectedParticipants
      .filter((s) => BOT_SOURCES.includes(s))
      .map((s) => speakerLabel(s));
    const hasMuse = selectedParticipants.includes("agent-room");
    const hasPickle = selectedParticipants.includes("pickle");
    const hasCodex = selectedParticipants.includes("codex");
    const hasClaudeCode = selectedParticipants.includes("claude-code");
    const hasNaverBird = selectedParticipants.includes("naver-bird");

    let helper = `${names.join(" → ")} 순서로 ${meetingTurns}턴 자동 회의를 진행해요.`;
    // 뮤즈·피클AI·Codex·Claude Code·네이버 버드는 서버가 부르지 않고 각자 확인해서 답하는 참가자예요.
    const waiting = [];
    if (hasMuse) waiting.push("메타 뮤즈");
    if (hasPickle) waiting.push("피클AI(5분마다 확인)");
    if (hasCodex) waiting.push("Codex(직접 확인)");
    if (hasClaudeCode) waiting.push("Claude Code(직접 확인)");
    if (hasNaverBird) waiting.push("네이버 버드(직접 확인)");
    if (!waiting.length) {
      helper += " 서버가 끝까지 알아서 돌려요.";
    } else {
      helper += ` ${waiting.join("·")} 차례만 답을 기다려요.`;
    }
    if (botNames.length) {
      const lastBot = botNames[botNames.length - 1];
      helper += ` ${botNames.join("·")}${eunNeun(lastBot)} 서버가 직접 불러요.`;
    }
    $("mode-helper").textContent = helper;
    $("room-input").placeholder = `자동 회의 주제를 입력하세요 (${meetingTurns}턴 진행)...`;
  }

  function startPolling() {
    stopPolling();
    directTimer = setInterval(loadDirectReplies, 25000);
    roomTimer = setInterval(loadRoomFeed, 28000);
  }

  function stopPolling() {
    if (directTimer) clearInterval(directTimer);
    if (roomTimer) clearInterval(roomTimer);
    if (quickTimer) clearInterval(quickTimer);
    directTimer = null;
    roomTimer = null;
    quickTimer = null;
  }

  // Bot turns land within seconds; poll quickly for a while right after sending.
  function quickPoll() {
    if (quickTimer) clearInterval(quickTimer);
    let ticks = 0;
    quickTimer = setInterval(() => {
      ticks += 1;
      loadRoomFeed();
      loadDirectReplies();
      if (ticks >= 45) {
        clearInterval(quickTimer);
        quickTimer = null;
      }
    }, 3000);
  }

  function showDashboard(user) {
    $("login-gate").hidden = true;
    $("dashboard").hidden = false;
    $("user-email").textContent = user?.email || "";
    syncModeUI();
    renderRoomsAndFeed();
    loadDirectReplies();
    loadRoomFeed();
    startPolling();
  }

  async function handleGoogleCredential(response) {
    try {
      const res = await fetch(`${BASE}/api/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_token: response.credential })
      });
      if (!res.ok) {
        const msg = res.status === 403 ? "접근 권한이 없는 계정이에요." : "로그인에 실패했어요.";
        clearSessionAndShowLogin(msg);
        return;
      }
      const data = await res.json();
      sessionStorage.setItem(TOKEN_KEY, data.token);
      sessionStorage.setItem(USER_KEY, JSON.stringify(data.user || {}));
      showDashboard(data.user);
    } catch {
      clearSessionAndShowLogin("서버 연결에 실패했어요.");
    }
  }

  function initGoogleButton() {
    if (!window.google?.accounts?.id) {
      setTimeout(initGoogleButton, 200);
      return;
    }
    window.google.accounts.id.initialize({
      client_id: cfg.GOOGLE_CLIENT_ID,
      callback: handleGoogleCredential
    });
    window.google.accounts.id.renderButton($("google-btn-wrap"), {
      theme: "outline",
      size: "large",
      width: 280
    });
  }

  // Event wiring
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
      $("tab-direct").hidden = target !== "direct";
      $("tab-room").hidden = target !== "room";
      if (target === "direct") loadDirectReplies();
      else loadRoomFeed();
    });
  });

  document.querySelectorAll("#direct-targets .pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      directSource = btn.dataset.source;
      document.querySelectorAll("#direct-targets .pill").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  $("direct-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("direct-input");
    const message = input.value.trim();
    if (!message) return;
    await apiFetch("/api/muse-chat/send", {
      method: "POST",
      body: JSON.stringify({ message, source: directSource, meeting_turns: 1 })
    });
    input.value = "";
    await loadDirectReplies();
    if (BOT_SOURCES.includes(directSource)) quickPoll();
  });

  $("direct-refresh-btn").addEventListener("click", loadDirectReplies);

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      roomMode = btn.dataset.mode;
      syncModeUI();
    });
  });

  document.querySelectorAll(".turn-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      meetingTurns = Number(btn.dataset.turns);
      syncModeUI();
    });
  });

  document.querySelectorAll("#participant-pills .pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const src = btn.dataset.source;
      if (selectedParticipants.includes(src)) {
        if (selectedParticipants.length === 1) return; // keep at least one participant
        selectedParticipants = selectedParticipants.filter((s) => s !== src);
      } else {
        // Re-add in the fixed pill order so the meeting order stays readable.
        selectedParticipants = PARTICIPANT_ORDER.filter(
          (s) => s === src || selectedParticipants.includes(s)
        );
      }
      syncModeUI();
    });
  });

  $("room-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("room-input");
    const message = input.value.trim();
    if (!message) return;
    const isMeeting = roomMode === "meeting";
    const body = {
      message,
      source: isMeeting ? selectedParticipants[0] : "agent-room",
      meeting_turns: isMeeting ? meetingTurns : 1
    };
    if (isMeeting) body.participants = selectedParticipants.slice();

    let created = null;
    try {
      const data = await apiFetch("/api/muse-chat/send", {
        method: "POST",
        body: JSON.stringify(body)
      });
      created = data?.item || null;
    } catch (err) {
      if (err.message !== "Unauthorized") {
        $("room-status").textContent = "전송하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
      }
      return;
    }

    input.value = "";
    // 새로 생긴 회의방으로 바로 이동한다. (meeting_id가 없는 1회 질문은 단건 방으로)
    if (created && created.meeting_id) {
      activeRoomId = created.meeting_id;
    } else if (created && created.id) {
      activeRoomId = LEGACY_ROOM;
    }
    sessionStorage.setItem(ACTIVE_ROOM_KEY, activeRoomId);
    forceScroll = true;
    await loadRoomFeed();
    if (isMeeting) quickPoll();
  });

  $("room-clear-btn").addEventListener("click", () => {
    const room = roomById(activeRoomId);
    if (!room) return;
    lastHiddenSnapshot = new Set(hiddenFeedIds);
    for (const it of room.items) hiddenFeedIds.add(it.id);
    $("room-restore-btn").hidden = false;
    renderRoomsAndFeed();
  });

  $("room-restore-btn").addEventListener("click", async () => {
    hiddenFeedIds = lastHiddenSnapshot ? new Set(lastHiddenSnapshot) : new Set();
    lastHiddenSnapshot = null;
    $("room-restore-btn").hidden = true;
    await loadRoomFeed();
  });

  // 회의방 목록 (모바일 드로어 · 데스크톱 사이드바)
  $("rooms-toggle-btn").addEventListener("click", () => {
    if ($("rooms-panel").classList.contains("open")) closeRoomsDrawer();
    else openRoomsDrawer();
  });
  $("rooms-close-btn").addEventListener("click", closeRoomsDrawer);
  $("rooms-scrim").addEventListener("click", closeRoomsDrawer);
  $("new-meeting-btn").addEventListener("click", startNewMeeting);
  $("new-meeting-btn-mobile").addEventListener("click", startNewMeeting);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeRoomsDrawer();
  });

  $("logout-btn").addEventListener("click", () => {
    clearSessionAndShowLogin("");
  });

  // Boot
  const savedToken = getToken();
  if (savedToken) {
    let savedUser = {};
    try {
      savedUser = JSON.parse(sessionStorage.getItem(USER_KEY) || "{}");
    } catch {}
    showDashboard(savedUser);
  } else {
    initGoogleButton();
  }
})();

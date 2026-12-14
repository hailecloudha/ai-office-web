(() => {
  const cfg = window.AI_OFFICE_CONFIG || {};
  const BASE = (cfg.RELAY_BASE_URL || "").replace(/\/+$/, "");

  const TOKEN_KEY = "ai_office_session_token";
  const USER_KEY = "ai_office_session_user";
  const MODE_KEY = "ai_office_room_mode";
  const TURNS_KEY = "ai_office_room_turns";
  const PARTICIPANTS_KEY = "ai_office_room_participants_v3";

  const SPEAKERS = {
    "agent-room": { label: "메타 뮤즈", who: "muse", avatar: "M" },
    "pickle": { label: "피클AI", who: "pickle", avatar: "ㅊ" },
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
    "gemini",
    "exaone",
    "manus",
    "claude",
    "grok",
    "gpt"
  ];
  // A new meeting opens on the free line-up: pickle -> gemini -> exaone -> manus.
  // 클로드는 키 미발급, 그록·Dots는 유료 충전, 뮤즈는 승인형이라 기본은 꺼 둔다.
  const DEFAULT_PARTICIPANTS = ["pickle", "gemini", "exaone", "manus"];
  const BOT_SOURCES = ["gemini", "exaone", "manus", "claude", "grok", "gpt"];

  let directSource = "agent-room";
  let roomMode = sessionStorage.getItem(MODE_KEY) || "single";
  let meetingTurns = Number(sessionStorage.getItem(TURNS_KEY) || "6");
  if (![4, 6, 8, 10].includes(meetingTurns)) meetingTurns = 6;

  let selectedParticipants = loadParticipants();

  let hiddenFeedIds = new Set();
  let lastHiddenSnapshot = null;
  let directTimer = null;
  let roomTimer = null;
  let quickTimer = null;

  const $ = (id) => document.getElementById(id);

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

      renderDirectList(items.slice().reverse());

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

  // --- Tab 2: 에이전트 채팅방 ---
  async function loadRoomFeed() {
    if (!getToken()) return;
    try {
      const data = await apiFetch("/api/agent-chat/feed");
      const items = data.items || [];
      renderChatFeed(items);

      const hasPending = items.some((it) => it.status === "pending");
      $("room-status").textContent = hasPending
        ? "다음 답변을 기다려요"
        : `동기화 완료 (${formatTime(new Date().toISOString())})`;
    } catch (err) {
      if (err.message !== "Unauthorized") {
        $("room-status").textContent = "동기화 중 오류가 발생했어요";
      }
    }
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

  function renderChatFeed(items) {
    const feedEl = $("chat-feed");
    feedEl.innerHTML = "";

    const visible = items.filter((it) => !hiddenFeedIds.has(it.id));
    if (!visible.length) {
      feedEl.innerHTML = `<div class="empty-state">대화방이 비어 있어요.</div>`;
      return;
    }

    for (const it of visible) {
      const isMeeting = Boolean(it.meeting_id);
      const turnBadge = isMeeting ? `회의 ${it.turn_index}/${it.max_turns}` : "";
      const sp = speaker(it.source);

      if (isMeeting && it.turn_index >= 2) {
        const pillRow = document.createElement("div");
        pillRow.className = "relay-pill-row";
        const pill = document.createElement("span");
        pill.className = "relay-pill";
        pill.textContent = `🤝 회의 ${it.turn_index}/${it.max_turns} · ${sp.label}에게 전달 중`;
        pillRow.appendChild(pill);
        feedEl.appendChild(pillRow);
      } else {
        const text = isMeeting ? stripFirstTurnPrefix(it.message) : it.message;
        feedEl.appendChild(
          createBubbleRow({
            who: "me",
            avatarText: "나",
            senderName: "나",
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

    feedEl.scrollTop = feedEl.scrollHeight;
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

    let helper = `${names.join(" → ")} 순서로 ${meetingTurns}턴 자동 회의를 진행해요.`;
    if (!hasMuse && !hasPickle) {
      helper += " 서버가 끝까지 알아서 돌려요.";
    } else if (!hasMuse) {
      helper += " 메타 뮤즈 없이 전자동으로 돌아가고, 피클AI 차례만 피클이 5분마다 확인해서 답해요.";
    } else if (hasPickle) {
      helper += " 뮤즈·피클AI 차례만 답을 기다려요.";
    } else {
      helper += " 뮤즈 차례만 답을 기다려요.";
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
      if (ticks >= 15) {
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
    await apiFetch("/api/muse-chat/send", {
      method: "POST",
      body: JSON.stringify(body)
    });
    input.value = "";
    await loadRoomFeed();
    if (isMeeting) quickPoll();
  });

  $("room-clear-btn").addEventListener("click", async () => {
    const data = await apiFetch("/api/agent-chat/feed");
    lastHiddenSnapshot = new Set(hiddenFeedIds);
    for (const it of data.items || []) {
      hiddenFeedIds.add(it.id);
    }
    $("room-restore-btn").hidden = false;
    renderChatFeed(data.items || []);
  });

  $("room-restore-btn").addEventListener("click", async () => {
    hiddenFeedIds = lastHiddenSnapshot ? new Set(lastHiddenSnapshot) : new Set();
    lastHiddenSnapshot = null;
    $("room-restore-btn").hidden = true;
    await loadRoomFeed();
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

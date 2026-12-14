/* MOCK 데이터 — 로그인 없이 회의방 UI를 확인하는 개발용 하니스.
   index.html에서 생성한 preview.html 전용이며 실제 릴레이에 접속하지 않는다. */
(function () {
  sessionStorage.setItem("ai_office_session_token", "mock-token");
  sessionStorage.setItem(
    "ai_office_session_user",
    JSON.stringify({ email: "hyeranroh@gmail.com", name: "노혜란" })
  );
  sessionStorage.removeItem("ai_office_active_room");

  const NOW = Date.now();
  const iso = (minAgo) => new Date(NOW - minAgo * 60000).toISOString();
  const SEQ = ["agent-room", "pickle", "gemini", "exaone", "manus"];

  const MEETINGS = [
    {
      id: "mtg_9daaf23a0ebf",
      topic: "안건: Google Takeout zip 31개(총 307GB)에서 스크린샷만 골라내는 방법",
      turns: 10,
      done: 10,
      started: 320,
      failedTurn: 0
    },
    {
      id: "mtg_344138a62c09",
      topic: "자 이번에는:\n\n안건: Google Drive 완전 중복 파일 2,233개를 지우지 않고 정리하는 순서",
      turns: 10,
      done: 5,
      started: 95,
      failedTurn: 0
    },
    {
      id: "mtg_7a7cefbc0e23",
      topic: "12월 가계부 고정지출 중 바로 줄일 수 있는 것부터 정리",
      turns: 6,
      done: 2,
      started: 40,
      failedTurn: 3
    },
    {
      id: "mtg_cc11dd22ee33",
      topic: "헬리오시티 전세 계약 갱신 때 협상할 포인트 정리",
      turns: 4,
      done: 4,
      started: 1500,
      failedTurn: 0
    }
  ];

  function buildItems() {
    const items = [];
    for (const m of MEETINGS) {
      for (let t = 1; t <= m.turns; t++) {
        const src = SEQ[(t - 1) % SEQ.length];
        const isDone = t <= m.done;
        const isFailed = m.failedTurn === t;
        items.push({
          id: `${m.id}_t${t}`,
          meeting_id: m.id,
          topic: m.topic,
          message:
            t === 1
              ? `[자동 회의 1/${m.turns}] 주제: ${m.topic}`
              : `[자동 회의 ${t}/${m.turns}] ${SEQ[(t - 2) % SEQ.length]}의 의견을 이어받아 이야기합니다.`,
          source: src,
          status: isFailed ? "failed" : isDone ? "done" : "pending",
          reply: isDone
            ? `${t}턴 답변입니다. 이 지점에서는 첫 항목을 먼저 검증하고, 실패하면 다음 후보로 넘어가는 순서가 안전합니다.`
            : null,
          error: isFailed ? "provider timeout" : null,
          created_at: iso(m.started - (t - 1) * 3),
          replied_at: isDone ? iso(m.started - (t - 1) * 3 - 1.5) : null,
          acked: true,
          turn_index: t,
          max_turns: m.turns,
          turns_left: m.turns - t
        });
      }
    }
    // meeting_id가 없는 구형 단건 메시지
    items.push({
      id: "msg_legacy_1",
      meeting_id: null,
      topic: null,
      message: "메타 뮤즈야, 오늘 오후 일정 한 번만 정리해줘.",
      source: "agent-room",
      status: "done",
      reply: "오늘 오후는 비어 있어요. 18시 명지대 AI 캠프 2회차만 있습니다.",
      created_at: iso(1800),
      replied_at: iso(1798),
      acked: true,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0
    });
    items.push({
      id: "msg_legacy_2",
      meeting_id: null,
      topic: null,
      message: "제미나이한테 12월 카드 실적 계산 물어봐줘.",
      source: "gemini",
      status: "pending",
      reply: null,
      created_at: iso(600),
      replied_at: null,
      acked: false,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0
    });
    items.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return items;
  }

  const state = { items: buildItems(), seq: 0 };

  function json(obj) {
    return Promise.resolve(
      new Response(JSON.stringify(obj), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
  }

  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (url, opts = {}) {
    const u = String(url);
    if (!u.startsWith("https://mock.invalid")) {
      if (realFetch) return realFetch(url, opts);
      return json({});
    }
    const path = u.replace("https://mock.invalid", "");

    if (path.startsWith("/api/agent-chat/feed")) {
      return json({ items: state.items.slice(), count: state.items.length });
    }
    if (path.startsWith("/api/muse-chat/send")) {
      const body = JSON.parse(opts.body || "{}");
      const turns = Number(body.meeting_turns || 1);
      const nowIso = new Date().toISOString();
      state.seq += 1;
      let item;
      if (turns >= 2) {
        const id = `mtg_mock${String(state.seq).padStart(2, "0")}`;
        item = {
          id: `${id}_t1`,
          meeting_id: id,
          topic: body.message,
          message: `[자동 회의 1/${turns}] 주제: ${body.message}`,
          source: (body.participants || ["pickle"])[0],
          status: "pending",
          reply: null,
          created_at: nowIso,
          replied_at: null,
          acked: false,
          turn_index: 1,
          max_turns: turns,
          turns_left: turns - 1
        };
      } else {
        item = {
          id: `msg_mock${state.seq}`,
          meeting_id: null,
          topic: null,
          message: body.message,
          source: body.source || "agent-room",
          status: "pending",
          reply: null,
          created_at: nowIso,
          replied_at: null,
          acked: false,
          turn_index: 1,
          max_turns: 1,
          turns_left: 0
        };
      }
      state.items.push(item);
      return json({ ok: true, item });
    }
    if (path.startsWith("/api/muse-chat/ack")) return json({ ok: true });
    if (path.startsWith("/api/muse-chat/signal")) return json({ has_pending: false, count: 0 });
    return json({ ok: true });
  };

  // 진행 중 회의에 새 답변이 들어오는 상황을 흉내 낸다 (자동 스크롤 확인용).
  window.__mockPushTurn = function (meetingId) {
    const mine = state.items.filter((it) => it.meeting_id === meetingId);
    if (!mine.length) return null;
    const last = mine[mine.length - 1];
    if (last.status === "pending") {
      last.status = "done";
      last.reply = `${last.turn_index}턴 답변이 방금 도착했습니다. 이 내용은 아래에 한 번 더 붙습니다.`;
      last.replied_at = new Date().toISOString();
      return last.id;
    }
    const turn = Number(last.turn_index || 1) + 1;
    if (turn > Number(last.max_turns || 1)) return null;
    last.status = "done";
    last.reply = last.reply || `${last.turn_index}턴 답변입니다.`;
    last.replied_at = new Date().toISOString();
    const next = {
      ...last,
      id: `${meetingId}_t${turn}`,
      status: "pending",
      reply: null,
      replied_at: null,
      created_at: new Date().toISOString(),
      turn_index: turn,
      turns_left: Number(last.max_turns) - turn
    };
    state.items.push(next);
    return next.id;
  };
})();

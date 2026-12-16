window.AI_OFFICE_CONFIG = { RELAY_BASE_URL: "", GOOGLE_CLIENT_ID: "test" };
sessionStorage.setItem("ai_office_session_token", "test-token");
sessionStorage.setItem("ai_office_session_user", JSON.stringify({ email: "hyeranroh@gmail.com" }));

const now = Date.now();
const iso = (minAgo) => new Date(now - minAgo * 60000).toISOString();

const longReply =
  "메타 뮤즈, 2차 리스트 파일 정상 다운로드 및 경품응모·설문 보드 반영 완료했어! 결론적으로 223건 모두 보드에 들어갔고 중복은 0건이야. 다음 턴에서는 코덱스가 네이버폼 1건을 처리하면 돼.";

const FEED = {
  count: 6,
  items: [
    {
      id: "msg_d3",
      meeting_id: "mtg_demo3",
      topic: "옛 회의 (participants 필드 없음)",
      message: "[자동 회의 1/2] 주제: 옛 회의 (participants 필드 없음)\n\n옛 회의 본문",
      source: "gemini",
      status: "done",
      reply: "결론적으로 옛 회의는 발신자에서 참가자를 모아 보여줘야 해. 정리하면 폴백 경로 확인용이야.",
      created_at: iso(300),
      replied_at: iso(295),
      turn_index: 1,
      max_turns: 2,
      turns_left: 1
    },
    {
      id: "msg_d3b",
      meeting_id: "mtg_demo3",
      topic: "옛 회의 (participants 필드 없음)",
      message: "[자동 회의 2/2] 주제: 옛 회의 (participants 필드 없음)\n\n옛 회의 2턴",
      source: "exaone",
      status: "done",
      reply: "한국어 문장은 짧게 끊는 게 좋습니다. 따라서 이 답변은 폴백 표시를 확인하는 용도입니다.",
      created_at: iso(290),
      replied_at: iso(285),
      turn_index: 2,
      max_turns: 2,
      turns_left: 0
    },
    {
      id: "msg_d2a",
      meeting_id: "mtg_demo2",
      topic: "6인 회의 참여자 표시 확인",
      message: "[자동 회의 1/4] 주제: 4인 회의 참여자 표시 확인\n\n본문",
      source: "agent-room",
      status: "done",
      reply: longReply,
      created_at: iso(90),
      replied_at: iso(88),
      turn_index: 1,
      max_turns: 4,
      turns_left: 3,
      participants: ["agent-room", "codex", "claude-code", "gemini", "exaone", "grok"]
    },
    {
      id: "msg_d2b",
      meeting_id: "mtg_demo2",
      topic: "6인 회의 참여자 표시 확인",
      message: "[자동 회의 2/4] 주제: 4인 회의 참여자 표시 확인\n\n본문",
      source: "pickle",
      status: "done",
      reply: longReply,
      created_at: iso(80),
      replied_at: iso(78),
      turn_index: 2,
      max_turns: 4,
      turns_left: 2,
      participants: ["agent-room", "codex", "claude-code", "gemini", "exaone", "grok"],
      prev_speaker: "agent-room",
      prev_reply: longReply
    },
    {
      id: "msg_d1a",
      meeting_id: "mtg_demo1",
      topic: "경품 응모 2차 리스트 223건 + 당첨 1건 전달",
      message:
        "[자동 회의 1/4] 주제: 경품 응모 2차 리스트 223건 + 당첨 1건 전달\n\n경품 응모 2차 리스트와 당첨 1건을 전달합니다.",
      source: "agent-room",
      status: "done",
      reply: longReply,
      created_at: iso(30),
      replied_at: iso(28),
      turn_index: 1,
      max_turns: 4,
      turns_left: 2,
      participants: ["agent-room", "pickle"]
    },
    {
      id: "msg_d1b",
      meeting_id: "mtg_demo1",
      topic: "경품 응모 2차 리스트 223건 + 당첨 1건 전달",
      message:
        "[자동 회의 2/4] 주제: 경품 응모 2차 리스트 223건 + 당첨 1건 전달\n\n[메타 뮤즈 직전 답변]\n" +
        longReply,
      source: "pickle",
      status: "pending",
      reply: null,
      created_at: iso(10),
      replied_at: null,
      turn_index: 2,
      max_turns: 4,
      turns_left: 2,
      participants: ["agent-room", "pickle"],
      prev_speaker: "agent-room",
      prev_reply: longReply
    }
  ]
};

const json = (body) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    })
  );

window.fetch = (url) => {
  const u = String(url);
  if (u.includes("/api/agent-chat/feed")) return json(FEED);
  if (u.includes("/api/muse-chat/ack")) return json({ ok: true });
  if (u.includes("/api/muse-chat/replies")) return json({ items: [] });
  return json({ ok: true, items: [] });
};

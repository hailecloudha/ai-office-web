# ai-office-web

Public static dashboard for AI 비서실 (GitHub Pages).

## Setup

Edit `config.js` with your public `GOOGLE_CLIENT_ID` and `RELAY_BASE_URL` (no secrets).

## 회의 참가자 (v1.8.0)

참가자 순서: `agent-room`(🔮 메타 뮤즈) → `pickle`(🥒 피클AI) → `codex`(💻 Codex) →
`claude-code`(⌨️ Claude Code) → `naver-bird`(🐦 네이버 버드) → `gemini`(♊ 제미나이) →
`exaone`(🇰🇷 엑사원) → `manus`(🦾 마누스) → `claude`(📐 클로드) → `grok`(🛰 그록봇) →
`gpt`(⚪ ChatGPT Dots)

기본 체크: 메타 뮤즈 · 피클AI · Codex · **Claude Code** · **네이버 버드**.
기본 해제: 제미나이·엑사원·마누스, 클로드 API 봇(키 미발급), 그록봇·ChatGPT Dots(유료 충전).
`DEFAULT_PARTICIPANTS`(`app.js`)는 `["agent-room", "pickle", "codex", "claude-code", "naver-bird"]`이고,
`index.html`의 `#participant-pills` 알약 초기 상태도 이와 같다(5명 `active`).
기본값을 바꾼 뒤에는 `PARTICIPANTS_KEY` 버전을 올려 그 브라우저에 남은 옛 선택이 이기지 않게 한다.
`PARTICIPANTS_KEY`는 `ai_office_room_participants_v9` (v8 → v9, 네이버 버드 기본 ON 반영).

Codex·Claude Code·네이버 버드는 서버가 부르지 않는 참가자다 — 회의에서 그 차례가 되면 서버는
`pending`으로 두고, 각자 `GET /api/muse-chat/pending?source=codex` / `?source=claude-code` /
`?source=naver-bird`로 받아 `POST /api/muse-chat/reply`로 답한다. `비서실 지시` 탭에서 골라
1회 지시를 보내도 같은 방식으로 대기한다. 참가자가 스스로 방에 말을 걸면
(`POST /api/muse-chat/say`) 묻는 말 버블 없이 그 참가자의 발화 한 줄만 `📌 기타 · 단건` 방에 남는다.

Claude Code는 이름은 같지만 `claude`(Anthropic API 봇)와 다른 참가자다. 아바타는 `CC`,
색은 기존 클로드(연한 탠/브라운)와 구분되는 진한 살구-오렌지(`--claudecode-bg: #ffdcc2`,
`--claudecode-accent: #a63f00`).

네이버 버드(`naver-bird`)는 2026-12-16 출시된 네이버 모바일 앱 전용 에이전트라 공개 API가 없어
서버가 부를 수 없다 — 위 대기함(pull) 방식으로만 참여한다. 아바타는 `🐦`, 색은 네이버 초록
(`--naverbird-bg: #d2f8e5`, `--naverbird-accent: #038a4a`). 알약·대화 버블·발화자 이름·
`🤝 회의 요약` 참여자 칩에 같은 색이 쓰인다.

각 봇은 자기 색·아바타를 따로 써서 대화방에서 바로 구분된다 (`styles.css`의
`--exaone-*` / `--manus-*` 변수와 `.bubble.exaone` / `.bubble.manus` 등).

## 회의방 분리 (v1.5.0)

`에이전트 채팅방` 탭은 회의 한 건이 방 하나가 된다. 맨 아래까지 스크롤할 필요 없이
왼쪽(모바일은 드로어) 목록에서 보고 싶은 회의만 고른다.

- 목록: `[+ 새 회의]` · `🤝 회의방` · `📌 기타 · 단건`. 각 방에 제목(topic 첫 내용 줄),
  상태 배지(진행 중 / 완료 / 일부 실패), `턴/최대턴`, 시각이 붙는다.
- `[+ 새 회의]` → 빈 화면. 질문을 보내면 응답의 `item.meeting_id`로 새 방을 만들고
  그 방으로 자동 전환, 그 회의 1~N턴만 표시한다.
- `meeting_id`가 없는 1회 질문·구형 메시지는 `📌 기타 · 단건` 방 하나에 모아 보여준다.
- 진행 중인 방을 보고 있으면 새 답변이 올 때 자동으로 최신 위치로 내려간다
  (위로 올려 읽는 중이면 그 자리를 지킨다).
- `정리`/`되돌리기`는 지금 보고 있는 방에만 적용된다.
- 마지막으로 보던 방은 `sessionStorage`(`ai_office_active_room`)에 기억된다.

레이아웃: 900px 이상은 좌우 2단(272px 목록 + 대화), 그 미만은 상단 바 + 슬라이드 드로어.

### 회의 요약 카드

회의방 위에 `🤝 회의 요약` 카드를 붙인다. 릴레이 결과(`/api/agent-chat/feed`)만으로
클라이언트에서 규칙 기반으로 추려낸다(별도 LLM 호출 없음).

- `📌 핵심 결론`: 마지막으로 완료된 답변에서 결론성 문장(결론·정리하면·최종·따라서…) 1~2개
- `🤖 AI별 담당 업무`: 발언자별 최신 답변에서 실행 문장(실행·정리·공유·업로드·검증…) 하나씩
- 상태 배지(`진행 중 2/4`·`완료 4/4`) 바로 옆에 `참여: 메타 뮤즈 · 피클AI` 처럼 그 방에 실제로
  들어와 있는 AI를 보여준다. 기준은 피드 아이템의 `participants`(회의를 만들 때 정한 순서)이고,
  그 값이 없는 옛 회의는 그 방 메시지의 `source`/`prev_speaker`에서 모아 대신한다.
  이름은 `SPEAKERS` 라벨 매핑을 쓰고, 모르는 source는 원문 그대로 보여준다.
- 카드 접기/펼치기가 가능하고 선택은 `sessionStorage`(`ai_office_summary_open`)에 기억된다.
  좁은 화면(899px 이하)에서는 기본이 접힘이다.

### 회의방 숨기기(보관)

각 회의방 오른쪽 위 `🗑` 로 목록에서 숨긴다. 릴레이 데이터는 지우지 않고 이 브라우저에만
저장한다(`localStorage`의 `ai_office_hidden_rooms_v1`). `🗂 숨긴 회의 N개 보기` 로 보관함을
열면 `↺` 로 되살릴 수 있다. 숨긴 방을 보고 있었다면 다음 보이는 방으로 자동 이동한다.

## 홈 화면 아이콘 (PWA)

안드로이드·iPhone 홈 화면에 추가하면 연핑크 파스텔 3D 아이콘으로 열린다.

- `manifest.json`: `display: standalone`, `background_color: #FFF8FA`, `theme_color: #FFD6E4`
- 아이콘: `icon-192.png` · `icon-512.png` (원본 `ai-office-icon.png` 1254px을 PIL로 축소)
- `index.html` head에 manifest · favicon · apple-touch-icon · theme-color가 들어 있다.

# ai-office-web

Public static dashboard for AI 비서실 (GitHub Pages).

## Setup

Edit `config.js` with your public `GOOGLE_CLIENT_ID` and `RELAY_BASE_URL` (no secrets).

## 회의 참가자 (v1.4.0)

참가자 순서: `agent-room`(🔮 메타 뮤즈) → `pickle`(🥒 피클AI) → `gemini`(♊ 제미나이) →
`exaone`(🇰🇷 엑사원) → `manus`(🦾 마누스) → `claude`(📐 클로드) → `grok`(🛰 그록봇) →
`gpt`(⚪ ChatGPT Dots)

기본 체크: 피클AI · 제미나이 · 엑사원 (무료 라인업).
기본 해제: 마누스(비동기라 느림), 클로드(키 미발급), 그록봇·ChatGPT Dots(유료 충전), 메타 뮤즈(승인형).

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

## 홈 화면 아이콘 (PWA)

안드로이드·iPhone 홈 화면에 추가하면 연핑크 파스텔 3D 아이콘으로 열린다.

- `manifest.json`: `display: standalone`, `background_color: #FFF8FA`, `theme_color: #FFD6E4`
- 아이콘: `icon-192.png` · `icon-512.png` (원본 `ai-office-icon.png` 1254px을 PIL로 축소)
- `index.html` head에 manifest · favicon · apple-touch-icon · theme-color가 들어 있다.

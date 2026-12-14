# ai-office-web

Public static dashboard for AI 비서실 (GitHub Pages).

## Setup

Edit `config.js` with your public `GOOGLE_CLIENT_ID` and `RELAY_BASE_URL` (no secrets).

## 회의 참가자 (v1.4.0)

참가자 순서: `agent-room`(🔮 메타 뮤즈) → `pickle`(🥒 피클AI) → `gemini`(♊ 제미나이) →
`exaone`(🇰🇷 엑사원) → `manus`(🦾 마누스) → `claude`(📐 클로드) → `grok`(🛰 그록봇) →
`gpt`(⚪ ChatGPT Dots)

기본 체크: 피클AI · 제미나이 · 엑사원 · 마누스 (무료 라인업).
기본 해제: 클로드(키 미발급), 그록봇·ChatGPT Dots(유료 충전), 메타 뮤즈(승인형).

각 봇은 자기 색·아바타를 따로 써서 대화방에서 바로 구분된다 (`styles.css`의
`--exaone-*` / `--manus-*` 변수와 `.bubble.exaone` / `.bubble.manus` 등).

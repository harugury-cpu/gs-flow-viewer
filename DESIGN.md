# Project Flow Viewer Design System

## 0. Research Log (greenfield only)

- 2026-08-07 1차 리디자인: Apple 스타일(다크 사이드바 + Action Blue) → "제도판/스키마틱 작업대"(웜 페이퍼 + 잉크 네이비 + 오렌지 + 모눈)로 교체.
- 2026-08-07 2차 리디자인(이 문서가 서술하는 최종 상태): 사용자가 `x-business-design-system.md`(business.x.com 분석 문서)를 보고 그 라이트 버전을 요청. 니어블랙 X Business 시스템을 오프화이트로 반전한 팔레트로 전면 교체.
- Lazyweb: `x-business-design-system.md` — 사용자가 직접 지정한 참조 문서. 컬러·타이포·pill 버튼·보더 구획 원칙을 그대로 채택하고 라이트 팔레트로 반전했다.
- Imagen drafts: 생략. 다이어그램 자체가 핵심 콘텐츠이고 bitmap visual이 필요 없음.

## 1. Atmosphere & Identity

배경색을 거의 바꾸지 않고, 섹션은 카드 박스 대신 얇은 `border-top` 라인으로만 구분한다. 컬러는 최소화하고(중립 오프화이트 + 텍스트 투명도 계층 + 액센트 하나), 버튼·칩은 완전한 pill로 통일한다. 타이포는 하나의 산세리프 패밀리, 좁은 웨이트 범위(400~580), 작은 본문(13px)으로 정보 밀도를 낮춘다.

시그니처는 두 층입니다.
1. 셸 액센트는 X Blue 계열 하나(`--accent` `#1d7bd6`)로 절제
2. **프로젝트별 분류**는 선택적 full-palette 칩/노드 색으로 구분 — 셸 팔레트 교체와 무관하게 유지

## 1.1 Optional filter identity colors

| Setting | Role | Notes |
|------|------|------|
| `filters.items` | 분류별 색·표시명 | 없으면 필터 UI 숨김 |
| `filters.aliases` | 다이어그램 노드와 분류 연결 | 선택 사항 |
| `filters.fileMap` | 파일과 분류 연결 | 선택 사항 |
| `featured` | 주요 실행 진입점 강조 | 프로젝트별 의미 설정 |

사이드바 그룹은 상세 섹션의 상대 경로에서 자동 발견한다. `preferredGroups`는 표시 순서만 조정하며 허용 목록으로 사용하지 않는다.

## 2. Color

### Palette

| Role | Token | Value | Usage |
|------|------|------|------|
| Background/primary | `--bg-primary` | `#fbfbfc` | 페이지 전체 배경(사이드바·본문 공용) |
| Background/secondary | `--bg-secondary` | `#f1f1f3` | 카드형 표면(meta-summary, chip-list--lg, 다이어그램 뷰포트) |
| Background/tertiary | `--bg-tertiary` | `#e9e9ec` | 예약 — 추가 단계 표면 필요 시 |
| Text/primary | `--fg-primary` | `#0d0d0f` | 제목·본문 |
| Text/muted | `--fg-muted` | `rgba(13,13,15,.62)` | 보조 텍스트 |
| Text/dim | `--fg-dim` | `rgba(13,13,15,.4)` | 라벨·캡션·메타 |
| Border | `--border` | `rgba(13,13,15,.1)` | 섹션 구분선, 기본 보더 |
| Border/strong | `--border-strong` | `rgba(13,13,15,.16)` | hover·active 보더 |
| Accent | `--accent` | `#1d7bd6` | CTA, 링크, 선택 상태 |
| Accent/soft | `--accent-soft` | `rgba(29,123,214,.1)` | 배경 틴트, 웹훅 배지 |
| Status/success | `--success` | `#00875a` | 데이터 로드 상태 점 |
| Status/error | `--danger` | `#d1223b` | 로드·렌더 오류 |

### Rules

- 배경색을 거의 바꾸지 않는다 — 사이드바와 본문은 동일한 `--bg-primary`이고, 오직 `border-right` 한 줄로만 구분한다.
- 섹션 구분은 배경 대비가 아니라 `border-top` 라인으로 한다. 다이어그램 패널·관련 분류 섹션 모두 카드 박스 대신 라인 구획을 쓴다.
- 텍스트 계층은 투명도 3단(100% / 62% / 40%)으로만 표현한다.
- 선택 분류 팔레트는 셸 액센트와 별개로 full-palette 유지.
- pill(`--radius-pill`, 완전 라운드)이 버튼·칩의 기본형이다.

## 3. Typography

### Scale

| Level | Size | Weight | Usage |
|------|------|------|------|
| Diagram title | `clamp(24px, 2.6vw, 32px)` | 500 | 파일/전체 구조 제목 |
| Sidebar brand | `20px` | 580 | 사이드바 로고 타이틀 |
| Eyebrow / panel label | `13px` | 500 | 섹션 라벨, 상단 캡션 |
| Body / nav label | `13px` | 500 | 네비 항목, 칩, 버튼 |
| Caption / meta | `11–12px` | 500 | 경로, 배지, title-block |
| Meta value | `15px` | 500 | meta-summary 강조 값 |

### Font Stack

- `--font`: `"Inter", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Segoe UI", sans-serif` — Inter는 오프라인 번들이 없어 로컬 미설치 시 시스템 산세리프로 조용히 대체된다(product register 허용 범위).
- `--mono`: `ui-monospace, "SF Mono", Menlo, Consolas, monospace` — 파일 경로·title-block 값에만 한정 사용.

### Rules

- 폰트 패밀리는 하나로 통일, 웨이트는 400/500/580만 사용.
- 본문을 13px로 작게 써서 정보 밀도를 낮춘다(product register: 데이터·조밀 UI는 촘촘해도 됨).
- letter-spacing은 제목에서만 살짝 타이트하게(`-0.01em`).

## 4. Spacing & Layout

### Base Unit

4px 기준, `--space-1`~`--space-8` 유지.

### Grid

- 데스크톱 셸: 사이드바 300px + 유동 메인 컬럼
- Breakpoint: 960px에서 사이드바가 메인 위로 이동, 720px에서 여백 축소, 1180px 이상에서 단계 설명이 있는 흐름(또는 질문 패널을 연 화면)은 캔버스 + 오른쪽 기둥 2열
- 섹션 위/아래 여백은 넉넉하게(28~40px), 섹션 간 배경 변화 없이 `border-top` 하나로 끝낸다.

## 5. Components

### Navigation rail (사이드바)

- **구조**: `aside > header + nav > button`. 배경은 본문과 동일, `border-right` 1px로만 구분.
- **스크롤 소유권**: 데스크톱에서는 사이드바가 `100dvh`에 고정되고 파일 목록(`.diagram-nav`)만 세로 스크롤한다. 960px 이하에서는 문서 흐름으로 복귀하며 파일 선택 후 차트 시작점으로 이동한다.
- **파일 인덱스 도트**: `nav-item__rail`을 6px 원형 도트로, 설정된 분류 색상을 표시.
- **모션**: 배경색 전환만(`200ms cubic-bezier(.23,1,.32,1)`), `prefers-reduced-motion` 존중.

### Diagram canvas

- **구조**: `main > header + section > nav.flow-trace + div.diagram-stage(aside.step-explain + aside.ask-panel? + div.diagram-viewport) + div.title-block` (`ask-panel`과 여는 아이콘 `body > button.ask-fab`은 질문창이 켜진 서버 화면에서만 생긴다)
- **뷰포트**: `--bg-secondary` 카드 표면, `--radius-md`(12px) 라운드. 장식적 그리드·코너마크 없음 — X Business 원칙(컬러 최소화, 여백의 힘)에 따라 절제.
- **title block**: 그리드 셀 대신 얇은 `border-top` + 인라인 label:value 행. `app.js`의 `setTitleBlock()`이 `showDiagram`/`renderDiagram` 타이밍에 값을 채운다.
- **접근성**: heading hierarchy, 오류는 상태 리전, 드릴다운 노드는 키보드 포커스 가능한 버튼.
- **상세 따라가기**: 노드를 선택하면 실제 연결선의 분기 이름으로 다음 단계 버튼을 만든다. 이동한 노드를 화면 가운데로 가져오고 이전 단계로 복귀할 수 있다. 조작부는 캔버스 위에서 스크롤 중에도 보이며, 다이어그램은 원래 글씨 크기로 표시하고 캔버스가 가로 스크롤을 맡는다. 원본 섹션에 `steps` 블록이 있으면 선택한 단계의 설명이 함께 따라온다(아래 단계 설명 기둥). 흐름을 열면 첫 단계가 선택되어 누르기 전에도 설명이 보이고, 힌트 줄이 설명 범위("모든 단계(N개)에 설명 있음" / "설명 있는 단계 M개(전체 N개)")를 알린다.

### 단계 설명 기둥 (`aside.step-explain`)

판단: 따라가는 단계에서 실제로 무슨 일이 일어나는지 읽는다. 그림이 주인이고 설명은 따라온다.

- **구조**: `section.diagram-panel > nav.flow-trace + div.diagram-stage > aside.step-explain + div.diagram-viewport`. 기둥은 DOM에서 캔버스 앞(따라가기 줄 바로 다음)에 있다.
- **배치**: 1180px 이상에서 `.diagram-stage.has-steps`가 `minmax(0,1fr) clamp(280px, 26vw, 380px)` 2열 그리드가 되어 캔버스 오른쪽에 기둥을 둔다. 기둥은 자기 칸을 가지므로 캔버스 위에 겹치지 않고, 현재 단계 노드를 가리지 않는다. 넓은 그림은 좁아진 캔버스가 가로 스크롤을 맡는다. 그보다 좁으면 문서 순서대로 따라가기 줄 바로 아래에 놓인다(고정하지 않음 — 고정하면 캔버스의 현재 단계를 덮는다).
- **고정**: 넓은 화면에서 `position: sticky`, `top = --flow-trace-h + 12px`. `--flow-trace-h`는 `ResizeObserver`가 따라가기 줄 높이(버튼 줄바꿈에 따라 변함)를 재서 패널에 넣는다. 글이 길면 기둥 안에서만 세로 스크롤한다.
- **내용 순서**: 단계 제목(노드 라벨 첫 줄, 15px/580) → `여기서 일어나는 일`(13px 본문, 줄간 1.65) → `기록에 남는 말`(왼쪽 64px `when` 라벨 11px `--fg-dim` + mono 12px 문구) → `담당 코드`(mono 함수명 + 11px `--fg-muted` 파일명). 소제목은 12px/500 `--fg-muted`. `records`·`code`가 없으면 그 소제목도 만들지 않는다.
- **표면**: 카드·배경·그림자 없음. 넓은 화면에서 `border-left: 1px solid var(--border)` 한 줄로만 캔버스와 구분한다. 강조색은 쓰지 않는다(현재 노드 테두리가 이미 accent).
- **빈 상태**: 설명이 하나도 없는 흐름은 `.has-steps`가 붙지 않아 기둥 자체가 없고 캔버스가 전체 폭을 쓴다. 설명이 있는 흐름에서 설명 없는 단계를 고르면 제목 + "이 단계에는 적어 둔 설명이 없습니다" 한 줄만 둔다(빈 소제목 없음, 레이아웃은 그대로라 캔버스가 튀지 않음).
- **한글 줄바꿈**: 본문·기록 문구는 `word-break: keep-all` + `overflow-wrap: anywhere`.
- **문구 설정**: `ui.stepWhatTitle` · `ui.stepRecordsTitle` · `ui.stepCodeTitle` · `ui.stepMissing` · `ui.stepsHint` · `ui.stepsNoticeTitle`. 설정 파일에 없으면 `app.js` 기본값.
- **원본 문제 안내** (`#stepsNotice`): steps 블록이 깨졌거나 노드와 안 맞는 키가 있으면 따라가기 줄 아래에 `.diagram-error` 모양(`--danger` 글자 + `--danger-soft` 면)으로 문제 목록을 둔다. 그림과 맞는 설명은 그대로 보이고, 사이드바 상태 줄에 "단계 설명 문제 N곳"이 붙는다.

### 클로드에게 묻기 패널 (`aside.ask-panel`)

판단: 보고 있는 흐름·단계에서 그림과 설명으로 안 풀리는 의문을 묻고, 답이 가리키는 단계가 정말 그런지 그림에서 바로 대조한다. 그림이 주인이고, 답은 그림으로 데려가는 길잡이다.

- **언제 생기나**: 뷰어 서버가 이 컴퓨터 주소로 준 화면(`window.FLOW_VIEWER_ASK` 토큰)에서만 `public/ask-panel.mjs`가 헤더 버튼과 패널을 만든다. 내보낸 HTML·`FLOW_ASK=off`에는 없다. 만든 요소에는 `data-export="omit"`을 붙여 내보내기에서 뺀다.
- **진입점**: 화면 오른쪽 위에 떠 있는 원형 아이콘 `button.ask-fab` — 헤더 동작(테마·내보내기)과 섞이면 다른 설정 버튼처럼 읽혀 기능이 안 보였으므로, 채팅·QA 위젯처럼 따로 띄운다. `position: fixed`, 위·오른쪽 16px, 40px 원, 셸 Primary(`--fg-primary` 면 + `--bg-primary` 아이콘)라 그림자 없이도 배경·캔버스 위에서 구분된다(다크에서는 밝은 원). 아이콘은 말풍선 + 안쪽으로 휜 네 갈래 반짝임(✦, 직선 변이면 작은 크기에서 +로 읽힌다), 열려 있으면 같은 자리가 ×(`aria-pressed=true`, 이름 `질문창 닫기`). 이름은 마우스를 올리거나 키보드 초점이 가면 왼쪽에 뜨는 pill 말풍선(12px/500, 같은 Primary 면)으로 보인다. 지금 흐름을 맥락으로 붙인다. 단계 설명 끝 `이 단계 물어보기`(action-button) — 흐름·노드·단계 설명을 맥락으로 붙인다.
- **아이콘 자리 비켜 서기**: 아이콘이 위·오른쪽 끝에서 차지하는 거리 `--ask-fab-reach`(16 + 40 + 8 = 64px). 본문 오른쪽 여백(`clamp(32px, 5vw, 72px)`, 720px 이하 20px)이 이보다 좁으면 위에 붙는 따라가기 줄이 모자란 만큼 `padding-right`를 둔다. 1180px 미만에서 패널로 스크롤할 때 패널 머리(새 대화·닫기)는 따라가기 줄과 아이콘 중 더 아래쪽 밑에 맞춘다(`scroll-margin-top`). 패널을 열 때 머리가 그 띠 안에 걸려 있으면 `nearest` 대신 `start`로 스크롤한다 — `nearest`는 요소가 화면 안이면 `scroll-margin`을 무시해, 고정된 줄 뒤에 가려진 채로 열린다. 흘러가는 본문이 아이콘 밑을 지나가는 것은 떠 있는 버튼의 정상 동작이다.
- **배치**: 단계 설명 기둥과 같은 칸을 번갈아 쓴다. 1180px 이상은 `.diagram-stage.has-ask`가 설명 기둥과 같은 2열 그리드(`minmax(0,1fr) clamp(280px, 26vw, 380px)`)를 만들고 패널이 오른쪽 칸에 sticky로 선다. 열려 있는 동안 설명 기둥은 숨고, 닫기 버튼 이름이 `단계 설명 보기`가 되어 닫으면 무엇이 돌아오는지 알린다. 좁은 화면은 따라가기 줄 바로 아래 문서 순서에 놓이고 기록만 `60vh`까지 스크롤한다. 캔버스 위에 겹치지 않으므로 현재 단계 노드를 가리지 않는다.
- **머리**: 제목(15px/580) + `새 대화`·`닫기` 텍스트 버튼 + 읽는 곳 한 줄(12px `--fg-muted`, 경로는 title). 소스 없이 다이어그램만 보고 답하는 상태는 답의 근거가 달라지므로 본문색 500으로 분명히 보인다.
- **기록**: 질문마다 `border-bottom` 한 줄로 구분(카드 없음). 맥락(12px muted) → 질문(13px/500) → 진행 줄(12px muted, "○○ 읽는 중 · N초") → 답(13px, 줄간 1.65) → `관련 위치 — 누르면 그림에서 그 단계로 이동`(12px muted 소제목 + action-button pill, 아래 12px muted 메모) → 메타(11px `--fg-dim`, 읽은 파일 수·초). 흐름도에서 찾지 못한 위치는 버튼 목록 뒤에 한 줄로 모아 `--fg-dim` 글자로 이유와 함께 적는다("답에 나온 위치 중 N곳(…)은 이 흐름도에 없어 버튼을 만들지 않았습니다"). 노드만 못 찾은 위치는 흐름 이름만 단 버튼이 된다. 방금 이동한 위치 버튼은 `--accent` 테두리·글자 — 캔버스의 현재 단계 테두리와 짝.
- **답 글**: 텍스트 노드로만 그린다(innerHTML 없음). 문단·목록·`code`(mono 12px, `--bg-secondary`)·굵게·코드 블록만.
- **입력**: 맥락 칩(pill 보더, 앞에 11px dim `함께 보냄`, 내용은 `○○ 흐름 › ○○ 단계 + 적어 둔 설명`, ×로 빼기) + textarea(13px, `--radius-sm`, focus는 accent 2px 외곽선) + 힌트(11px dim) + `보내기`(Primary pill: `--fg-primary` 면 + `--bg-primary` 글자). 실행 중에는 같은 자리가 `멈추기`(ghost pill). 질문을 보내거나 답이 오면 그 질문이 기록 맨 위에 오고 입력칸이 화면 안에 있게 스크롤한다(`scroll-margin-top`으로 sticky 따라가기 줄 아래에 맞춤).
- **막혔을 때**: CLI 없음·로그인 필요·업데이트 필요는 입력칸 대신 안내(굵은 제목 → "질문창을 쓰려면 아래가 필요합니다" → 번호 목록, 명령어는 code → `다시 확인`). 질문 중 실패는 그 질문 아래 `--danger` 한국어 요약 한 줄 + CLI 원문을 11px dim으로 한 번.
- **강조색**: 이동한 위치 표시와 입력 focus에만. 실패는 `--danger` 글자만(면 없음).

### Edges & groups

노드의 서비스 아이콘은 Mermaid 원본의 `svc_*` 클래스를 따른다. 같은 분류로 기존 묶음이 없는 상세 흐름에 서비스별 그룹을 만든다. 조건 판단·계산과 외부 서비스의 이벤트·입출력을 구분하며, 원래 노드 도형·색·분기·곡선은 유지한다. 직접 작성한 `subgraph`와 전체 구조의 업무별 묶음은 우선 보존한다. 메타데이터가 없는 기존 문서만 서비스명 검색을 사용한다.

노드 아이콘은 라벨 옆 18px, 본문은 13px로 표시한다. Mermaid 노드 패딩은 12px, 노드 간격은 28px, 단계 간격은 36px로 잡아 작은 아이콘에 맞춰 전체 흐름을 촘촘하게 배치한다.

선 문법은 [caru-ini/stack-diagram](https://github.com/caru-ini/stack-diagram)(MIT © caru-ini)의 `references/geometry.md`·`assets/template.html` 값을 따른다. 구현은 Mermaid 출력에 맞춰 새로 작성했다.

- **기본 모양**: 기존 Mermaid `curve: 'basis'` 곡선. 경로·라벨·화살촉은 Mermaid가 계산한 원본을 보존하고 연결 순서대로 흐르는 애니메이션을 기본으로 켠다.
- **선택적 직각 모양**: `edges.curve`를 `step` 또는 `rounded`로 지정할 때만 경로 재배치와 아래 선 스타일을 적용한다. 직각 선은 모서리를 각지게 그리며 `rounded`는 5px만큼 둥글린다. Mermaid `curve: 'step'`으로 그린 뒤 `rerouteEdges()`가 노드 변 가운데에서 나가 변 가운데로 들어가게 다시 잡는다(분기 마름모는 꼭짓점). 같은 노드에서 갈라지는 선은 줄기를 같이 쓰고, 다른 노드·묶음 제목·라벨을 지나가는 경로는 버린다. 안전한 경로가 없으면 Mermaid 경로를 둔다.
- **종류**: `-->` 주 흐름 = `--edge-primary` 1.6px 실선 · `-.->` 보조·배포·비동기 = `--edge-neutral` 1.4px `4 5` 점선 · `==>` 핵심 경로 = 강조색 2.4px.
- **화살촉**: 채운 삼각형 10px, 색은 `context-stroke`로 선과 같다.
- **라벨**: 상자 없이 mono 10.5px, 가로 구간은 선 위, 세로 구간은 선 오른쪽. 바탕색 halo가 있어 지나가는 선이 글자를 긋지 않는다. 실선 라벨은 강조색, 점선 라벨은 중립색.
- **묶음(subgraph)**: 1.5px 테두리 + 옅은 면, 모서리 12px, 제목은 왼쪽 위 12px semibold. 묶음마다 주황·파랑을 번갈아 쓰고, 중첩 묶음은 점선 테두리. 제목에 서비스 이름이 있으면 14px 아이콘(다크에서는 흰 받침)을 앞에 둔다.
- 라이트·다크 토큰: `--edge-primary` `#0076ed`/`#569fff`, `--edge-neutral` `#535961`/`#a0a5ac`, 묶음 `--group-a-*`·`--group-b-*`.

### Buttons & chips

- pill 형태 통일(`--radius-pill`). Primary는 `--fg-primary` 배경 + `--bg-primary` 텍스트(고대비), Ghost/back-button은 투명 배경 + 보더.

## 6. Motion & Interaction

- Micro: `200ms cubic-bezier(0.23, 1, 0.32, 1)` — X Business의 ease-out 커브
- Flow trace(기본 켜짐): `viewer.config.js`의 `edges.animate: false`로 끌 수 있다. 켜져 있을 때 관계선에 `10 8` dash와 `54 → 0` offset을 2.4초마다 흘리고, 연결 단계마다 160ms 위상 차이를 둔다. 애니메이션 중에는 실선도 점선으로 보이므로 정적인 선 종류 구분이 필요하면 끈다.
- `prefers-reduced-motion: reduce`에서 전환 비활성화
- `prefers-reduced-motion: reduce`에서는 전류 레이어도 숨기고 정적인 원본 관계선만 표시한다.
- Mermaid 노드 클릭은 선택적 드릴다운, 사이드바 버튼이 주 내비게이션
- Mermaid는 `securityLevel: strict`로 렌더링하고, 드릴다운 이벤트는 렌더 후 뷰어 코드가 직접 연결한다.

## 7. Depth & Surface

- 그림자 없음 — X Business 원칙(라인으로 구분, 배경색·그림자 최소화)에 따라 보더와 배경 틴트만으로 위계를 만든다.
- Control radius: `--radius-pill`(버튼/칩), `--radius-md` 12px(카드형 표면), `--radius-sm` 8px(네비 아이템 hover 배경).

## 8. Accessibility Constraints & Accepted Debt

### Constraints

- WCAG 2.2 AA 목표, 모든 인터랙티브 요소에 visible focus
- 사이드바·리턴 컨트롤 전체 키보드 접근 가능
- 한글 텍스트는 클리핑 없이 줄바꿈
- Reduced motion 존중
- `--fg-dim`(40% 투명도)을 본문에는 쓰지 않는다 — 라벨·캡션 전용, 오프화이트 배경에서 본문 대비 기준(4.5:1) 미달 위험.

### Accepted Debt

| Item | Location | Why accepted | Owner / Exit |
|------|------|------|------|
| Mermaid 번들 갱신은 수동 | `public/vendor/mermaid.min.js` | 런타임 외부 요청을 없애기 위해 로컬 고정 | 보안·호환성 검토 후 새 번들로 교체 |
| Mermaid themeVariables는 hex만 허용 | `public/app.js` | Mermaid의 rgba/oklch 파서 제한 | Mermaid가 지원하면 CSS 토큰과 통일 |
| Inter 폰트 미번들 | `public/style.css` `--font` | 오프라인 로컬 도구, 웹폰트 CDN 로드 금지 방침 | 시스템에 Inter 설치 시 자동 적용, 없으면 시스템 산세리프로 조용히 대체 |

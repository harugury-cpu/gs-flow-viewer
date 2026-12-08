# Project Flow Viewer

프로젝트의 실행 조건·분기·결과를 Mermaid 다이어그램으로 탐색하는 로컬 웹 뷰어입니다. 언어, 프레임워크, AI 공급자를 제한하지 않습니다.

이 저장소는 역할을 분리합니다.

- `prompts/generate-diagrams.md`: 어떤 AI에서도 사용할 수 있는 흐름도 생성 명세
- `skills/project-flow-diagrams/SKILL.md`: 스킬을 지원하는 에이전트용 선택 진입점
- `server.js`와 `public/`: 생성된 `diagrams.md`를 표시하는 로컬 뷰어. 질문창(「클로드에게 묻기」)을 쓸 때만 실행한 사람의 Claude Code를 부른다

## 빠른 시작

### 이미 `diagrams.md`가 있는 경우

```bash
DIAGRAM_SOURCE=/path/to/project/diagrams.md node server.js
```

브라우저에서 [http://localhost:4747](http://localhost:4747)을 엽니다. Node.js 내장 모듈만 사용하므로 패키지 설치가 필요 없습니다.

### 프로젝트 소스에서 흐름도를 생성하는 경우

1. 사용할 AI가 프로젝트 소스를 읽을 수 있게 합니다.
2. 아래 요청을 붙여 넣습니다. 지침(`prompts/generate-diagrams.md`)이 묶음으로 나눠 만들고 도구로 검사하게 안내합니다.
3. AI가 생성한 `diagrams.md`를 `DIAGRAM_SOURCE`로 지정합니다.
4. 뷰어를 실행합니다.

```text
<뷰어 폴더 경로>/prompts/generate-diagrams.md를 끝까지 읽고 그대로 따라서,
<프로젝트 폴더 경로>의 흐름도를 <프로젝트 폴더 경로>/diagrams.md에 만들어 줘.
「작업 순서」대로 섹션 묶음으로 나눠서 묶음마다 하위 에이전트(없으면 새 대화)로 진행하고,
원본에 넣기와 검사는 scripts/diagrams.js · scripts/render-check.js로 해 줘.
```

**처음 만들 때 AI 사용량을 줄이려면.** 한 대화에서 읽은 내용은 그 뒤 모든 단계가 다시 읽기 때문에, 프로젝트 전체를 한 대화에서 만들면 섹션 수가 늘수록 사용량이 훨씬 빠르게 늘어납니다. 그래서 지침은 섹션 3~6개짜리 묶음으로 나눠 묶음마다 새 맥락에서 만들게 하고, 세고 대조하는 확인은 아래 도구에 맡깁니다. 중간에 끊겨도 `check`가 남은 섹션을 알려 주므로 처음부터 다시 하지 않습니다.

```bash
# 지금 상태와 남은 일: 형식 · 노드 ID · 함수/파일 이름이 소스에 있는지 · 단계 설명이 없는 섹션
node scripts/diagrams.js check --file /path/to/project/diagrams.md --source /path/to/project
# 초안(섹션 .md 또는 단계 설명 .json)을 검사해서 원본에 넣기 — 오류가 있으면 넣지 않음
node scripts/diagrams.js apply --file /path/to/project/diagrams.md --source /path/to/project draft.section.md
# 모든 섹션을 화면 없는 브라우저로 그려 겹침 · 잘림 찾기 (Chrome · Edge · Chromium 중 하나 필요)
node scripts/render-check.js --file /path/to/project/diagrams.md
```

`--file`을 생략하면 뷰어 서버와 같은 순서(`DIAGRAM_SOURCE` → `diagrams.local.md` → `diagrams.md`)로 원본을 고르고, `--source`를 생략하면 원본이 들어 있는 git 저장소를 프로젝트로 봅니다. `npm run diagrams:check` · `diagrams:apply` · `diagrams:render`로도 실행할 수 있습니다. `render-check`는 글자가 가려지거나 잘리는 것을 **문제**로, 읽을 수는 있지만 헷갈릴 수 있는 것(선이 노드 뒤로 지나감, 한 줄이 김)을 **참고**로 나눠 알려 줍니다.

### 이미 만든 `diagrams.md`에 단계 설명을 추가하는 경우

예전에 만든 다이어그램에는 단계 설명(`steps` 블록)이 없어서, 뷰어를 업데이트해도 설명 칸이 보이지 않습니다. 프로젝트 소스를 읽을 수 있는 AI에게 아래 요청을 그대로 붙여 넣으면 그림은 그대로 두고 설명만 추가합니다.

```text
<뷰어 폴더 경로>/prompts/generate-diagrams.md의 「작업 순서」와 「단계 설명」 절을 읽고,
<내 diagrams.md 경로>의 상세 섹션마다 mermaid 블록 뒤에 steps 블록을 추가해 줘.
mermaid 그림과 다른 섹션은 바꾸지 말고, 프로젝트 소스 <소스 폴더 경로>를 읽고 확인한 내용만 써 줘.
섹션 묶음으로 나눠서 진행하고, 설명 초안(.json)은 scripts/diagrams.js apply로 넣어 줘.
```

추가한 뒤 뷰어를 다시 열면 단계를 누를 때 설명이 함께 보입니다. 설명의 노드 ID가 그림과 안 맞거나 JSON이 깨지면 그 흐름 화면과 서버 출력에 문제가 표시됩니다.

Codex·Claude처럼 `SKILL.md` 형식의 스킬을 지원하는 환경에서는 `skills/project-flow-diagrams`를 설치하거나 직접 지정할 수 있습니다. 스킬을 지원하지 않는 환경에서는 공통 프롬프트만 사용하면 됩니다.

AI 서비스에 소스를 제공할 때는 조직의 코드·개인정보·기밀정보 반출 정책을 먼저 확인하세요. 뷰어는 질문창을 켰을 때만 실행한 사람의 Claude Code를 부르고(아래 「클로드에게 묻기」), 그 밖에는 AI나 외부 API를 호출하지 않습니다.

## 지원하는 프로젝트

생성 명세는 확장자를 제한하지 않습니다. 웹 앱, API 서버, CLI, 배치, 자동화 스크립트, 데이터 파이프라인 등 소스에서 실행 흐름을 확인할 수 있는 프로젝트를 대상으로 합니다.

뷰어는 소스 코드를 직접 분석하지 않습니다. 아래 형식의 Mermaid Markdown만 읽습니다.

````markdown
## 전체 구조

```mermaid
flowchart TD
  A[요청 수신] --> B[주문 처리]
```

## src/orders/create-order.ts | 주문 생성

```mermaid
flowchart TD
  A[주문 요청] --> B{입력이 유효한가?}
  B -- 아니오 --> C[오류 응답]
  B -- 예 --> D[주문 저장]
```
````

- 첫 Mermaid 섹션은 `## 전체 구조`
- 상세 제목은 `## <상대 경로> | <표시명>`
- 상대 경로의 바로 위 폴더명이 사이드바 그룹으로 자동 표시
- 전체 구조의 파일명 또는 표시명 노드를 클릭하면 상세 흐름으로 이동

### 단계 설명(선택): `steps` 블록

상세 섹션에서 각 단계에 실제로 무슨 일이 일어나는지 적어 두면, 단계를 따라갈 때 설명이 함께 보입니다. 같은 섹션 안 mermaid 블록 뒤(다음 `## ` 제목 전)에 정보 문자열이 `steps`인 펜스 블록을 하나 둡니다. 내용은 JSON이고 키는 그 섹션의 Mermaid 노드 ID입니다.

````markdown
## src/orders/create-order.ts | 주문 생성

```mermaid
flowchart TD
  A[주문 요청] --> B{입력이 유효한가?}
  B -- 아니오 --> C[오류 응답]
  B -- 예 --> D[주문 저장]
```

```steps
{
  "A": {
    "what": "웹에서 주문 버튼을 누르면 들어와요. 같은 주문 번호가 1분 안에 다시 오면 무시해요.",
    "records": [{ "when": "시작", "text": "주문 수신: <주문 ID>" }],
    "code": [{ "name": "createOrder", "file": "src/orders/create-order.ts" }]
  },
  "B": { "what": "수량이 0이거나 배송지가 비어 있으면 오류로 보내요." }
}
```
````

| 필드 | 필수 | 모양 | 화면 소제목(기본) |
|------|------|------|------|
| `what` | 예 | 글자. 그 단계에서 실제로 일어나는 일 | 여기서 일어나는 일 |
| `records` | 아니오 | `[{ "when": "시작", "text": "…" }]` — 실행 기록에 남는 문구. `when`은 선택 | 기록에 남는 말 |
| `code` | 아니오 | `[{ "name": "함수명", "file": "파일" }]` — 담당 코드. `file`은 선택 | 담당 코드 |

- 노드 일부만 설명해도 됩니다. 설명이 없는 단계를 선택하면 기둥에 "이 단계에는 적어 둔 설명이 없습니다"가 보입니다.
- 블록이 없는 섹션은 예전과 똑같이 동작하고 `/diagrams.json`에도 새 필드가 생기지 않습니다. 전체 구조 섹션에는 쓰지 않습니다.
- 서버가 읽어 `/diagrams.json`의 그 섹션에 `steps`(노드 ID별 `{ what, records?, code? }`)로 싣습니다. 내보낸 HTML 한 장에도 함께 들어갑니다.
- 문제가 있으면 그 섹션에만 `stepsErrors`(문구 목록)가 붙고, 맞는 설명과 다른 섹션은 그대로 씁니다. 다룬 문제: JSON이 깨짐(원본 행 번호 표시), 그 섹션에 없는 노드 ID, 빈 `what`, 잘못된 `records`·`code` 항목, 읽지 않는 필드(오타), 블록 두 개, 닫히지 않은 블록. 문제는 ① 그 흐름 화면의 빨간 안내 ② 사이드바 아래 상태 줄의 "단계 설명 문제 N곳" ③ 서버 출력의 `[단계 설명]` 줄로 드러납니다.
- 화면 소제목은 설정 `ui.stepWhatTitle`·`ui.stepRecordsTitle`·`ui.stepCodeTitle`·`ui.stepMissing`·`ui.stepsHint`·`ui.stepsNoticeTitle`로 바꿀 수 있습니다. 설정 파일에 키가 없으면 기본 문구를 씁니다.
- 뷰어는 설명을 만들거나 고치지 않습니다. 글은 다이어그램을 만드는 사람이나 AI가 코드를 읽고 함께 써 둡니다.

## 클로드에게 묻기(선택)

흐름도를 보다가 그림과 설명만으로 풀리지 않는 것을 화면에서 물으면, **뷰어를 띄운 사람의 Claude Code**가 그 프로젝트 소스를 읽고 답합니다. API 키는 필요 없고, 각자 자기 Claude Code 로그인을 씁니다. 읽기 전용이라 다이어그램이나 소스를 바꾸지 않습니다.

### 필요한 것

1. [Claude Code](https://docs.claude.com/en/docs/claude-code) CLI 설치
2. 뷰어를 띄우는 그 컴퓨터의 터미널에서 로그인: `claude auth login`
3. 뷰어를 서버로 실행(`node server.js`). HTML 내보내기로 만든 파일에는 질문창이 없습니다.

준비가 안 돼 있으면 질문창 대신 무엇이 필요한지 안내가 보이고, 나머지 화면은 그대로 동작합니다. 옵션을 모른다는 오류가 나면 `claude update`로 CLI를 올립니다.

### 읽는 프로젝트

따로 설정하지 않아도 됩니다. `DIAGRAM_SOURCE`로 지정한 흐름도 파일이 들어 있는 **git 저장소**(없으면 그 파일의 폴더)를 읽습니다. 프로젝트 안에 `diagrams.md`를 두고 쓰면 그 프로젝트가 그대로 소스가 됩니다.

```bash
DIAGRAM_SOURCE=/path/to/project/diagrams.md node server.js
# → /path/to/project(git 저장소)를 읽고 답함
```

- 흐름도와 코드가 다른 곳에 있으면 `FLOW_SOURCE_DIR=/path/to/source`로 정합니다.
- 뷰어에 들어 있는 기본 예시를 보는 중이거나 소스 폴더를 못 찾으면, 창 머리에 "다이어그램만 보고 답함"이 표시되고 흐름도만 근거로 답합니다.
- 서버를 켤 때 출력의 `[클로드에게 묻기] 읽을 프로젝트: …` 줄로 확인할 수 있습니다.

### 쓰는 법

- 화면 오른쪽 아래의 주황색 **클로드에게 묻기** 버튼: 지금 보고 있는 흐름을 질문 맥락으로 붙여, 버튼 바로 위에 질문 창을 엽니다. 스크롤해도 같은 자리에 있고, 다시 누르거나 Esc·창의 **닫기**로 닫습니다. 관련 위치로 이동해도 창은 열린 채라 답을 읽으며 그림을 오갈 수 있습니다.
- 단계 설명 끝의 **이 단계 물어보기**: 흐름 제목·노드 ID·노드 이름·그 단계 설명(what·records·code)을 질문에 함께 넣습니다. 들어가는 맥락은 입력칸 위 칩으로 보이고, ×로 뺄 수 있습니다. 질문을 비워 보내면 "이 단계가 실제 코드에서 어떻게 동작하는지"를 묻습니다.
- 진행 중에는 무엇을 읽는지("server.js 읽는 중 · 12초")가 보이고, **멈추기**로 그만둘 수 있습니다.
- 답 아래 **관련 위치** 버튼을 누르면 그 흐름·단계로 이동합니다. 답에 나온 위치가 흐름도에 없으면 버튼을 만들지 않고, 목록 뒤에 회색 글자로 어떤 위치였는지 남깁니다.
- 다시 입력하면 같은 대화로 이어집니다(`--resume`). **새 대화**로 끊습니다.

### 실행 방식

질문마다 아래처럼 Claude Code를 한 번 실행합니다. 실행 방식(읽기 도구만 주는 `claude -p`, 진행 표시, `session_id`로 이어 묻기, 토큰·같은 origin 검사)은 [haydenschmitty/floorplan](https://github.com/haydenschmitty/floorplan)(MIT © Hayden Smith)의 Ask를 참고했고, 코드는 복사하지 않고 이 뷰어에 맞춰 새로 작성했습니다.

```text
claude -p --output-format stream-json --verbose
  --restricted                                    # 설정 파일·훅을 읽지 않고, 파일 도구를 작업 폴더 안에 가둠
  --strict-mcp-config --mcp-config '{"mcpServers":{}}'   # MCP 서버 없음
  --tools Read,Grep,Glob                          # 읽기 도구만
  --permission-prompts none                       # 승인이 필요한 일은 자동 거절
  --settings '{"permissions":{"deny":["Read(**/.env)","Read(**/.env.*)","Read(**/*.pem)","Read(**/*.key)"]}}'
  --json-schema <답 모양> --append-system-prompt <지침>
  [--add-dir <흐름도 사본 폴더>] [--resume <대화 ID>]
```

- 작업 폴더는 읽는 프로젝트입니다. 흐름도는 질문마다 임시 폴더에 사본을 만들어 함께 엽니다.
- `--restricted`는 그 프로젝트의 `CLAUDE.md`를 자동으로 넣지 않으므로, 뷰어가 읽는 프로젝트 맨 위 `CLAUDE.md`(그 폴더 안의 실제 파일, 앞 2만 자)를 지침에 붙입니다.
- `--setting-sources project`를 쓰지 않는 이유: 받은 저장소의 `.claude/settings.json` 훅이 신뢰 확인 없이 질문마다 실행되기 때문입니다.
- 답은 `{ answer, refs: [{ flow, node, note }] }` 모양으로 받고, 뷰어가 `refs`를 실제 흐름도와 대조한 뒤에만 이동 버튼으로 만듭니다.

| 환경 변수 | 뜻 |
|------|------|
| `FLOW_ASK=off` | 질문창을 끕니다(버튼·API 없음). |
| `FLOW_SOURCE_DIR` | 읽을 프로젝트 폴더를 직접 정합니다. |
| `FLOW_CLAUDE_BIN` | `claude` CLI 경로. PATH·기본 설치 위치에서 못 찾을 때만 씁니다. |

### 알아 둘 것

- 질문하면 Claude Code가 읽은 소스 내용이 Anthropic으로 전송됩니다(평소 Claude Code를 쓸 때와 같음). 조직의 코드 반출 정책을 먼저 확인하세요. `.env`·`*.pem`·`*.key`는 읽지 않습니다.
- 그 프로젝트의 설정 파일(`.claude/settings.json`)과 훅은 실행하지 않습니다.
- 다른 Claude Code 세션 안에서 뷰어를 띄우면 로그인을 물려받지 못할 수 있습니다. 그때는 일반 터미널에서 띄웁니다.
- 서버는 `127.0.0.1`에만 열립니다. 질문은 서버를 켤 때마다 새로 만드는 토큰을 가진 이 뷰어 화면에서만 받습니다(같은 origin, `127.0.0.1`·`localhost` 주소). 다른 웹페이지나 다른 이름으로 들어온 화면은 질문을 보낼 수 없고, 화면의 스크립트는 CSP로 이 서버 밖에 요청하지 못합니다.
- **같은 컴퓨터의 다른 사용자 계정은 막지 못합니다.** 그 계정의 프로그램도 `127.0.0.1`에서 화면을 받아 토큰을 얻을 수 있습니다. 여러 사람이 함께 쓰는 컴퓨터에서는 `FLOW_ASK=off`로 끕니다.
- 한 번에 2개까지, 질문 하나에 5분까지 실행합니다. 탭을 닫거나 멈추기를 누르면 실행 중인 Claude Code도 멈춥니다.

## 프로젝트별 설정

기본 설정은 `public/viewer.config.js`이며 특정 프로젝트 정보가 없습니다. 개인 또는 조직 설정은 별도 JavaScript 파일로 만들고 환경 변수로 지정합니다.

```bash
VIEWER_CONFIG=/path/to/viewer.config.js \
DIAGRAM_SOURCE=/path/to/diagrams.md \
node server.js
```

저장소 루트에 `viewer.config.local.js`가 있으면 자동으로 사용하며 이 파일은 Git에서 제외됩니다. 설정 선택 순서는 다음과 같습니다.

1. `VIEWER_CONFIG` 환경 변수
2. 저장소 루트의 `viewer.config.local.js`
3. `public/viewer.config.js` 기본값

다이어그램 입력도 같은 원칙으로 분리됩니다.

1. `DIAGRAM_SOURCE` 환경 변수
2. 저장소 루트의 `diagrams.local.md`
3. 저장소의 범용 예제 `diagrams.md`

설정 예시:

```javascript
window.FLOW_VIEWER_CONFIG = {
  ui: {
    eyebrow: 'ORDER PLATFORM',
    title: '주문 플랫폼 흐름',
    overviewTitle: '주문 플랫폼 전체 흐름',
    overviewDescription: '요청 → 결제 → 배송',
    filterLabel: '서비스',
  },
  preferredGroups: ['api', 'workers'],
  filters: {
    items: {
      orders: {
        id: 'orders',
        name: '주문',
        color: '#2563eb',
        soft: '#dbeafe',
        featured: true,
        note: '외부 요청 진입점',
      },
    },
    aliases: [{ keys: ['order', '주문'], item: 'orders' }],
    fileMap: { 'create-order.ts': ['orders'] },
  },
};
```

필터 설정을 생략하면 관련 UI가 자동으로 숨겨지고 순수 Mermaid 뷰어로 작동합니다. `preferredGroups`에 없는 폴더도 다이어그램 경로에서 자동 발견되어 표시됩니다.

Mermaid는 `strict` 보안 수준으로 렌더링합니다. 전체 구조의 드릴다운 이벤트는 Mermaid 문서 안의 실행 지시가 아니라 뷰어 코드가 직접 연결합니다.

## 파일 구성

- `prompts/generate-diagrams.md`: AI 중립 생성 명세의 정본
- `.codex/prompts/generate-diagrams.md`: Codex 프로젝트 프롬프트 호환 진입점
- `skills/project-flow-diagrams/SKILL.md`: 선택적 에이전트 스킬
- `scripts/diagrams.js`: 흐름도 원본 검사(`check`)와 초안 끼워 넣기(`apply`)
- `scripts/render-check.js`, `public/render-check.mjs`: 모든 섹션을 화면 없는 브라우저로 그려 겹침·잘림을 찾는 검사(명령줄 쪽 · 화면 쪽)
- `server.js`: 로컬 정적 파일 서버와 Markdown 파서(mermaid 섹션 + 선택적 `steps` 블록)
- `ask-runner.js`: 클로드에게 묻기 서버 쪽(CLI 찾기·상태·실행·토큰/origin/주소 검사)
- `public/index.html`: 화면 구조와 로컬 Mermaid 번들 로드
- `public/app.js`: 탐색, 렌더링, 드릴다운, 선택 필터
- `public/ask-panel.mjs`: 클로드에게 묻기 패널(서버가 토큰을 준 화면에서만 불러옴)
- `test-fixtures/fake-claude.js`: 테스트용 가짜 Claude Code CLI
- `public/viewer.config.js`: 개인정보나 조직 정보가 없는 기본 설정
- `DESIGN.md`: UI 토큰과 컴포넌트 계약

## 개발 검증

```bash
npm test
npm run check
```

## 테마 · 내보내기 · 서비스 아이콘

- **라이트·다크 테마**: 헤더의 `다크 테마` 버튼으로 전환한다(`?theme=dark`도 가능). 노드는 흰색으로 고정되고 바깥 면만 바뀐다.
- **HTML 내보내기**: `HTML 내보내기` 버튼은 mermaid·CSS·설정·다이어그램 데이터(단계 설명 포함)를 모두 넣은 HTML 한 장을 저장한다. 서버·인터넷 없이 `file://`로 열린다.
- **서비스 아이콘(선택)**: 흐름도에 명시한 대상 서비스로 노드 아이콘을 결정한다. `Mobile 상태 변경`처럼 서비스명이 생략되어도 `svc_monday`가 있으면 Monday 아이콘이 표시된다. 서비스 분류가 없는 기존 문서는 서비스명 검색으로 표시한다. 기본 로고는 `public/service-icons.js`, 로고 교체·추가는 설정의 `icons.items`, 끄기는 `icons.enabled: false`다. 줄바꿈·강조와 노드 도형은 보존하며 로고가 없는 서비스는 이름으로 표시한다.

### 대상 서비스와 상세 그룹핑

서비스는 코드를 읽는 사람이 **업무가 발생하거나 읽기·쓰기를 수행하는 대상**을 판단해 원본 Mermaid에 기록한다. 뷰어는 이 분류로 아이콘과 그룹을 함께 만든다. GAS가 Monday 항목을 생성하면 대상은 Monday이고, 내부 조건 비교는 Apps Script다.

```mermaid
flowchart TD
  A[Mobile 상태 변경] --> B{완료 상태인가?}
  B -- 예 --> C[완료 알림 전송]
  B -- 아니오 --> D[종료]
  class A svc_monday
  class B,D svc_apps_script
  class C svc_google_chat
```

- 문법: `class <노드 ID 목록> svc_<서비스 ID>`. 서비스 ID의 `-`는 `_`로 쓴다.
- 주요 ID: `monday`, `apps_script`, `sheets`, `google_chat`, `drive`, `browser`(웹 화면), `openai`(OpenAI API). `none`은 명시적 미지정이다. 사용자 아이콘 ID도 사용할 수 있다.
- 분류가 있는 문서에서는 그 분류만 사용한다. 미지정 노드에 문구 검색으로 서비스를 덧붙이지 않는다. 분류할 노드는 ID와 도형을 명시적으로 정의한다.
- 기존 `subgraph`가 없는 상세 흐름에 서비스별 묶음을 만든다. 기존 전체 구조와 직접 작성한 묶음은 그대로 유지한다. 왕복 연결이 복잡하면 작성자가 단계별 `subgraph`로 읽는 순서를 정할 수 있다.
- 상세에서 노드를 선택하면 실제 분기 이름을 담은 다음 단계 버튼이 나타난다. 버튼을 누르면 해당 노드가 보이는 위치로 이동하며, 이전 단계로 돌아가 다른 분기도 따라갈 수 있다. 캔버스 스크롤과 함께 사용할 수 있다.
- 섹션에 `steps` 블록이 있으면 선택한 단계의 설명(여기서 일어나는 일 · 기록에 남는 말 · 담당 코드)이 따라온다. 넓은 화면(1180px 이상)은 캔버스 오른쪽 기둥, 좁은 화면은 따라가기 줄 바로 아래에 보인다. 흐름을 열면 첫 단계가 선택된 상태라 누르기 전에도 설명이 보이고, 힌트 줄에 "모든 단계(N개)에 설명 있음" 또는 "설명 있는 단계 M개(전체 N개)"가 표시된다.
- 대상 서비스 중복 지정, 정의되지 않은 노드, 알 수 없는 서비스는 렌더 오류로 표시한다. 로고를 끄더라도 그룹은 유지된다.

## 선(화살표)과 묶음 박스

- **선 모양**: 기본은 기존 Mermaid 곡선(`basis`)이며 연결선과 라벨 위치를 Mermaid가 계산한 그대로 쓴다. `linear`도 Mermaid 원래 경로를 사용하며 점 사이를 직선으로 잇는다. 각 선에서 화살표 방향으로 점선이 흐르고 연결 단계마다 시작 시차를 두는 애니메이션이 기본으로 켜진다. `step`·`rounded`를 명시하면 직각 경로 재배치와 아래 선 스타일을 적용한다.
- **직각 모드 선 종류**: `-->` 주 흐름(파란 1.6px 실선) · `-.->` 보조·배포·비동기(회색 1.4px 점선) · `==>` 핵심 경로(파란 2.4px). 화살촉은 선과 같은 색의 채운 삼각형.
- **직각 모드 선 라벨**: 상자 없는 작은 고정폭 글자. 가로선은 선 위, 세로선은 선 오른쪽에 둔다.
- **묶음(subgraph)**: 옅은 면 + 1.5px 테두리 + 둥근 모서리, 제목은 왼쪽 위. 묶음마다 주황·파랑을 번갈아 쓰고 중첩 묶음은 점선 테두리. 제목에는 서비스 아이콘을 14px, 노드에는 라벨 옆에 18px로 표시한다.
- **설정**: `viewer.config.js`의 `edges.curve`(`basis` 기본, `linear`·`step`·`rounded`)와 `edges.animate`(흐름 애니메이션, 기본 켜짐). `animate: false`로 애니메이션을 끌 수 있다.
- **예제**: `DIAGRAM_SOURCE=examples/groups.md node server.js` — 회사 데이터 없는 subgraph 3개짜리 예제.

선 모양·굵기·색·점선·화살촉·라벨 규칙은 [caru-ini/stack-diagram](https://github.com/caru-ini/stack-diagram)(MIT © caru-ini)의 `references/geometry.md`와 `assets/template.html`을 참고했다. 색·굵기 같은 수치(oklch 토큰을 sRGB hex로 옮긴 값)만 가져왔고 코드는 복사하지 않고 Mermaid 출력에 맞춰 새로 작성했다.

단일 HTML·노드 흰색 고정·렌더링 후 확인 아이디어는 [caru-ini/stack-diagram](https://github.com/caru-ini/stack-diagram)(MIT © caru-ini)을 참고했다. 코드는 복사하지 않고 새로 작성했다.

### 아이콘 출처와 라이선스

- Google Sheets, Google Apps Script, Gmail, Google Drive, Google Calendar, Google Chat, GitHub: [Simple Icons](https://simpleicons.org) v16.36.0, CC0-1.0. 로고 상표권은 각 회사(Google, GitHub)에 있으며 서비스 식별 용도로만 쓴다.
- monday.com, Slack, Webhook, Database: Simple Icons에 없거나(monday.com, Slack) 공식 로고가 아닌 개념이라, 이 저장소에서 직접 그린 단순 도형을 브랜드 색으로 칠해 쓴다. 공식 로고가 아니다.

/* 클로드에게 묻기(선택 기능) — 서버 쪽
 *
 * 뷰어를 띄운 사람의 Claude Code CLI(`claude -p`)를 읽기 도구만 주고 실행해 화면의 질문에 답한다.
 * 실행 방식은 haydenschmitty/floorplan(MIT © Hayden Smith)의 Ask(serve.mjs)를 참고했고, 코드는 이 저장소에 맞춰 새로 작성했다.
 *
 * - 도구는 Read·Grep·Glob뿐이다. --restricted가 파일 도구를 작업 폴더(프로젝트)와 --add-dir 폴더 안에 가두고,
 *   승인이 필요한 일은 승인할 사람이 없으므로 자동으로 거절된다(--permission-prompts none). 다이어그램·소스를 바꾸는 길은 없다.
 * - --restricted는 개인·프로젝트 설정 파일을 읽지 않는다. 그래서 받은 저장소의 .claude/settings.json 훅이 질문마다
 *   실행되는 길이 없다(--setting-sources project는 프로젝트 훅을 신뢰 확인 없이 실행했다 — 2026-11-28 보안 검토).
 *   프로젝트 지침 CLAUDE.md는 자동으로 들어가지 않으므로, 서버가 소스 폴더 맨 위 CLAUDE.md를 지침에 붙인다.
 * - 비밀값 파일(.env·키 파일)은 --settings의 거절 규칙으로 읽지 않는다(Grep 결과에서도 빠진다).
 * - MCP 서버는 하나도 싣지 않는다. 이어 묻기는 결과의 session_id로 --resume 한다.
 * - 읽을 프로젝트: FLOW_SOURCE_DIR가 있으면 그 폴더, 없으면 흐름도 파일이 들어 있는 git 저장소(없으면 그 파일의 폴더).
 *   흐름도가 뷰어에 들어 있는 기본 예시면 읽을 코드가 없으므로 "다이어그램만 보고 답함"이 된다.
 * - 요청은 서버를 켤 때마다 새로 만드는 토큰, 같은 origin, 이 컴퓨터 주소(Host)가 모두 맞을 때만 받는다.
 */
const { spawn, execFile, execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { nodeDefinitions } = require('./public/diagram-services');

const HOME = os.homedir();
const IS_WINDOWS = process.platform === 'win32';
const QUESTION_LIMIT = 4000;
const BODY_LIMIT = 64 * 1024;
const SESSION_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_TTL_MS = 3000;
/** 질문에 답하는 데 필요 없는 비밀값 파일. 답·전송 내용에 섞이지 않게 읽기를 거절한다. */
const SECRET_FILE_RULES = ['Read(**/.env)', 'Read(**/.env.*)', 'Read(**/*.pem)', 'Read(**/*.key)'];
const NODE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/** 답 모양. refs는 화면에서 따라가 볼 흐름·노드이고, 뷰어가 실제 흐름도와 대조한 뒤에만 이동 버튼이 된다. */
const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string', description: '질문에 대한 답. 짧은 문단과 목록.' },
    refs: {
      type: 'array',
      description: '답과 관련해 화면에서 볼 위치(최대 6개).',
      items: {
        type: 'object',
        properties: {
          flow: { type: 'string', description: '흐름도 원본 섹션 제목에서 " | " 앞 경로를 글자 그대로. 전체 구조는 "전체 구조".' },
          node: { type: 'string', description: '그 섹션 mermaid의 노드 ID. 확실하지 않으면 비운다.' },
          note: { type: 'string', description: '왜 볼 만한지 한 줄.' },
        },
        required: ['flow'],
      },
    },
  },
  required: ['answer'],
};

/* ——— Claude Code CLI 찾기 ——— */

function which(command) {
  try {
    const out = execFileSync(IS_WINDOWS ? 'where' : 'which', [command], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    });
    return out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

/** 실행할 { cmd, args, path }. 기본 설치·npm 설치(Windows .cmd 포함)·.js 진입점을 다룬다. 없으면 null. */
function resolveCli(candidates) {
  const npmEntry = ['@anthropic-ai', 'claude-code'];
  for (const candidate of candidates) {
    if (!candidate || !fs.existsSync(candidate)) continue;
    if (/\.(c|m)?js$/i.test(candidate)) return { cmd: process.execPath, args: [candidate], path: candidate };
    if (/\.(cmd|bat|ps1)$/i.test(candidate) || (IS_WINDOWS && !path.extname(candidate))) {
      // npm이 만든 .cmd는 셸 없이 실행할 수 없으므로 그 옆 패키지의 실제 프로그램을 찾는다.
      const base = path.join(path.dirname(candidate), 'node_modules', ...npmEntry);
      const jsEntry = path.join(base, 'cli.js');
      if (fs.existsSync(jsEntry)) return { cmd: process.execPath, args: [jsEntry], path: candidate };
      const exe = path.join(base, 'bin', 'claude.exe');
      if (fs.existsSync(exe)) return { cmd: exe, args: [], path: exe };
      continue;
    }
    return { cmd: candidate, args: [], path: candidate };
  }
  return null;
}

/** FLOW_CLAUDE_BIN → PATH의 claude → 흔한 설치 위치 순서. 런처로 띄워 PATH가 짧아도 찾도록 기본 위치를 함께 본다. */
function findClaude(explicit) {
  if (explicit) return resolveCli([path.resolve(explicit)]);
  return resolveCli([
    ...which('claude'),
    path.join(HOME, '.local', 'bin', IS_WINDOWS ? 'claude.exe' : 'claude'),
    path.join(HOME, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
    ...(IS_WINDOWS ? [path.join(process.env.APPDATA || '', 'npm', 'claude.cmd')] : []),
  ]);
}

/** Claude Code·Codex 세션 안에서 뷰어를 띄웠을 때 자식 CLI가 그 세션 안에 있다고 여기지 않게 표시용 변수만 지운다. */
function cliEnv(base = process.env) {
  const env = { ...base };
  for (const key of Object.keys(env)) {
    if (/^CLAUDE_?CODE_(SESSION|ENTRYPOINT|CHILD|MESSAGING|HOST|SDK)|^CLAUDECODE$|^CODEX_(THREAD_ID|SESSION_ID|TOOL_CALL_ID|CI$|SANDBOX)/.test(key)) {
      delete env[key];
    }
  }
  return env;
}

/* ——— 읽을 프로젝트 정하기 ——— */

function findRepoRoot(start) {
  let dir = start;
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function isInside(child, parent) {
  return child === parent || child.startsWith(`${parent}${path.sep}`);
}

/** { dir, via, problem? } — via: 'env'(FLOW_SOURCE_DIR) · 'diagrams'(흐름도가 들어 있는 저장소) · 'example' · null */
function resolveSource({ explicit, diagramPath, viewerDir }) {
  if (explicit) {
    const dir = path.resolve(explicit);
    try {
      if (fs.statSync(dir).isDirectory()) return { dir: fs.realpathSync(dir), via: 'env' };
    } catch {
      // 아래에서 문제로 알린다.
    }
    return { dir: null, via: 'env', problem: `FLOW_SOURCE_DIR 폴더를 찾지 못했습니다: ${dir}` };
  }
  let realFile;
  try {
    realFile = fs.realpathSync(diagramPath);
  } catch {
    return { dir: null, via: null };
  }
  // 뷰어에 들어 있는 기본 예시(diagrams.md·examples/)는 읽을 프로젝트 코드가 없다.
  if (isInside(realFile, fs.realpathSync(viewerDir))) return { dir: null, via: 'example' };
  const fileDir = path.dirname(realFile);
  return { dir: findRepoRoot(fileDir) || fileDir, via: 'diagrams' };
}

/* ——— 질문 만들기 ——— */

const PROJECT_GUIDE_LIMIT = 20000;

/** 소스 폴더 맨 위 CLAUDE.md(그 폴더 안의 실제 파일만). --restricted는 자동으로 넣지 않으므로 서버가 지침에 붙인다. */
function readProjectGuide(sourceDir) {
  if (!sourceDir) return '';
  try {
    const file = fs.realpathSync(path.join(sourceDir, 'CLAUDE.md'));
    if (!isInside(file, sourceDir) || !fs.statSync(file).isFile()) return '';
    return fs.readFileSync(file, 'utf8').slice(0, PROJECT_GUIDE_LIMIT).trim();
  } catch {
    return '';
  }
}

function instructionsFor({ snapshotFile, sourceDir }) {
  const guide = readProjectGuide(sourceDir);
  const lines = [
    '너는 Project Flow Viewer 화면의 질문 도우미다. 사람이 프로젝트 흐름도(Mermaid)를 보다가 묻는 질문에 답한다.',
    '- 답은 설명으로만 한다. 쓸 수 있는 도구는 Read·Grep·Glob뿐이고, 파일을 만들거나 고치지 않는다.',
    `- 흐름도 원본: ${snapshotFile}. 섹션 제목은 "## <경로> | <표시명>"이고, 섹션마다 mermaid 블록과 선택적 steps 블록(노드 ID별 설명 JSON)이 있다. 파일이 크므로 Grep으로 필요한 섹션만 찾아 읽는다.`,
    ...(sourceDir ? [
      `- 프로젝트 소스: 작업 폴더(${sourceDir}) 전체. 흐름도에 적힌 동작을 코드로 확인해서 답하고, 근거가 된 파일 경로와 함수 이름을 함께 적는다.`,
    ] : ['- 이번에는 프로젝트 소스 없이 흐름도 원본만 읽을 수 있다. 코드로 확인할 수 없는 부분은 "흐름도 기준"이라고 밝힌다.']),
    '- .env·키 파일 같은 비밀값 파일은 읽을 수 없게 막혀 있다. 비밀값이 필요한 질문이면 어디에 쓰이는지만 설명한다.',
    '- 코드에서 확인한 것과 흐름도에만 적힌 것을 구분해서 말한다. 확인하지 못한 것은 추측하지 말고 모른다고 한다.',
    '- 질문과 같은 언어로, 업무 담당자도 읽을 수 있게 짧은 문단과 목록으로 답한다.',
    '- refs에는 답과 관련해 화면에서 볼 위치를 최대 6개 넣는다. flow는 흐름도 원본 섹션 제목에서 " | " 앞 경로를 글자 그대로(전체 구조는 "전체 구조"), node는 그 섹션 mermaid의 노드 ID(예: B, C2)다. 노드 ID가 확실하지 않으면 node를 비운다.',
    ...(guide ? ['', '[프로젝트 지침 — 작업 폴더의 CLAUDE.md. 용어·구조를 이해하는 데 참고한다]', guide] : []),
  ];
  return lines.join('\n');
}

function plainLabel(label) {
  return String(label || '').split(/<br\s*\/?>/i)
    .map((line) => line.replace(/<[^>]+>/g, '').replace(/#quot;/g, '"').trim())
    .filter(Boolean)
    .join(' · ');
}

function findDiagram(diagrams, flow) {
  return diagrams.find((diagram) => diagram.title === flow)
    || diagrams.find((diagram) => `${diagram.title} | ${diagram.displayName}` === flow)
    || null;
}

/** 화면에서 넘긴 맥락(흐름 제목·노드 ID)을 원본에서 다시 찾아, 단계 설명까지 질문 앞에 붙인다. */
function composePrompt({ question, context }, diagrams) {
  const parts = [];
  let defaultQuestion = '';
  if (context && context.flow) {
    const diagram = findDiagram(diagrams, context.flow);
    const heading = diagram ? `${diagram.title} | ${diagram.displayName}` : context.flow;
    parts.push('[화면에서 보고 있는 것]', `흐름: ${heading}`);
    defaultQuestion = '이 흐름이 실제 코드에서 어떻게 동작하는지 설명해 줘.';
    if (context.node) {
      const node = diagram ? nodeDefinitions(diagram.mermaidCode).find((item) => item.id === context.node) : null;
      parts.push(`단계: ${context.node}${node ? ` · ${plainLabel(node.label)}` : ''}`);
      defaultQuestion = '이 단계가 실제 코드에서 어떻게 동작하는지 설명해 줘.';
      const step = context.withStep && diagram && diagram.steps ? diagram.steps[context.node] : null;
      if (step) {
        parts.push('단계 설명(흐름도에 적힌 것):', `- 여기서 일어나는 일: ${step.what}`);
        if (step.records) parts.push(`- 기록에 남는 말: ${step.records.map((r) => (r.when ? `${r.when}: ${r.text}` : r.text)).join(' / ')}`);
        if (step.code) parts.push(`- 담당 코드: ${step.code.map((c) => (c.file ? `${c.name} (${c.file})` : c.name)).join(', ')}`);
      }
    }
    parts.push('');
  }
  parts.push('[질문]', question || defaultQuestion);
  return parts.join('\n');
}

/* ——— 실행 결과 읽기 ——— */

function failCode(message) {
  const text = String(message || '');
  if (/unknown option|unknown argument|did you mean/i.test(text)) return 'cli_outdated';
  if (/no conversation found|session .*not found/i.test(text)) return 'session_lost';
  if (/not logged in|logged out|\/login|log ?in again|sign in|authenticat|unauthori[sz]ed|\b401\b|time limit and cannot be renewed/i.test(text)) return 'not_logged_in';
  if (/usage limit|rate limit|too many requests|\b429\b/i.test(text)) return 'rate_limited';
  return 'cli_error';
}

function cleanText(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function normalizeAnswer(value, fallbackText) {
  const answer = cleanText(value && value.answer, 20000) || cleanText(fallbackText, 20000);
  const refs = (Array.isArray(value && value.refs) ? value.refs : [])
    .map((ref) => ({ flow: cleanText(ref && ref.flow, 500), node: cleanText(ref && ref.node, 64), note: cleanText(ref && ref.note, 300) }))
    .filter((ref) => ref.flow)
    .slice(0, 8)
    .map((ref) => Object.fromEntries(Object.entries(ref).filter(([, v]) => v)));
  return { answer, refs };
}

function parseResult(event) {
  if (event.structured_output && typeof event.structured_output === 'object') {
    return normalizeAnswer(event.structured_output, String(event.result || ''));
  }
  const text = String(event.result || '');
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  for (const candidate of [text, fence && fence[1], text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)]) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && typeof value.answer === 'string') return normalizeAnswer(value, '');
    } catch {
      // 다음 후보
    }
  }
  return normalizeAnswer(null, text);
}

function shortText(value, limit = 48) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** 도구 사용 한 번을 사람이 읽는 진행 문구로. */
function describeTool(name, input, { snapshotDir, sourceDir }) {
  const value = input || {};
  if (name === 'Read') {
    const file = String(value.file_path || '');
    if (snapshotDir && isInside(file, snapshotDir)) return '흐름도 원본 읽는 중';
    if (/[\\/]tool-results[\\/]/.test(file)) return '긴 파일의 나머지 읽는 중';
    const shown = sourceDir && isInside(file, sourceDir) ? path.relative(sourceDir, file) : path.basename(file);
    return `${shown || '파일'} 읽는 중`;
  }
  if (name === 'Grep') return `"${shortText(value.pattern, 32)}" 찾는 중`;
  if (name === 'Glob') return `${shortText(value.pattern, 32)} 파일 목록 보는 중`;
  return `${name} 실행 중`;
}

/* ——— 요청 검사 ——— */

function isLocalHost(request) {
  const port = request.socket && request.socket.localPort;
  const host = String(request.headers.host || '').toLowerCase();
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function isSameOrigin(request) {
  const origin = request.headers.origin;
  return !origin || origin === `http://${request.headers.host}`;
}

function tokenMatches(given, token) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let raw = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > BODY_LIMIT) {
        reject(new Error('too_large'));
        request.destroy();
      }
    });
    request.on('end', () => resolve(raw));
    request.on('error', reject);
  });
}

/** 받은 질문을 검사해 { question, session, context } 또는 { error }. */
function validateAsk(body) {
  if (!body || typeof body !== 'object') return { error: '요청 형식이 맞지 않습니다.' };
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (question.length > QUESTION_LIMIT) return { error: `질문은 ${QUESTION_LIMIT}자까지 받습니다.` };
  let session = null;
  if (body.session !== undefined && body.session !== null && body.session !== '') {
    if (typeof body.session !== 'string' || !SESSION_PATTERN.test(body.session)) return { error: '이어 묻기 대화 ID가 올바르지 않습니다.' };
    session = body.session;
  }
  let context = null;
  if (body.context !== undefined && body.context !== null) {
    const { flow, node, withStep } = body.context;
    if (typeof flow !== 'string' || !flow.trim() || flow.length > 500) return { error: '질문 맥락의 흐름 이름이 올바르지 않습니다.' };
    if (node !== undefined && node !== null && (typeof node !== 'string' || !NODE_ID_PATTERN.test(node))) {
      return { error: '질문 맥락의 노드 ID가 올바르지 않습니다.' };
    }
    context = { flow: flow.trim(), node: node || null, withStep: withStep === true };
  }
  if (!question && !context) return { error: '질문을 입력해 주세요.' };
  return { question, session, context };
}

/* ——— 묻기 기능 하나 ——— */

/**
 * @param {object} options
 * @param {boolean} [options.enabled]  FLOW_ASK=off이면 false
 * @param {string}  options.diagramPath 흐름도 원본 경로
 * @param {Function} options.parseDiagrams 흐름도 Markdown → 섹션 목록(server.js의 파서)
 * @param {string}  options.viewerDir   뷰어 저장소 폴더(기본 예시 판별용)
 * @param {string}  [options.claudeBin] FLOW_CLAUDE_BIN
 * @param {string}  [options.sourceDir] FLOW_SOURCE_DIR
 * @param {number}  [options.timeoutMs]
 * @param {number}  [options.maxRunning]
 * @param {object}  [options.env]       자식 CLI에 넘길 환경(기본 process.env)
 */
function createAsk(options) {
  const enabled = options.enabled !== false;
  const token = options.token || crypto.randomBytes(16).toString('hex');
  const timeoutMs = options.timeoutMs || 5 * 60 * 1000;
  const maxRunning = options.maxRunning || 2;
  const running = new Set();
  let snapshotDir = null;

  const source = () => resolveSource({ explicit: options.sourceDir, diagramPath: options.diagramPath, viewerDir: options.viewerDir });
  const findCli = () => findClaude(options.claudeBin);
  const env = () => cliEnv(options.env || process.env);

  function sourceInfo() {
    const found = source();
    return {
      configured: Boolean(found.dir),
      via: found.via,
      name: found.dir ? path.basename(found.dir) : null,
      path: found.dir,
      problem: found.problem || null,
    };
  }

  function runCli(cli, args) {
    return new Promise((resolve) => {
      execFile(cli.cmd, [...cli.args, ...args], { encoding: 'utf8', timeout: 15000, env: env(), windowsHide: true },
        (error, stdout) => resolve(error ? null : String(stdout || '')));
    });
  }

  // 상태 확인은 CLI를 두 번 띄우므로, 동시에 여러 번 와도 진행 중인 확인 하나를 같이 쓰고 잠깐 기억한다.
  let statusCache = null;
  function status() {
    if (statusCache && (statusCache.pending || Date.now() - statusCache.at < STATUS_TTL_MS)) return statusCache.promise;
    const entry = { pending: true, at: 0, promise: null };
    entry.promise = checkStatus().finally(() => {
      entry.pending = false;
      entry.at = Date.now();
    });
    statusCache = entry;
    return entry.promise;
  }

  async function checkStatus() {
    const sourceState = sourceInfo();
    const cli = findCli();
    if (!cli) return { ready: false, code: 'cli_missing', source: sourceState };
    const [versionOut, authOut] = await Promise.all([runCli(cli, ['--version']), runCli(cli, ['auth', 'status', '--json'])]);
    const version = versionOut ? versionOut.trim().split('\n')[0] : null;
    let auth = null;
    try {
      auth = authOut ? JSON.parse(authOut) : null;
    } catch {
      auth = null;
    }
    // auth status가 없는 예전 CLI는 실제 질문에서 로그인 여부가 드러난다. "로그인됨"이어도 만료일 수 있어 실패 문구로 다시 가린다.
    if (auth && auth.loggedIn === false) return { ready: false, code: 'not_logged_in', version, source: sourceState };
    return { ready: true, version, source: sourceState };
  }

  function writeSnapshot() {
    if (!snapshotDir) snapshotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-viewer-ask-'));
    const file = path.join(snapshotDir, 'diagrams.md');
    fs.copyFileSync(options.diagramPath, file);
    return file;
  }

  function buildArgs({ instructions, sourceDir, session }) {
    const args = ['-p', '--output-format', 'stream-json', '--verbose',
      '--restricted',
      '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--tools', 'Read,Grep,Glob',
      '--permission-prompts', 'none',
      '--settings', JSON.stringify({ permissions: { deny: SECRET_FILE_RULES } }),
      '--json-schema', JSON.stringify(ANSWER_SCHEMA),
      '--append-system-prompt', instructions];
    // 소스 폴더가 작업 폴더이고, 흐름도 사본 폴더는 읽기만 하도록 함께 연다. 소스가 없으면 사본 폴더가 작업 폴더다.
    if (sourceDir) args.push('--add-dir', snapshotDir);
    if (session) args.push('--resume', session);
    return args;
  }

  function ask(request, response, input) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    const send = (event, data) => {
      if (!response.writableEnded) response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const finish = (event, data) => {
      send(event, data);
      response.end();
    };

    const cli = findCli();
    if (!cli) return finish('failure', { code: 'cli_missing', message: 'Claude Code CLI를 찾지 못했습니다.' });
    if (running.size >= maxRunning) return finish('failure', { code: 'busy', message: '다른 질문이 아직 진행 중입니다.' });

    let prompt;
    let snapshotFile;
    try {
      snapshotFile = writeSnapshot();
      const diagrams = options.parseDiagrams(fs.readFileSync(options.diagramPath, 'utf8'));
      prompt = composePrompt(input, diagrams);
    } catch (error) {
      return finish('failure', { code: 'cli_error', message: `흐름도 원본을 읽지 못했습니다: ${error.message}` });
    }
    const found = source();
    const sourceDir = found.dir;
    const cwd = sourceDir || snapshotDir;
    const args = buildArgs({ instructions: instructionsFor({ snapshotFile, sourceDir }), sourceDir, session: input.session });

    const started = Date.now();
    const child = spawn(cli.cmd, [...cli.args, ...args], { cwd, env: env(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    running.add(child);
    const filesRead = new Set();
    let buffer = '';
    let stderr = '';
    let done = false;
    let lastProgress = '';

    const end = (event, data) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (event === 'answer') {
        // 답을 낸 CLI는 대화 기록을 마저 쓰고 스스로 끝난다(이어 묻기에 필요). 남아 있을 때만 정리한다.
        setTimeout(() => { if (child.exitCode === null) child.kill(); }, 10000).unref();
      } else if (child.exitCode === null) {
        child.kill();
      }
      finish(event, data);
    };
    const fail = (message, code = failCode(message)) => end('failure', { code, message: shortText(message, 400) });
    const timer = setTimeout(() => fail(`${Math.round(timeoutMs / 1000)}초 안에 답이 오지 않아 멈췄습니다.`, 'timeout'), timeoutMs);

    send('start', { source: sourceInfo() });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (event.type === 'assistant') {
          for (const content of (event.message && event.message.content) || []) {
            if (content.type !== 'tool_use') continue;
            if (content.name === 'Read' && content.input && content.input.file_path) filesRead.add(content.input.file_path);
            const text = describeTool(content.name, content.input, { snapshotDir, sourceDir });
            if (text !== lastProgress) {
              lastProgress = text;
              send('progress', { text });
            }
          }
        }
        if (event.type === 'result') {
          if (event.is_error) {
            fail(String(event.result || event.subtype || 'Claude Code가 오류를 알렸습니다.'));
          } else {
            end('answer', {
              ...parseResult(event),
              session: event.session_id || input.session || null,
              meta: { seconds: Math.round((Date.now() - started) / 1000), filesRead: filesRead.size },
            });
          }
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on('error', (error) => fail(error.message));
    child.on('close', (code) => {
      running.delete(child);
      fail(stderr.trim() || `Claude Code가 답 없이 끝났습니다(종료 코드 ${code}).`);
    });
    // 탭을 닫거나 멈추기를 누르면 CLI도 멈춘다(요청 본문을 다 읽으면 request 'close'가 바로 오므로 response를 본다).
    response.on('close', () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        child.kill();
      }
    });
    return undefined;
  }

  /** /api/ask* 요청 처리. 이 경로가 아니면 false. */
  async function route(request, response, requestUrl) {
    if (!requestUrl.pathname.startsWith('/api/ask')) return false;
    if (!enabled) {
      sendJson(response, 404, { error: '질문 기능이 꺼져 있습니다(FLOW_ASK=off).' });
      return true;
    }
    if (!isLocalHost(request) || !isSameOrigin(request) || !tokenMatches(request.headers['x-flow-viewer-token'], token)) {
      sendJson(response, 403, { error: '이 뷰어 화면에서 보낸 요청만 받습니다.' });
      return true;
    }
    if (requestUrl.pathname === '/api/ask/status' && request.method === 'GET') {
      sendJson(response, 200, await status());
      return true;
    }
    if (requestUrl.pathname === '/api/ask' && request.method === 'POST') {
      let body;
      try {
        body = JSON.parse(await readBody(request));
      } catch (error) {
        sendJson(response, error.message === 'too_large' ? 413 : 400, { error: '요청 본문을 읽지 못했습니다.' });
        return true;
      }
      const input = validateAsk(body);
      if (input.error) {
        sendJson(response, 400, { error: input.error });
        return true;
      }
      ask(request, response, input);
      return true;
    }
    sendJson(response, 404, { error: '없는 경로입니다.' });
    return true;
  }

  /** 이 컴퓨터 주소로 받은 화면에만 토큰을 넣는다. 꺼져 있거나 다른 주소면 빈 문자열(질문창 없음). */
  function pageScript(request) {
    if (!enabled || !isLocalHost(request)) return '';
    return `<script>window.FLOW_VIEWER_ASK = ${JSON.stringify({ token }).replace(/</g, '\\u003c')};</script>`;
  }

  function close() {
    running.forEach((child) => child.kill());
    running.clear();
    if (snapshotDir) {
      fs.rmSync(snapshotDir, { recursive: true, force: true });
      snapshotDir = null;
    }
  }

  return { enabled, token, route, pageScript, status, sourceInfo, close };
}

module.exports = {
  ANSWER_SCHEMA,
  cliEnv,
  composePrompt,
  createAsk,
  failCode,
  findClaude,
  parseResult,
  resolveSource,
  validateAsk,
};

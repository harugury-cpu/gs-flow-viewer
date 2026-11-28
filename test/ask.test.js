const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createServer } = require('../server');
const { failCode, parseResult, resolveSource } = require('../ask-runner');

const FAKE_CLI = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const VIEWER_DIR = path.join(__dirname, '..');

const MARKDOWN = [
  '## 전체 구조',
  '',
  '```mermaid',
  'flowchart TD',
  '  A[create-order.ts] --> B[worker.py]',
  '```',
  '',
  '## src/orders/create-order.ts | 주문 생성',
  '',
  '```mermaid',
  'flowchart TD',
  '  A[주문 요청] --> B{입력이 유효한가?}',
  '  B -- 예 --> C[주문 저장]',
  '```',
  '',
  '```steps',
  '{ "B": { "what": "수량이 0이면 오류로 보내요.", "code": [{ "name": "validateOrder", "file": "src/orders/validate.ts" }] } }',
  '```',
].join('\n');

/** 임시 프로젝트(git 저장소 모양): <root>/.git, <root>/docs/diagrams.md */
function makeProject(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-ask-test-')));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'docs'));
  const diagramPath = path.join(root, 'docs', 'diagrams.md');
  fs.writeFileSync(diagramPath, MARKDOWN);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, diagramPath, record: path.join(root, 'record.jsonl') };
}

async function startServer(t, ask, fakeEnv = {}) {
  const server = createServer({
    ask: {
      claudeBin: FAKE_CLI,
      viewerDir: VIEWER_DIR,
      sourceDir: '',
      env: { ...process.env, ...fakeEnv },
      ...ask,
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const page = await (await fetch(`${base}/`)).text();
  const token = (/"token":"([0-9a-f]+)"/.exec(page) || [])[1];
  return { server, base, page, token };
}

async function ask(base, token, body, headers = {}) {
  const response = await fetch(`${base}/api/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Flow-Viewer-Token': token, ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  const events = text.split('\n\n').filter(Boolean).map((block) => ({
    event: (/^event: (.+)$/m.exec(block) || [])[1],
    data: JSON.parse((/^data: (.+)$/m.exec(block) || [])[1] || '{}'),
  }));
  return { status: response.status, events, last: events[events.length - 1] };
}

function readRecords(file) {
  return fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

test('이 컴퓨터 주소로 받은 화면에만 질문 토큰을 넣고, 꺼져 있으면 넣지 않는다', async (t) => {
  const project = makeProject(t);
  const on = await startServer(t, { diagramPath: project.diagramPath });
  assert.match(on.token, /^[0-9a-f]{32}$/);

  const port = new URL(on.base).port;
  const http = require('node:http');
  // 다른 이름(예: DNS 재바인딩)으로 들어온 요청에는 토큰 없는 화면을 준다.
  const foreignPage = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: `evil.example:${port}` } }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve(body));
    }).on('error', reject);
  });
  assert.doesNotMatch(foreignPage, /FLOW_VIEWER_ASK/);
  assert.match(foreignPage, /id="diagramMount"/);

  const off = await startServer(t, { diagramPath: project.diagramPath, enabled: false });
  assert.doesNotMatch(off.page, /FLOW_VIEWER_ASK/);
  const status = await fetch(`${off.base}/api/ask/status`, { headers: { 'X-Flow-Viewer-Token': 'x' } });
  assert.equal(status.status, 404);
});

test('토큰이 없거나 틀리거나, 다른 origin·Host에서 온 질문은 403으로 거절한다', async (t) => {
  const project = makeProject(t);
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_RECORD: project.record });

  const noToken = await fetch(`${base}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"question":"x"}' });
  assert.equal(noToken.status, 403);
  assert.equal((await ask(base, 'f'.repeat(32), { question: 'x' })).status, 403);
  assert.equal((await ask(base, token, { question: 'x' }, { Origin: 'http://evil.example' })).status, 403);
  const status = await fetch(`${base}/api/ask/status`);
  assert.equal(status.status, 403);
  // 거절된 요청으로는 CLI가 한 번도 실행되지 않는다.
  assert.equal(fs.existsSync(project.record), false);

  const ok = await ask(base, token, { question: 'x' }, { Origin: base });
  assert.equal(ok.last.event, 'answer');
});

test('CLI가 없으면 상태와 질문 모두 cli_missing으로 알린다', async (t) => {
  const project = makeProject(t);
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath, claudeBin: path.join(project.root, '없는-claude') });
  const status = await (await fetch(`${base}/api/ask/status`, { headers: { 'X-Flow-Viewer-Token': token } })).json();
  assert.equal(status.ready, false);
  assert.equal(status.code, 'cli_missing');
  const result = await ask(base, token, { question: '흐름 알려 줘' });
  assert.deepEqual([result.last.event, result.last.data.code], ['failure', 'cli_missing']);
});

test('로그인이 안 됐거나 만료됐으면 not_logged_in으로 알린다(상태가 로그인됨이어도 실제 실패로 가린다)', async (t) => {
  const project = makeProject(t);
  const loggedOut = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_MODE: 'logged_out' });
  const status = await (await fetch(`${loggedOut.base}/api/ask/status`, { headers: { 'X-Flow-Viewer-Token': loggedOut.token } })).json();
  assert.deepEqual([status.ready, status.code, status.version], [false, 'not_logged_in', '9.9.9 (Claude Code)']);

  const expired = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_MODE: 'not_logged_in' });
  const expiredStatus = await (await fetch(`${expired.base}/api/ask/status`, { headers: { 'X-Flow-Viewer-Token': expired.token } })).json();
  assert.equal(expiredStatus.ready, true);
  const result = await ask(expired.base, expired.token, { question: '흐름 알려 줘' });
  assert.deepEqual([result.last.event, result.last.data.code], ['failure', 'not_logged_in']);
});

test('읽기 도구만 주고 설정 파일·훅 없이(--restricted) 실행하며, 흐름도가 들어 있는 저장소를 작업 폴더로 쓴다', async (t) => {
  const project = makeProject(t);
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath },
    { FAKE_CLAUDE_RECORD: project.record, CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli' });
  const result = await ask(base, token, { question: '주문은 어디서 저장돼?' });
  assert.equal(result.last.event, 'answer');

  const [run] = readRecords(project.record);
  const valueAfter = (flag) => run.argv[run.argv.indexOf(flag) + 1];
  assert.equal(run.cwd, project.root);
  // 받은 저장소의 .claude/settings.json 훅이 질문마다 실행되지 않게 설정 파일을 읽지 않는 모드로 실행한다.
  assert.ok(run.argv.includes('--restricted'));
  assert.equal(run.argv.includes('--setting-sources'), false);
  assert.equal(valueAfter('--tools'), 'Read,Grep,Glob');
  const deny = JSON.parse(valueAfter('--settings')).permissions.deny;
  assert.ok(deny.includes('Read(**/.env)') && deny.includes('Read(**/*.pem)'), deny.join(', '));
  assert.equal(valueAfter('--permission-prompts'), 'none');
  assert.equal(valueAfter('--mcp-config'), '{"mcpServers":{}}');
  assert.ok(run.argv.includes('--strict-mcp-config'));
  for (const flag of ['--allowedTools', '--allowed-tools', '--bare', '--dangerously-skip-permissions']) {
    assert.equal(run.argv.includes(flag), false, `${flag}가 들어가면 안 됨`);
  }
  // 흐름도 사본 폴더는 --add-dir로 읽기만 열고, 지침에 그 경로와 소스 폴더를 적는다.
  const snapshotDir = valueAfter('--add-dir');
  assert.match(valueAfter('--append-system-prompt'), new RegExp(`흐름도 원본: ${snapshotDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(valueAfter('--append-system-prompt'), /프로젝트 소스: 작업 폴더/);

  // 뷰어를 Claude Code 세션 안에서 띄워도 자식 CLI는 그 세션 안이라고 여기지 않는다.
  assert.equal(run.nested, false);
});

test('흐름도가 뷰어의 기본 예시면 읽을 소스 없이 흐름도 사본 폴더에서 답한다', async (t) => {
  const record = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-ask-rec-')), 'record.jsonl');
  t.after(() => fs.rmSync(path.dirname(record), { recursive: true, force: true }));
  const example = path.join(VIEWER_DIR, 'diagrams.md');
  const { base, token } = await startServer(t, { diagramPath: example }, { FAKE_CLAUDE_RECORD: record });
  const status = await (await fetch(`${base}/api/ask/status`, { headers: { 'X-Flow-Viewer-Token': token } })).json();
  assert.deepEqual([status.source.configured, status.source.via], [false, 'example']);

  await ask(base, token, { question: '알림은 언제 가?' });
  const [run] = readRecords(record);
  assert.ok(fs.existsSync(path.join(run.cwd, 'diagrams.md')), '작업 폴더에 흐름도 사본이 있어야 함');
  assert.equal(run.argv.includes('--add-dir'), false);
  assert.match(run.argv[run.argv.indexOf('--append-system-prompt') + 1], /흐름도 원본만 읽을 수 있다/);
});

test('읽을 프로젝트: FLOW_SOURCE_DIR가 우선이고, 없는 폴더면 문제로 알린다', (t) => {
  const project = makeProject(t);
  assert.deepEqual(resolveSource({ explicit: '', diagramPath: project.diagramPath, viewerDir: VIEWER_DIR }),
    { dir: project.root, via: 'diagrams' });
  const docs = path.join(project.root, 'docs');
  assert.deepEqual(resolveSource({ explicit: docs, diagramPath: project.diagramPath, viewerDir: VIEWER_DIR }),
    { dir: docs, via: 'env' });
  const missing = resolveSource({ explicit: path.join(project.root, '없음'), diagramPath: project.diagramPath, viewerDir: VIEWER_DIR });
  assert.equal(missing.dir, null);
  assert.match(missing.problem, /FLOW_SOURCE_DIR 폴더를 찾지 못했습니다/);
});

test('단계 물어보기는 흐름·단계 이름·단계 설명을 원본에서 찾아 질문 앞에 붙인다', async (t) => {
  const project = makeProject(t);
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_RECORD: project.record });
  await ask(base, token, { question: '', context: { flow: 'src/orders/create-order.ts', node: 'B', withStep: true } });
  const [run] = readRecords(project.record);
  assert.match(run.stdin, /흐름: src\/orders\/create-order\.ts \| 주문 생성/);
  assert.match(run.stdin, /단계: B · 입력이 유효한가\?/);
  assert.match(run.stdin, /여기서 일어나는 일: 수량이 0이면 오류로 보내요\./);
  assert.match(run.stdin, /담당 코드: validateOrder \(src\/orders\/validate\.ts\)/);
  // 질문을 비워 보내면 단계 기본 질문을 쓴다.
  assert.match(run.stdin, /\[질문\]\n이 단계가 실제 코드에서 어떻게 동작하는지 설명해 줘\./);
});

test('답·관련 위치·대화 ID를 넘기고, 이어 묻기는 같은 대화로 --resume 한다', async (t) => {
  const project = makeProject(t);
  const refs = [{ flow: 'src/orders/create-order.ts', node: 'B', note: '분기' }];
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath },
    { FAKE_CLAUDE_RECORD: project.record, FAKE_CLAUDE_REFS: JSON.stringify(refs) });
  const first = await ask(base, token, { question: '처음 질문' });
  assert.deepEqual(first.events.map((item) => item.event).filter((name, i, all) => all.indexOf(name) === i), ['start', 'progress', 'answer']);
  assert.ok(first.events.some((item) => item.event === 'progress' && item.data.text === '흐름도 원본 읽는 중'));
  assert.ok(first.events.some((item) => item.event === 'progress' && item.data.text === 'server.js 읽는 중'));
  const answer = first.last.data;
  assert.match(answer.answer, /가짜 답입니다/);
  assert.deepEqual(answer.refs, refs);
  assert.match(answer.session, /^[0-9a-f-]{36}$/);
  assert.equal(answer.meta.filesRead, 2);

  const second = await ask(base, token, { question: '이어서', session: answer.session });
  assert.equal(second.last.data.session, answer.session);
  const runs = readRecords(project.record);
  assert.equal(runs[0].argv.includes('--resume'), false);
  assert.equal(runs[1].argv[runs[1].argv.indexOf('--resume') + 1], answer.session);
});

test('잘못된 질문 요청은 CLI를 실행하지 않고 400으로 거절한다', async (t) => {
  const project = makeProject(t);
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_RECORD: project.record });
  for (const body of [
    { question: '' },
    { question: 'x', session: '--dangerously-skip-permissions' },
    { question: 'x'.repeat(4001) },
    { question: 'x', context: { flow: 'a', node: '--tools' } },
  ]) {
    assert.equal((await ask(base, token, body)).status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal(fs.existsSync(project.record), false);
});

test('답이 오지 않으면 정한 시간에 CLI를 멈추고 timeout으로 알린다', async (t) => {
  const project = makeProject(t);
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath, timeoutMs: 400 }, { FAKE_CLAUDE_MODE: 'hang' });
  const started = Date.now();
  const result = await ask(base, token, { question: '오래 걸리는 질문' });
  assert.deepEqual([result.last.event, result.last.data.code], ['failure', 'timeout']);
  assert.ok(Date.now() - started < 5000);
});

test('예전 대화를 찾지 못하면 session_lost, 구조화 출력이 없으면 글 속 JSON을 읽는다', async (t) => {
  const project = makeProject(t);
  const lost = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_MODE: 'resume_lost' });
  const result = await ask(lost.base, lost.token, { question: '이어서', session: '11111111-2222-3333-4444-555555555555' });
  assert.deepEqual([result.last.event, result.last.data.code], ['failure', 'session_lost']);

  const text = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_MODE: 'text' });
  const answer = await ask(text.base, text.token, { question: '질문' });
  assert.match(answer.last.data.answer, /가짜 답입니다/);
});

test('CLI 실패 문구를 원인별로 나눈다', () => {
  assert.equal(failCode('Failed to authenticate: this login reached its time limit and cannot be renewed.'), 'not_logged_in');
  assert.equal(failCode('Not logged in · Please run /login'), 'not_logged_in');
  assert.equal(failCode("error: unknown option '--permission-prompts'"), 'cli_outdated');
  assert.equal(failCode('No conversation found with session ID: abc'), 'session_lost');
  assert.equal(failCode('API Error: 429 rate limit'), 'rate_limited');
  assert.equal(failCode('something else'), 'cli_error');
  assert.deepEqual(parseResult({ result: '그냥 글' }), { answer: '그냥 글', refs: [] });
});

test('상태 확인이 한꺼번에 와도 CLI는 한 번만 확인한다', async (t) => {
  const project = makeProject(t);
  const count = path.join(project.root, 'count.txt');
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_COUNT: count });
  const results = await Promise.all(Array.from({ length: 10 }, () => fetch(`${base}/api/ask/status`, { headers: { 'X-Flow-Viewer-Token': token } })
    .then((response) => response.json())));
  assert.ok(results.every((status) => status.ready === true));
  // --version 한 번 + auth status 한 번
  assert.equal(fs.readFileSync(count, 'utf8').trim().split('\n').length, 2);
});

test('주소로 읽을 수 없는 Host는 400으로 거절하고 서버는 계속 동작한다', async (t) => {
  const project = makeProject(t);
  const { base } = await startServer(t, { diagramPath: project.diagramPath });
  const net = require('node:net');
  const { port } = new URL(base);
  const reply = await new Promise((resolve, reject) => {
    const socket = net.connect(Number(port), '127.0.0.1', () => socket.end('GET / HTTP/1.1\r\nHost: a b\r\nConnection: close\r\n\r\n'));
    let data = '';
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
  });
  assert.match(reply, /^HTTP\/1\.1 400/);
  assert.equal((await fetch(`${base}/diagrams.json`)).status, 200);
});

test('화면은 nonce가 붙은 스크립트와 이 서버로만 요청하도록 CSP를 건다', async (t) => {
  const project = makeProject(t);
  const response = await fetch(`${(await startServer(t, { diagramPath: project.diagramPath })).base}/`);
  const csp = response.headers.get('content-security-policy');
  const nonce = (/'nonce-([^']+)'/.exec(csp) || [])[1];
  assert.ok(nonce);
  assert.match(csp, /connect-src 'self'/);
  const page = await response.text();
  const scripts = page.match(/<script\b[^>]*>/g);
  assert.ok(scripts.length >= 3);
  assert.ok(scripts.every((tag) => tag.includes(`nonce="${nonce}"`)), scripts.join(' '));
});

test('소스 폴더 맨 위 CLAUDE.md는 지침에 붙이고, 폴더 밖을 가리키는 링크는 따라가지 않는다', async (t) => {
  const project = makeProject(t);
  fs.writeFileSync(path.join(project.root, 'CLAUDE.md'), '# 주문 플랫폼 지침\n주문 ID는 ORD-로 시작한다.\n');
  const { base, token } = await startServer(t, { diagramPath: project.diagramPath }, { FAKE_CLAUDE_RECORD: project.record });
  await ask(base, token, { question: '주문 ID 규칙은?' });
  const [run] = readRecords(project.record);
  const instructions = run.argv[run.argv.indexOf('--append-system-prompt') + 1];
  assert.match(instructions, /\[프로젝트 지침 — 작업 폴더의 CLAUDE\.md/);
  assert.match(instructions, /주문 ID는 ORD-로 시작한다\./);

  const outside = makeProject(t);
  fs.writeFileSync(path.join(outside.root, 'secret-guide.md'), '바깥 비밀 지침');
  fs.rmSync(path.join(project.root, 'CLAUDE.md'));
  fs.symlinkSync(path.join(outside.root, 'secret-guide.md'), path.join(project.root, 'CLAUDE.md'));
  await ask(base, token, { question: '다시' });
  const second = readRecords(project.record)[1];
  assert.doesNotMatch(second.argv[second.argv.indexOf('--append-system-prompt') + 1], /바깥 비밀 지침/);
});

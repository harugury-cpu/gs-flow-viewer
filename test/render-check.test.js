const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const test = require('node:test');

const { SOURCE_MARKDOWN_PATH, createServer, parseDiagrams } = require('../server');
const { findBrowser, formatResult, runRenderCheck } = require('../scripts/render-check');

const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
const line = (x1, y1, x2, y2) => Array.from({ length: 41 }, (_, i) => ({ x: x1 + ((x2 - x1) * i) / 40, y: y1 + ((y2 - y1) * i) / 40 }));
const load = () => import('../public/render-check.mjs');

function request(server, { method = 'GET', pathname = '/', body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: pathname, method,
      headers: body ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('겹치지 않는 그림에서는 아무것도 찾지 않는다', async () => {
  const { findProblems } = await load();
  const problems = findProblems({
    direction: 'TD',
    nodes: [{ id: 'A', name: 'A', box: box(100, 0, 120, 40) }, { id: 'B', name: 'B', box: box(100, 120, 120, 40) }],
    edges: [{ from: 'A', to: 'B', points: line(160, 40, 160, 120) }],
    edgeLabels: [{ text: '예', box: box(150, 70, 20, 16) }],
    groupTitles: [{ text: 'Sheets', box: box(0, 0, 60, 14) }],
  });
  assert.deepEqual(problems, []);
});

test('글자가 가려지는 것은 문제로, 뒤로 지나가는 선과 긴 줄은 참고로 나눈다', async () => {
  const { findProblems } = await load();
  const problems = findProblems({
    direction: 'TD',
    nodes: [
      { id: 'A', name: 'A', box: box(100, 0, 120, 40) },
      { id: 'B', name: 'B', box: box(100, 300, 120, 40) },
      { id: 'M', name: 'M(가운데)', box: box(100, 150, 120, 40) },
      { id: 'N', name: 'N', box: box(200, 160, 120, 40) },
      { id: 'L', name: 'L(긴 라벨)', box: box(400, 0, 100, 40), shape: box(400, 0, 100, 40), label: box(380, 10, 140, 20) },
    ],
    edges: [
      { from: 'A', to: 'B', points: line(160, 40, 160, 300) },
      { from: 'A', to: 'N', points: line(120, 40, 20, 200) },
    ],
    edgeLabels: [{ text: '아니오', box: box(140, 160, 40, 16) }, { text: '예', box: box(60, 120, 20, 16) }],
    groupTitles: [{ text: 'Google Chat', box: box(130, 80, 60, 14) }],
  });
  const of = (kind) => problems.filter((item) => item.kind === kind);
  assert.equal(of('node-overlap').length, 1);
  assert.match(of('node-overlap')[0].text, /M\(가운데\)과\(와\) N/);
  assert.equal(of('label-cut')[0].level, '문제');
  assert.match(of('label-overlap')[0].text, /「아니오」이\(가\) 노드 M\(가운데\)에 가려집니다/);
  assert.match(of('edge-over-title')[0].text, /묶음 제목 「Google Chat」 위를 지나갑니다/);
  assert.equal(of('edge-over-title')[0].level, '문제');
  assert.match(of('edge-behind-node')[0].text, /A → B 선이 노드 M\(가운데\) 뒤로/);
  assert.equal(of('edge-behind-node')[0].level, '참고');
  assert.equal(of('edge-behind-node').length, 1, '양 끝 노드는 지나가는 것으로 세지 않는다');
});

test('마름모의 빈 모서리를 지나는 선은 세지 않고, 한 줄에 7개 이상이면 참고로 알린다', async () => {
  const { findProblems } = await load();
  const diamond = box(100, 100, 100, 100);
  const inDiamond = (point) => Math.abs(point.x - 150) + Math.abs(point.y - 150) <= 50;
  const row = Array.from({ length: 7 }, (_, i) => ({ id: `R${i}`, name: `R${i}`, box: box(i * 150, 400, 100, 40) }));
  const problems = findProblems({
    direction: 'TD',
    nodes: [{ id: 'D', name: 'D', box: diamond, hit: inDiamond }, ...row],
    edges: [{ from: 'X', to: 'Y', points: line(100, 112, 112, 100) }],
    edgeLabels: [],
    groupTitles: [],
  });
  assert.deepEqual(problems.map((item) => `${item.level}:${item.kind}`), ['참고:wide']);
  assert.match(problems[0].text, /한 줄에 노드가 7개/);
});

test('결과 글은 문제 있는 섹션만 적고 문제·참고 수를 따로 센다', () => {
  const result = { sections: [
    { heading: '전체 구조', problems: [] },
    { heading: 'a.ts | 가', problems: [{ level: '문제', text: '노드 A: 라벨이 잘립니다.' }, { level: '참고', text: '한 줄에 노드가 8개 놓입니다.' }] },
    { heading: 'b.ts | 나', problems: [{ level: '참고', text: '선이 노드 뒤로 지나갑니다.' }] },
  ] };
  const brief = formatResult(result);
  assert.deepEqual({ problems: brief.problems, notes: brief.notes }, { problems: 1, notes: 2 });
  assert.deepEqual(brief.lines, ['[문제] a.ts | 가', '  문제: 노드 A: 라벨이 잘립니다.', '  참고: 한 줄에 노드가 8개 놓입니다.',
    '[참고] b.ts | 나', '  참고: 선이 노드 뒤로 지나갑니다.', '그려 본 섹션 3개 · 고칠 문제 1건 · 참고 2건']);
  assert.equal(formatResult(result, { all: true }).lines[0], '[정상] 전체 구조');
});

test('평소 서버는 렌더링 검사 경로와 표시가 없고, 검사로 띄운 서버만 결과를 받는다', async () => {
  const plain = createServer({ ask: { enabled: false } });
  await new Promise((resolve) => plain.listen(0, '127.0.0.1', resolve));
  assert.equal((await request(plain, { method: 'POST', pathname: '/api/render-check', body: '{}' })).status, 405);
  assert.doesNotMatch((await request(plain)).text, /FLOW_VIEWER_RENDER_CHECK/);
  await new Promise((resolve) => plain.close(resolve));

  let received = null;
  const checking = createServer({ ask: { enabled: false }, renderCheck: (result) => { received = result; } });
  await new Promise((resolve) => checking.listen(0, '127.0.0.1', resolve));
  assert.match((await request(checking)).text, /window\.FLOW_VIEWER_RENDER_CHECK = true/);
  assert.equal((await request(checking, { method: 'POST', pathname: '/api/render-check', body: '{"sections":[]}' })).status, 200);
  assert.deepEqual(received, { sections: [] });
  assert.equal((await request(checking, { method: 'POST', pathname: '/api/render-check', body: '{깨진' })).status, 400);
  await new Promise((resolve) => checking.close(resolve));
});

test('실제 브라우저로 원본의 모든 섹션을 그려 본다', { skip: findBrowser() ? false : '브라우저 없음' }, async () => {
  // 서버가 고른 원본(로컬 원본이 있으면 그것, 없으면 기본 예시)을 그대로 검사한다.
  const expected = parseDiagrams(fs.readFileSync(SOURCE_MARKDOWN_PATH, 'utf8')).length;
  const result = await runRenderCheck({ browser: findBrowser(), timeoutSeconds: 60 });
  assert.equal(result.failure, undefined);
  assert.equal(result.sections.length, expected);
  assert.ok(result.sections.every((item) => !item.problems.some((problem) => problem.kind === 'render')));
  // 뷰어가 묶음 제목을 선 위 층에 그리고 가려진 엣지 라벨을 빈자리로 옮기므로, 두 가지는 남지 않아야 한다.
  const hidden = result.sections.flatMap((item) => item.problems.filter((problem) => ['edge-over-title', 'label-overlap'].includes(problem.kind))
    .map((problem) => `${item.heading}: ${problem.text}`));
  assert.deepEqual(hidden, []);
});

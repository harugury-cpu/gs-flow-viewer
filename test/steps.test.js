const assert = require('node:assert/strict');
const test = require('node:test');

const { collectStepsWarnings, parseDiagrams } = require('../server');

const FENCE = '```';

function section(heading, mermaidLines, tail = []) {
  return [`## ${heading}`, '', `${FENCE}mermaid`, ...mermaidLines, FENCE, '', ...tail, ''];
}

function stepsBlock(source) {
  return [`${FENCE}steps`, ...source.split('\n'), FENCE];
}

const OVERVIEW = section('전체 구조', ['flowchart TD', '  A[order.ts] --> B[worker.py]']);
const ORDER_MERMAID = [
  'flowchart TD',
  '  A["주문 요청<br/>웹에서 시작"] --> B{"입력이 유효한가?"}',
  '  B -- "아니오" --> C[오류 응답]',
  '  B -- "예" --> D[(주문 저장)]',
];

test('mermaid 뒤 steps 블록을 노드 ID별 설명으로 읽는다', () => {
  const steps = JSON.stringify({
    A: {
      what: '웹 주문 버튼을 누르면 들어와요.',
      records: [{ when: '시작', text: '주문 수신: <주문 ID>' }, { text: '기록만 있는 줄' }],
      code: [{ name: 'createOrder', file: 'src/orders/create-order.ts' }, { name: 'validate' }],
    },
    D: { what: '저장에 실패하면 다시 시도하지 않아요.' },
  }, null, 2);
  const markdown = [
    ...OVERVIEW,
    ...section('src/orders/create-order.ts | 주문 생성', ORDER_MERMAID, ['설명 문단은 무시된다.', '', ...stepsBlock(steps)]),
  ].join('\n');

  const [, order] = parseDiagrams(markdown);
  assert.deepEqual(order.steps, {
    A: {
      what: '웹 주문 버튼을 누르면 들어와요.',
      records: [{ when: '시작', text: '주문 수신: <주문 ID>' }, { text: '기록만 있는 줄' }],
      code: [{ name: 'createOrder', file: 'src/orders/create-order.ts' }, { name: 'validate' }],
    },
    D: { what: '저장에 실패하면 다시 시도하지 않아요.' },
  });
  assert.equal(order.stepsErrors, undefined);
  // steps 블록이 mermaid 코드에 섞여 들어가지 않는다.
  assert.equal(order.mermaidCode, ORDER_MERMAID.join('\n'));
});

test('steps 블록이 없는 섹션은 예전과 같은 모양 그대로다', () => {
  const markdown = [
    ...OVERVIEW,
    ...section('src/orders/create-order.ts | 주문 생성', ORDER_MERMAID),
    ...section('jobs/worker.py | 백그라운드 작업', ['flowchart TD', '  A[작업 수신] --> B[처리]'], stepsBlock('{"A": {"what": "1분마다 꺼내요."}}')),
  ].join('\n');

  const diagrams = parseDiagrams(markdown);
  assert.deepEqual(diagrams[0], {
    id: 'overview', title: '전체 구조', fileName: '전체 구조', displayName: '전체 구조',
    mermaidCode: OVERVIEW.slice(3, 5).join('\n'),
  });
  // 다음 섹션의 steps 블록이 앞 섹션으로 새어 들어오지 않는다.
  assert.deepEqual(Object.keys(diagrams[1]), ['id', 'title', 'fileName', 'displayName', 'mermaidCode']);
  assert.deepEqual(diagrams[2].steps, { A: { what: '1분마다 꺼내요.' } });
  assert.deepEqual(collectStepsWarnings(diagrams), []);
});

test('깨진 JSON은 그 섹션에 원본 행과 함께 문제로 남기고 다른 섹션은 그대로 읽는다', () => {
  const broken = ['{', '  "A": { "what": "첫 단계" }', '  "B": { "what": "쉼표 빠짐" }', '}'].join('\n');
  const markdown = [
    ...OVERVIEW,
    ...section('src/orders/create-order.ts | 주문 생성', ORDER_MERMAID, stepsBlock(broken)),
    ...section('jobs/worker.py | 백그라운드 작업', ['flowchart TD', '  A[작업 수신] --> B[처리]'], stepsBlock('{"B": {"what": "끝까지 처리해요."}}')),
  ].join('\n');

  const diagrams = parseDiagrams(markdown);
  const order = diagrams[1];
  assert.equal(order.steps, undefined);
  assert.equal(order.stepsErrors.length, 1);
  assert.match(order.stepsErrors[0], /JSON으로 읽지 못했습니다/);
  // 원본 Markdown에서 쉼표가 빠진 "B" 줄의 행 번호를 가리킨다.
  const brokenLine = markdown.split('\n').indexOf('  "B": { "what": "쉼표 빠짐" }') + 1;
  assert.match(order.stepsErrors[0], new RegExp(`원본 ${brokenLine}행`));
  assert.equal(order.mermaidCode, ORDER_MERMAID.join('\n'));
  assert.deepEqual(diagrams[2].steps, { B: { what: '끝까지 처리해요.' } });
  assert.deepEqual(collectStepsWarnings(diagrams), [`[단계 설명] src/orders/create-order.ts: ${order.stepsErrors[0]}`]);
});

test('그림에 없는 노드 키와 잘못된 항목은 문제로 드러내고 맞는 설명은 유지한다', () => {
  const steps = JSON.stringify({
    A: { what: '맞는 키', recrods: [] },
    Z: { what: '없는 노드' },
    B: { records: [{ text: 'what 없음' }] },
    C: { what: '기록 항목 오류', records: [{ when: '시작' }], code: 'processWebhook' },
  });
  const markdown = [
    ...OVERVIEW,
    ...section('src/orders/create-order.ts | 주문 생성', ORDER_MERMAID, stepsBlock(steps)),
  ].join('\n');

  const [, order] = parseDiagrams(markdown);
  assert.deepEqual(order.steps, { A: { what: '맞는 키' }, C: { what: '기록 항목 오류' } });
  const problems = order.stepsErrors.join('\n');
  assert.match(problems, /이 흐름에 없는 노드 ID: Z \(있는 ID: A, B, C, D\)/);
  assert.match(problems, /B: what\(여기서 일어나는 일\)이 비어/);
  assert.match(problems, /A: 읽지 않는 필드 recrods/);
  assert.match(problems, /C: records 1번째 항목을 읽지 못했습니다/);
  assert.match(problems, /C: code는 .* 배열이어야 합니다/);
});

test('steps 블록 두 개, 닫히지 않은 블록, 전체 구조의 블록을 알린다', () => {
  const markdown = [
    ...section('전체 구조', ['flowchart TD', '  A[order.ts] --> B[worker.py]'], stepsBlock('{"A": {"what": "전체"}}')),
    ...section('src/orders/create-order.ts | 주문 생성', ORDER_MERMAID, [
      ...stepsBlock('{"A": {"what": "첫 블록"}}'), '', ...stepsBlock('{"B": {"what": "두 번째 블록"}}'),
    ]),
    ...section('jobs/worker.py | 백그라운드 작업', ['flowchart TD', '  A[작업 수신] --> B[처리]'], [`${FENCE}steps`, '{"A": {"what": "닫는 줄 없음"}}']),
  ].join('\n');

  const [overview, order, worker] = parseDiagrams(markdown);
  assert.equal(overview.steps, undefined);
  assert.match(overview.stepsErrors[0], /전체 구조에서는 단계 설명을 표시하지 않습니다/);
  assert.deepEqual(order.steps, { A: { what: '첫 블록' } });
  assert.match(order.stepsErrors[0], /steps 블록이 2개/);
  assert.equal(worker.steps, undefined);
  assert.match(worker.stepsErrors[0], /닫히지 않았습니다/);
});

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { applySection, applySteps, checkDocument, loadSourceIndex, main, readEdges, readSections } = require('../scripts/diagrams');

const FENCE = '```';

function section(heading, mermaidLines, steps) {
  return [`## ${heading}`, '', `${FENCE}mermaid`, ...mermaidLines, FENCE, '',
    ...(steps ? [`${FENCE}steps`, JSON.stringify(steps, null, 2), FENCE, ''] : [])].join('\n');
}

const OVERVIEW = section('전체 구조', ['flowchart TD', '  A[create-order.ts] --> B[알림 발송]']);
const ORDER_MERMAID = [
  'flowchart TD',
  '  A["주문 요청"] --> B{"입력이 유효한가?"}',
  '  B -- "아니오" --> C[오류 응답]',
  '  B -- "예" --> D[(주문 저장)]',
  '  class A,B,C svc_apps_script',
  '  class D svc_database',
];
const ORDER_STEPS = {
  A: { what: '웹 주문 버튼을 누르면 들어옵니다.', code: [{ name: 'createOrder', file: 'create-order.ts' }] },
  B: { what: '주문자·상품·수량을 봅니다.', records: [{ when: '걸러짐', text: '주문 거절: 필수 정보 누락(<빠진 항목>)' }], code: [{ name: 'validateOrder' }] },
  C: { what: '오류로 끝납니다.' },
  D: { what: '저장에 실패하면 다시 시도하지 않습니다.' },
};
const ORDER = (steps = ORDER_STEPS, mermaid = ORDER_MERMAID) => section('src/orders/create-order.ts | 주문 생성', mermaid, steps);
const NOTIFY = section('src/notify/send.ts | 알림 발송', ['flowchart TD', '  A[알림 요청] --> B[전송]', '  class A,B svc_slack'],
  { A: { what: '주문이 저장되면 옵니다.' }, B: { what: '한 번만 보냅니다.', code: [{ name: 'sendNotice', file: 'send.ts' }] } });

function makeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-check-'));
  fs.mkdirSync(path.join(root, 'src', 'orders'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src', 'notify'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'orders', 'create-order.ts'),
    'export function createOrder() {}\nfunction validateOrder() { log(`주문 거절: 필수 정보 누락(${missing})`); }\n');
  fs.writeFileSync(path.join(root, 'src', 'notify', 'send.ts'), 'export function sendNotice() {}\n');
  fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), 'function onlyInDependency() {}\n');
  return root;
}

function check(parts, root) {
  return checkDocument(parts.join('\n'), { index: root ? loadSourceIndex(root) : null });
}

function messages(result, title) {
  const item = result.sections.find((entry) => entry.title === title);
  return { errors: item.errors.join('\n'), warnings: item.warnings.join('\n') };
}

test('형식이 맞고 이름·문구가 소스에 있으면 오류도 경고도 없다', () => {
  const root = makeProject();
  const result = check([OVERVIEW, ORDER(), NOTIFY], root);
  assert.deepEqual(result.document, []);
  assert.equal(result.summary.errors, 0, JSON.stringify(result.sections, null, 2));
  assert.equal(result.summary.warnings, 0, JSON.stringify(result.sections, null, 2));
  assert.deepEqual({ sections: result.summary.sections, withSteps: result.summary.withSteps }, { sections: 3, withSteps: 2 });
  fs.rmSync(root, { recursive: true, force: true });
});

test('없는 노드 ID · 소스에 없는 함수 이름 · 없는 파일을 오류로 잡는다', () => {
  const root = makeProject();
  const steps = {
    ...ORDER_STEPS,
    Z: { what: '없는 노드' },
    A: { what: '들어옵니다.', code: [{ name: 'noSuchFunction', file: 'create-order.ts' }] },
    C: { what: '끝', code: [{ name: 'x', file: 'missing.ts' }] },
    D: { what: '의존성 폴더의 이름은 소스가 아니다', code: [{ name: 'onlyInDependency' }] },
  };
  const { errors } = messages(check([OVERVIEW, ORDER(steps), NOTIFY], root), 'src/orders/create-order.ts');
  assert.match(errors, /이 흐름에 없는 노드 ID: Z/);
  assert.match(errors, /A: code의 이름 noSuchFunction이\(가\) create-order\.ts에 없습니다/);
  assert.match(errors, /C: code의 파일 missing\.ts/);
  assert.match(errors, /D: code의 이름 onlyInDependency/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('소스에 그대로 없는 기록 문구는 경고로 알린다', () => {
  const root = makeProject();
  const steps = { ...ORDER_STEPS, C: { what: '끝', records: [{ text: '지어낸 로그 문구: <값>' }] } };
  const { errors, warnings } = messages(check([OVERVIEW, ORDER(steps), NOTIFY], root), 'src/orders/create-order.ts');
  assert.equal(errors, '');
  assert.match(warnings, /C: records 문구의 「지어낸 로그 문구」/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('문서 모양 오류: 첫 섹션 · 제목 형식 · 중복 제목 · 닫히지 않은 블록 · mermaid 없음 · 비밀값', () => {
  const noOverview = check([ORDER(), NOTIFY]);
  assert.match(noOverview.document.join('\n'), /첫 섹션은 "## 전체 구조"/);

  const plainTitle = check([OVERVIEW, section('src/a.ts', ['flowchart TD', '  A[x] --> B[y]'])]);
  assert.match(messages(plainTitle, 'src/a.ts').errors, /<상대 경로> \| <표시명>/);

  const duplicated = check([OVERVIEW, NOTIFY, NOTIFY]);
  assert.match(duplicated.sections[2].errors.join('\n'), /같은 제목의 섹션/);

  const unclosed = check([OVERVIEW, `## src/b.ts | 열린 블록\n\n${FENCE}mermaid\nflowchart TD\n  A[x] --> B[y]\n`]);
  assert.match(messages(unclosed, 'src/b.ts').errors, /mermaid 블록이 닫히지 않았습니다/);

  const empty = check([OVERVIEW, '## src/c.ts | 그림 없음\n\n설명만 있음\n']);
  assert.match(messages(empty, 'src/c.ts').errors, /mermaid 블록이 없습니다/);

  const secret = check([OVERVIEW, ORDER({ A: { what: '주소는 https://chat.googleapis.com/v1/spaces/AAA/messages?key=abcdefgh12345678 입니다.' } })]);
  assert.match(messages(secret, 'src/orders/create-order.ts').errors, /비밀값/);
});

test('그림 경고: 라벨 없는 분기 출구 · 서비스 분류 없는 노드 · 설명 없는 상세 · 전체 구조에서 못 가는 상세', () => {
  const mermaid = ['flowchart TD', '  A[요청] --> B{유효한가?}', '  B --> C[오류]', '  B -->|예| D[저장]', '  class A,B,C svc_apps_script'];
  const result = check([OVERVIEW, section('src/other/orphan.ts | 외톨이', mermaid)]);
  const { errors, warnings } = messages(result, 'src/other/orphan.ts');
  assert.equal(errors, '');
  assert.match(warnings, /분기 B에서 C\(으\)로 가는 선에 라벨이 없습니다/);
  assert.doesNotMatch(warnings, /분기 B에서 .*D/);
  assert.match(warnings, /서비스 분류\(class … svc_…\)가 없는 노드 1개: D/);
  assert.match(warnings, /단계 설명\(steps 블록\)이 아직 없습니다 — 노드 4개/);
  assert.match(warnings, /전체 구조에 이 상세로 가는 노드가 없습니다/);
  assert.deepEqual(result.summary.withoutSteps, ['src/other/orphan.ts']);
});

test('연결선을 화살표 모양별로 읽는다', () => {
  const edges = readEdges([
    'flowchart TD',
    '  A["시작 (요청)"] --> B{확인}',
    '  B -- "아니오" --> C[끝] -.-> D[알림]',
    '  B -->|예| E[(저장)]',
    '  E == 핵심 ==> F & G',
    '  F -. 실패 .-> C',
    '  class A,B svc_none',
  ].join('\n'));
  assert.deepEqual(edges.map((edge) => `${edge.from}>${edge.to}:${edge.label}`),
    ['A>B:', 'B>C:아니오', 'C>D:', 'B>E:예', 'E>F:핵심', 'E>G:핵심', 'F>C:실패']);
});

test('섹션 초안은 같은 제목을 바꾸고, 새 제목은 끝에 붙이고, 전체 구조는 맨 앞에 둔다', () => {
  const base = [ORDER(), NOTIFY].join('\n');
  const replaced = applySection(base, section('src/orders/create-order.ts | 주문 생성(개정)', ['flowchart TD', '  X[새 그림]']));
  assert.deepEqual(readSections(replaced).map((item) => item.heading), ['src/orders/create-order.ts | 주문 생성(개정)', 'src/notify/send.ts | 알림 발송']);
  assert.match(readSections(replaced)[0].mermaid, /X\[새 그림\]/);
  assert.match(readSections(replaced)[1].mermaid, /알림 요청/);

  const appended = applySection(base, section('src/new.ts | 새 흐름', ['flowchart TD', '  A[x]']));
  assert.equal(readSections(appended).at(-1).title, 'src/new.ts');

  const withOverview = applySection(base, OVERVIEW);
  assert.equal(readSections(withOverview)[0].title, '전체 구조');
  assert.equal(readSections(withOverview).length, 3);
});

test('단계 설명 초안은 mermaid 뒤에 넣고, 이미 있으면 그 블록만 바꾼다', () => {
  const bare = [OVERVIEW, section('src/orders/create-order.ts | 주문 생성', ORDER_MERMAID), NOTIFY].join('\n');
  const inserted = applySteps(bare, 'src/orders/create-order.ts', JSON.stringify({ A: { what: '처음' } }));
  assert.equal(readSections(inserted)[1].stepsSource, '{"A":{"what":"처음"}}');
  const replaced = applySteps(inserted, 'src/orders/create-order.ts', JSON.stringify({ A: { what: '바꿈' } }));
  assert.equal(readSections(replaced)[1].stepsSource, '{"A":{"what":"바꿈"}}');
  assert.equal(readSections(replaced)[1].stepsCount, 1);
  assert.equal(readSections(replaced)[2].stepsSource, readSections(bare)[2].stepsSource);
  assert.throws(() => applySteps(bare, '없는 섹션', '{}'), /섹션이 없습니다/);
});

test('apply 명령: 오류가 없으면 원본에 넣고, 오류가 있으면 원본을 그대로 둔다', () => {
  const root = makeProject();
  const file = path.join(root, 'diagrams.md');
  const good = path.join(root, 'order.section.md');
  const bad = path.join(root, 'bad.section.md');
  const stepsDraft = path.join(root, 'notify.steps.json');
  fs.writeFileSync(file, `${OVERVIEW}\n${section('src/notify/send.ts | 알림 발송', ['flowchart TD', '  A[알림 요청] --> B[전송]', '  class A,B svc_slack'])}`);
  fs.writeFileSync(good, ORDER());
  fs.writeFileSync(bad, ORDER({ A: { what: '들어옵니다.', code: [{ name: 'noSuchFunction' }] } }));
  fs.writeFileSync(stepsDraft, JSON.stringify({ title: 'src/notify/send.ts', steps: { A: { what: '주문이 저장되면 옵니다.' }, B: { what: '한 번만 보냅니다.' } } }));

  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    const before = fs.readFileSync(file, 'utf8');
    assert.equal(main(['apply', '--file', file, '--source', root, bad]), 1);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.match(lines.join('\n'), /오류가 있어 원본에 넣지 않았습니다/);

    assert.equal(main(['apply', '--file', file, '--source', root, good, stepsDraft]), 0);
    const result = checkDocument(fs.readFileSync(file, 'utf8'), { index: loadSourceIndex(root, { exclude: [file] }) });
    assert.equal(result.summary.errors, 0);
    assert.deepEqual({ sections: result.summary.sections, withSteps: result.summary.withSteps }, { sections: 3, withSteps: 2 });

    lines.length = 0;
    assert.equal(main(['check', '--file', file, '--source', root]), 0);
    assert.match(lines.at(-1), /섹션 3개\(상세 2개\) · 단계 설명 있는 상세 2개 · 오류 0건/);
  } finally {
    console.log = original;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('뷰어에 들어 있는 기본 예시는 오류 없이 통과한다', () => {
  const markdown = fs.readFileSync(path.join(__dirname, '..', 'diagrams.md'), 'utf8');
  const result = checkDocument(markdown);
  assert.equal(result.summary.errors, 0, JSON.stringify(result.sections.filter((item) => item.errors.length), null, 2));
});

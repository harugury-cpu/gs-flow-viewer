#!/usr/bin/env node
/**
 * 흐름도 원본(diagrams.md) 검사·끼워 넣기 도구. 흐름도를 만드는 AI가 직접 세어 보던 확인을 대신한다.
 *
 *   node scripts/diagrams.js check [--file <diagrams.md>] [--source <프로젝트 폴더>] [--all] [초안…]
 *       원본 전체, 또는 넣기 전 초안(.md 섹션 파일 · .json 단계 설명)을 검사한다.
 *       문제가 있는 섹션만 출력하고(--all이면 전부), 마지막 줄에 남은 일을 요약한다.
 *   node scripts/diagrams.js apply [--file <diagrams.md>] [--source <프로젝트 폴더>] <초안…>
 *       초안을 검사해 오류가 없으면 원본에 넣는다. 원본을 통째로 읽거나 고쳐 쓰지 않아도 된다.
 *         .md   — "## 제목"으로 시작하는 섹션 하나 이상. 같은 제목이 있으면 바꾸고 없으면 끝에 붙인다.
 *         .json — { "title": "<섹션 제목에서 ' | ' 앞>", "steps": { "<노드 ID>": { "what", "records", "code" } } }
 *
 * 원본 경로: --file → DIAGRAM_SOURCE → 뷰어의 diagrams.local.md → diagrams.md (뷰어 서버와 같은 순서)
 * 소스 폴더: --source → FLOW_SOURCE_DIR → 원본이 들어 있는 git 저장소(없으면 그 파일의 폴더)
 *
 * 오류(고쳐야 함): 첫 섹션이 전체 구조가 아님, 제목 형식, 같은 제목 중복, mermaid 블록 없음·여러 개, 닫히지 않은 블록,
 *   steps JSON·필드 모양, 그 섹션에 없는 노드 ID, code의 파일·이름이 소스에 없음, 비밀값으로 보이는 문자열
 * 경고(직접 확인): records 문구가 소스에 그대로는 없음, 설명 없는 노드, 서비스 분류 없는 노드,
 *   라벨 없는 분기 출구, 전체 구조에서 갈 수 없는 상세
 * 문체와 내용이 맞는지는 검사하지 못한다. 이름과 문구가 소스에 있는지만 본다.
 */
const fs = require('node:fs');
const path = require('node:path');

const { parseStepsSource } = require('../server');
const { nodeDefinitions, readServices } = require('../public/diagram-services');
const { resolveSource } = require('../ask-runner');

const VIEWER_DIR = path.dirname(__dirname);
const OVERVIEW_TITLE = '전체 구조';
const SECRET = /(key|token|secret|password)=[A-Za-z0-9_-]{8,}|https:\/\/chat\.googleapis\.com\/v1\/spaces|https:\/\/hooks\.slack\.com\/services\/|AIza[0-9A-Za-z_-]{10,}|sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'vendor', 'coverage', '_scratch', 'floorplan',
  '.next', '.cache', '__pycache__', 'venv', '.venv', 'target']);
const SKIP_EXTENSIONS = /\.(md|markdown|png|jpe?g|gif|webp|svg|ico|pdf|zip|gz|tgz|woff2?|ttf|otf|mp4|mov|mp3|lock|map|csv|xlsx?|docx?|pptx?|ai|psd)$/i;
const SOURCE_FILE_LIMIT = 1024 * 1024;

const nfc = (text) => String(text).normalize('NFC');

/* ——— 원본을 섹션으로 나누기 ——— */

/** 펜스(```) 블록을 [{ info, start, end, bodyStart, bodyEnd, closed }]로. 위치는 글자 오프셋. */
function findFences(text, base = 0) {
  const fences = [];
  const linePattern = /^.*$/gm;
  let open = null;
  let match;
  while ((match = linePattern.exec(text)) !== null) {
    const line = match[0].replace(/\r$/, '');
    const fence = /^(`{3,})\s*([A-Za-z0-9_-]*)\s*$/.exec(line);
    if (fence) {
      if (!open) {
        open = { info: fence[2], ticks: fence[1].length, start: base + match.index, bodyStart: base + match.index + match[0].length + 1 };
      } else if (!fence[2] && fence[1].length >= open.ticks) {
        fences.push({ ...open, bodyEnd: base + match.index, end: base + match.index + match[0].length, closed: true });
        open = null;
      }
    }
    if (match[0].length === 0) linePattern.lastIndex += 1;
  }
  if (open) fences.push({ ...open, bodyEnd: base + text.length, end: base + text.length, closed: false });
  return fences;
}

function lineAt(markdown, offset) {
  return markdown.slice(0, offset).split('\n').length;
}

/** 원본을 섹션으로 나눈다. 제목(## )은 펜스 블록 밖의 것만 센다. */
function readSections(markdown) {
  const fences = findFences(markdown);
  const inFence = (offset) => fences.some((fence) => offset > fence.start && offset < fence.end);
  const sections = [];
  const heading = /^## ([^\r\n]+)\r?\n?/gm;
  let match;
  while ((match = heading.exec(markdown)) !== null) {
    if (inFence(match.index)) continue;
    sections.push({ heading: match[1].trim(), start: match.index, bodyStart: match.index + match[0].length });
  }
  sections.forEach((section, index) => {
    section.end = index + 1 < sections.length ? sections[index + 1].start : markdown.length;
    section.line = lineAt(markdown, section.start);
    const separator = section.heading.indexOf(' | ');
    section.title = nfc(separator === -1 ? section.heading : section.heading.slice(0, separator).trim());
    section.displayName = separator === -1 ? '' : section.heading.slice(separator + 3).trim();
    section.fences = fences.filter((fence) => fence.start >= section.bodyStart && fence.start < section.end);
    const mermaid = section.fences.filter((fence) => fence.info === 'mermaid');
    const steps = section.fences.filter((fence) => fence.info === 'steps');
    section.mermaidCount = mermaid.length;
    section.stepsCount = steps.length;
    if (mermaid[0]) {
      section.mermaid = markdown.slice(mermaid[0].bodyStart, mermaid[0].bodyEnd).replace(/\r?\n$/, '');
      section.mermaidEnd = mermaid[0].end;
    }
    const firstSteps = steps.find((fence) => mermaid[0] && fence.start > mermaid[0].start);
    if (firstSteps) {
      section.stepsSource = markdown.slice(firstSteps.bodyStart, firstSteps.bodyEnd).replace(/\r?\n$/, '');
      section.stepsStart = firstSteps.start;
      section.stepsEnd = firstSteps.end;
      section.stepsLine = lineAt(markdown, firstSteps.bodyStart);
    }
  });
  return sections;
}

/* ——— 프로젝트 소스 ——— */

/** 소스 폴더의 글 파일을 모두 읽는다. { root, files: [{ rel, dir, base, text }] } */
function loadSourceIndex(root, { exclude = [] } = {}) {
  const files = [];
  const excluded = new Set(exclude.map((file) => {
    try {
      return fs.realpathSync(file);
    } catch {
      return file;
    }
  }));
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full);
        continue;
      }
      if (!entry.isFile() || SKIP_EXTENSIONS.test(entry.name) || /^\.env(\.|$)/.test(entry.name)) continue;
      try {
        if (excluded.has(fs.realpathSync(full)) || fs.statSync(full).size > SOURCE_FILE_LIMIT) continue;
        const text = fs.readFileSync(full, 'utf8');
        if (text.includes('\u0000')) continue;
        const rel = nfc(path.relative(root, full).split(path.sep).join('/'));
        files.push({ rel, dir: path.posix.dirname(rel), base: path.posix.basename(rel), text });
      } catch {
        // 읽지 못한 파일은 건너뛴다.
      }
    }
  };
  walk(root);
  return { root, files };
}

function endsWithPath(rel, suffix) {
  return rel === suffix || rel.endsWith(`/${suffix}`);
}

/** 섹션 제목(상대 경로)에 해당하는 소스 파일. 경로 전체 → 끝 두 마디 → 파일 이름(하나뿐일 때) 순서로 찾는다. */
function findSectionFile(index, title) {
  const clean = nfc(title).replace(/\s+\(legacy\)\s*$/i, '').trim();
  const parts = clean.split('/').filter(Boolean);
  for (const suffix of [clean, parts.slice(-2).join('/')]) {
    const found = index.files.filter((file) => endsWithPath(file.rel, suffix));
    if (found.length === 1) return found[0];
    if (found.length > 1) return found.sort((a, b) => a.rel.length - b.rel.length)[0];
  }
  const byName = index.files.filter((file) => file.base === parts[parts.length - 1]);
  return byName.length === 1 ? byName[0] : null;
}

/** records 문구에서 값이 들어가는 자리(<…>)를 뺀 고정 조각들. */
function fixedPieces(text) {
  return String(text)
    .split(/<[^<>]*>/)
    .flatMap((piece) => piece.split(/: |, | \/ /))
    .map((piece) => piece.trim())
    .filter((piece) => piece.replace(/[\s:=()[\]/·,.|▶✔✘❌-]/g, '').length >= 3);
}

/* ——— 그림(mermaid) 검사 ——— */

const ARROW = /\s*(?:--\s+"?([^">|]+?)"?\s+--+>|-\.\s+"?([^">|]+?)"?\s+\.+->|==\s+"?([^">|]+?)"?\s+==+>|(?:--+>|-\.+->|==+>|--+(?!>)|~~~))(?:\|\s*"?([^"|]*)"?\s*\|)?\s*/y;

/** 그림의 연결선 [{ from, to, label }]. 노드 정의는 ID만 남기고 화살표를 따라 읽는다. 읽지 못한 줄은 건너뛴다. */
function readEdges(code) {
  const source = String(code);
  let bare = source;
  for (const node of nodeDefinitions(source).reverse()) {
    bare = bare.slice(0, node.start) + node.id + ' '.repeat(node.end - node.start - node.id.length) + bare.slice(node.end);
  }
  const edges = [];
  for (const rawLine of bare.split('\n')) {
    const line = rawLine.replace(/%%.*$/, '').trim().replace(/;$/, '');
    if (!line || /^(flowchart|graph|subgraph|end|class|classDef|style|click|linkStyle|direction)\b/.test(line)) continue;
    const ids = /\s*([A-Za-z][A-Za-z0-9_-]*(?:\s*&\s*[A-Za-z][A-Za-z0-9_-]*)*)/y;
    let position = 0;
    ids.lastIndex = 0;
    let left = ids.exec(line);
    if (!left) continue;
    position = ids.lastIndex;
    for (;;) {
      ARROW.lastIndex = position;
      const arrow = ARROW.exec(line);
      if (!arrow) break;
      ids.lastIndex = ARROW.lastIndex;
      const right = ids.exec(line);
      if (!right) break;
      const label = (arrow[1] || arrow[2] || arrow[3] || arrow[4] || '').trim();
      for (const from of left[1].split('&')) {
        for (const to of right[1].split('&')) edges.push({ from: from.trim(), to: to.trim(), label });
      }
      left = right;
      position = ids.lastIndex;
    }
  }
  return edges;
}

function checkMermaid(section, { isOverview }) {
  const warnings = [];
  const nodes = nodeDefinitions(section.mermaid);
  const ids = [...new Set(nodes.map((node) => node.id))];
  if (!isOverview) {
    const services = readServices(section.mermaid);
    const unclassified = ids.filter((id) => !services.has(id));
    if (services.size > 0 && unclassified.length > 0) {
      warnings.push(`서비스 분류(class … svc_…)가 없는 노드 ${unclassified.length}개: ${unclassified.join(', ')}`);
    } else if (services.size === 0 && ids.length > 0) {
      warnings.push('서비스 분류(class … svc_…)가 하나도 없습니다.');
    }
  }
  const decisions = new Set(nodes.filter((node) => node.open === '{').map((node) => node.id));
  const unlabeled = new Map();
  for (const edge of readEdges(section.mermaid)) {
    if (!decisions.has(edge.from) || edge.label) continue;
    unlabeled.set(edge.from, [...(unlabeled.get(edge.from) || []), edge.to]);
  }
  for (const [from, targets] of unlabeled) {
    warnings.push(`분기 ${from}에서 ${targets.join(', ')}(으)로 가는 선에 라벨이 없습니다.`);
  }
  return { warnings, nodeIds: ids };
}

/** 전체 구조의 대괄호 노드 라벨 — 뷰어가 상세로 이어 주는 기준(파일 이름 또는 표시명과 글자가 같아야 함). */
function overviewLabels(code) {
  const labels = new Set();
  const pattern = /\b[A-Za-z][A-Za-z0-9_-]*\s*\[(?:"([^"]+)"|([^\]]+))\]/g;
  let match;
  while ((match = pattern.exec(code)) !== null) {
    labels.add(nfc((match[1] || match[2] || '').replace(/\s+\(legacy\)\s*$/i, '').trim()));
  }
  return labels;
}

function fileNameOf(title) {
  return title.split('/').pop().trim().replace(/\s+\(legacy\)\s*$/i, '').trim();
}

/* ——— 단계 설명(steps) 검사 ——— */

/**
 * 한 섹션의 steps 내용을 검사한다.
 * @param {object} section readSections의 섹션(title·mermaid 필요)
 * @param {string} stepsSource steps 블록 안의 JSON 글
 * @param {object|null} index loadSourceIndex 결과. 없으면 소스 대조를 건너뛴다.
 */
function checkSteps(section, stepsSource, index, { line = 1 } = {}) {
  const errors = [];
  const warnings = [];
  const nodeIds = new Set(nodeDefinitions(section.mermaid).map((node) => node.id));
  const parsed = parseStepsSource(stepsSource, nodeIds, { line });
  errors.push(...parsed.errors);
  const steps = parsed.steps || {};
  if (SECRET.test(stepsSource)) errors.push('비밀값(웹훅 주소·키·토큰)으로 보이는 문자열이 들어 있습니다.');

  if (!index) {
    warnings.push('프로젝트 소스 폴더가 없어 code·records를 소스와 대조하지 못했습니다(--source로 지정).');
  } else {
    const own = findSectionFile(index, section.title);
    const nearby = own ? index.files.filter((file) => file.dir === own.dir) : index.files;
    const nearbyText = nearby.map((file) => file.text).join('\n');
    const where = own ? `${own.dir === '.' ? '소스 폴더' : own.dir} 폴더` : '프로젝트 소스';
    for (const [id, step] of Object.entries(steps)) {
      for (const code of step.code || []) {
        if (code.file) {
          const wanted = nfc(code.file);
          const file = nearby.find((item) => item.base === wanted || endsWithPath(item.rel, wanted))
            || index.files.find((item) => endsWithPath(item.rel, wanted))
            || (index.files.filter((item) => item.base === path.posix.basename(wanted)).length === 1
              ? index.files.find((item) => item.base === path.posix.basename(wanted)) : null);
          if (!file) errors.push(`${id}: code의 파일 ${code.file}이(가) ${where}에 없습니다.`);
          else if (!file.text.includes(code.name)) errors.push(`${id}: code의 이름 ${code.name}이(가) ${code.file}에 없습니다.`);
        } else if (!nearbyText.includes(code.name)) {
          errors.push(`${id}: code의 이름 ${code.name}이(가) ${where}에 없습니다.`);
        }
      }
      for (const record of step.records || []) {
        // 공통 로그 함수가 붙이는 앞머리([출처] 등)는 문구와 따로 적혀 있으므로, 앞머리를 뗀 나머지가 있으면 있는 것으로 본다.
        const missing = fixedPieces(record.text).filter((piece) => {
          const body = piece.replace(/^(?:\[[^\]]*\]\s*)+/, '').trim();
          return !nearbyText.includes(piece) && !(body.length >= 3 && nearbyText.includes(body));
        });
        if (missing.length > 0) warnings.push(`${id}: records 문구의 「${missing.join('」「')}」이(가) 소스에 그대로는 없습니다 — "${record.text}"`);
      }
    }
  }
  const uncovered = [...nodeIds].filter((id) => !steps[id]);
  if (uncovered.length > 0) warnings.push(`설명이 없는 노드 ${uncovered.length}개: ${uncovered.join(', ')}`);
  return { errors, warnings, count: Object.keys(steps).length, nodes: nodeIds.size };
}

/* ——— 문서 전체 검사 ——— */

/**
 * 원본 전체를 검사한다.
 * @returns {{ document: string[], sections: Array<{heading,line,errors,warnings,nodes,described,hasSteps}>, summary: object }}
 */
function checkDocument(markdown, { index = null } = {}) {
  const documentErrors = [];
  const sections = readSections(markdown);
  if (sections.length === 0) documentErrors.push('"## 제목" 섹션이 하나도 없습니다.');
  else if (sections[0].title !== OVERVIEW_TITLE) documentErrors.push(`첫 섹션은 "## ${OVERVIEW_TITLE}"여야 합니다(지금: "${sections[0].heading}").`);

  const seen = new Map();
  const overview = sections.find((section) => section.title === OVERVIEW_TITLE && section.mermaid);
  const linked = overview ? overviewLabels(overview.mermaid) : new Set();
  const results = sections.map((section) => {
    const errors = [];
    const warnings = [];
    const isOverview = section.title === OVERVIEW_TITLE;
    if (seen.has(section.title)) errors.push(`같은 제목의 섹션이 ${seen.get(section.title)}행에도 있습니다.`);
    else seen.set(section.title, section.line);
    if (!isOverview && !section.displayName) errors.push('제목은 "## <상대 경로> | <표시명>" 형식이어야 합니다.');
    for (const fence of section.fences.filter((item) => !item.closed)) {
      errors.push(`${fence.info || '코드'} 블록이 닫히지 않았습니다(원본 ${lineAt(markdown, fence.start)}행).`);
    }
    if (section.mermaidCount === 0) errors.push('mermaid 블록이 없습니다.');
    if (section.mermaidCount > 1) errors.push(`mermaid 블록이 ${section.mermaidCount}개 있습니다. 섹션마다 하나만 씁니다.`);
    if (section.stepsCount > 1) errors.push(`steps 블록이 ${section.stepsCount}개 있습니다. 섹션마다 하나만 씁니다.`);

    let nodes = 0;
    let described = 0;
    if (section.mermaid !== undefined) {
      const picture = checkMermaid(section, { isOverview });
      warnings.push(...picture.warnings);
      nodes = picture.nodeIds.length;
      if (nodes === 0) errors.push('mermaid 블록에서 노드를 하나도 읽지 못했습니다.');
      if (isOverview) {
        if (section.stepsSource !== undefined) errors.push('전체 구조에는 steps 블록을 쓰지 않습니다. 상세 섹션에 적어 주세요.');
      } else if (section.stepsSource !== undefined) {
        const result = checkSteps(section, section.stepsSource, index, { line: section.stepsLine });
        errors.push(...result.errors);
        warnings.push(...result.warnings);
        described = result.count;
      } else if (nodes > 0) {
        warnings.push(`단계 설명(steps 블록)이 아직 없습니다 — 노드 ${nodes}개.`);
      }
      if (!isOverview && overview && !linked.has(nfc(fileNameOf(section.title))) && !linked.has(nfc(section.displayName))) {
        warnings.push(`전체 구조에 이 상세로 가는 노드가 없습니다(노드 라벨이 "${fileNameOf(section.title)}" 또는 "${section.displayName}"과 같아야 함).`);
      }
    }
    return { heading: section.heading, title: section.title, line: section.line, errors, warnings, nodes, described,
      hasSteps: section.stepsSource !== undefined, isOverview };
  });

  const details = results.filter((item) => !item.isOverview);
  return {
    document: documentErrors,
    sections: results,
    summary: {
      sections: results.length,
      details: details.length,
      withSteps: details.filter((item) => item.hasSteps).length,
      withoutSteps: details.filter((item) => !item.hasSteps).map((item) => item.title),
      errors: documentErrors.length + results.reduce((sum, item) => sum + item.errors.length, 0),
      warnings: results.reduce((sum, item) => sum + item.warnings.length, 0),
    },
  };
}

/* ——— 끼워 넣기 ——— */

/** 한 섹션의 steps 블록을 넣거나(없으면 mermaid 바로 뒤) 바꾼 원본 글. 다른 섹션은 그대로다. */
function applySteps(markdown, title, stepsSource) {
  const section = readSections(markdown).find((item) => item.title === nfc(title));
  if (!section || section.mermaid === undefined) throw new Error(`원본에 제목이 "${title}"인 섹션이 없습니다.`);
  const block = '```steps\n' + stepsSource + '\n```';
  return section.stepsSource !== undefined
    ? markdown.slice(0, section.stepsStart) + block + markdown.slice(section.stepsEnd)
    : markdown.slice(0, section.mermaidEnd) + '\n\n' + block + markdown.slice(section.mermaidEnd);
}

/** 섹션 글 하나를 넣는다. 같은 제목이 있으면 그 섹션을 바꾸고, 없으면 끝에 붙인다. 전체 구조는 늘 맨 앞이다. */
function applySection(markdown, sectionText) {
  const incoming = readSections(sectionText)[0];
  if (!incoming) throw new Error('섹션 글은 "## 제목"으로 시작해야 합니다.');
  const text = sectionText.slice(incoming.start, incoming.end).trimEnd() + '\n';
  const existing = readSections(markdown).find((item) => item.title === incoming.title);
  if (existing) {
    const after = markdown.slice(existing.end);
    return markdown.slice(0, existing.start) + text + (after ? `\n${after}` : '');
  }
  if (incoming.title === OVERVIEW_TITLE) {
    const first = readSections(markdown)[0];
    const at = first ? first.start : markdown.length;
    return markdown.slice(0, at) + text + '\n' + markdown.slice(at);
  }
  const head = markdown.trimEnd();
  return (head ? `${head}\n\n` : '') + text;
}

function readStepsDraft(file) {
  const draft = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!draft || typeof draft.title !== 'string' || !draft.steps || typeof draft.steps !== 'object') {
    throw new Error('초안은 { "title": "…", "steps": { … } } 모양이어야 합니다.');
  }
  return { title: nfc(draft.title.split(' | ')[0].trim()), source: JSON.stringify(draft.steps, null, 2) };
}

/* ——— 명령줄 ——— */

function resolvePaths(options, env = process.env) {
  const local = path.join(VIEWER_DIR, 'diagrams.local.md');
  const file = options.file ? path.resolve(options.file)
    : env.DIAGRAM_SOURCE ? path.resolve(env.DIAGRAM_SOURCE)
      : fs.existsSync(local) ? local : path.join(VIEWER_DIR, 'diagrams.md');
  const source = resolveSource({ explicit: options.source || env.FLOW_SOURCE_DIR || '', diagramPath: file, viewerDir: VIEWER_DIR });
  return { file, source };
}

function parseArgs(argv) {
  const options = { files: [], all: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--file' || arg === '--source') options[arg.slice(2)] = argv[++index];
    else if (arg === '--all') options.all = true;
    else options.files.push(arg);
  }
  return options;
}

function printSection(item, { all }) {
  const state = item.errors.length > 0 ? '오류' : item.warnings.length > 0 ? '경고' : '정상';
  if (state === '정상' && !all) return;
  const coverage = item.isOverview ? `노드 ${item.nodes}개` : `설명 ${item.described}/${item.nodes}`;
  console.log(`[${state}] ${item.heading} — ${coverage}`);
  for (const message of item.errors) console.log(`  오류: ${message}`);
  for (const message of item.warnings) console.log(`  경고: ${message}`);
}

function printSummary(summary) {
  console.log(`섹션 ${summary.sections}개(상세 ${summary.details}개) · 단계 설명 있는 상세 ${summary.withSteps}개 · 오류 ${summary.errors}건 · 경고 ${summary.warnings}건`);
  if (summary.withoutSteps.length > 0) {
    const shown = summary.withoutSteps.slice(0, 30);
    console.log(`단계 설명이 아직 없는 상세 ${summary.withoutSteps.length}개: ${shown.join(' · ')}${summary.withoutSteps.length > shown.length ? ' …' : ''}`);
  }
}

function main(argv) {
  const [command, ...rest] = argv;
  const options = parseArgs(rest);
  if (!['check', 'apply'].includes(command) || (command === 'apply' && options.files.length === 0)) {
    console.error('사용법: node scripts/diagrams.js check [--file <diagrams.md>] [--source <폴더>] [--all] [초안.md|초안.json …]\n'
      + '        node scripts/diagrams.js apply [--file <diagrams.md>] [--source <폴더>] <초안.md|초안.json …>');
    return 2;
  }
  const { file, source } = resolvePaths(options);
  if (source.problem) console.log(`[안내] ${source.problem}`);
  const index = source.dir ? loadSourceIndex(source.dir, { exclude: [file] }) : null;
  let markdown = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';

  if (options.files.length === 0) {
    if (!markdown) {
      console.log(`[오류] 원본이 없거나 비어 있습니다: ${file}`);
      return 1;
    }
    const result = checkDocument(markdown, { index });
    for (const message of result.document) console.log(`[오류] ${message}`);
    for (const item of result.sections) printSection(item, options);
    printSummary(result.summary);
    return result.summary.errors > 0 ? 1 : 0;
  }

  // 초안을 차례로 넣어 본 글을 만들고, 넣은 섹션만 검사한다.
  let next = markdown;
  let errorCount = 0;
  const touched = new Set();
  for (const draftFile of options.files) {
    try {
      if (!fs.existsSync(draftFile)) throw new Error('파일이 없습니다.');
      if (/\.json$/i.test(draftFile)) {
        const draft = readStepsDraft(draftFile);
        next = applySteps(next, draft.title, draft.source);
        touched.add(draft.title);
      } else {
        const text = fs.readFileSync(draftFile, 'utf8');
        const incoming = readSections(text);
        if (incoming.length === 0) throw new Error('"## 제목"으로 시작하는 섹션이 없습니다.');
        for (const section of incoming) {
          next = applySection(next, text.slice(section.start, section.end));
          touched.add(section.title);
        }
      }
    } catch (error) {
      console.log(`[오류] ${draftFile} — ${error.message}`);
      errorCount += 1;
    }
  }
  const result = checkDocument(next, { index });
  const mine = result.sections.filter((item) => touched.has(item.title));
  for (const item of mine) {
    // 묶음을 하나씩 넣는 동안에는 전체 구조가 아직 없을 수 있다. 그 연결은 전체 검사에서 본다.
    printSection(item, { all: true });
    errorCount += item.errors.length;
  }
  if (command === 'check' || errorCount > 0) {
    if (command === 'apply') console.log('오류가 있어 원본에 넣지 않았습니다.');
    return errorCount > 0 ? 1 : 0;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next, 'utf8');
  console.log(`원본에 섹션 ${mine.length}개를 넣었습니다: ${file}`);
  // 넣은 섹션 밖에 남아 있는 것(전체 구조가 아직 없음, 다른 섹션의 오류)은 내용을 함께 보여 준다.
  for (const message of result.document) console.log(`[남은 일] ${message}${/전체 구조/.test(message) ? ' 전체 구조는 모든 묶음을 넣은 뒤 마지막에 넣습니다.' : ''}`);
  for (const item of result.sections.filter((entry) => !touched.has(entry.title) && entry.errors.length > 0)) {
    console.log(`[남은 일] ${item.heading}`);
    for (const message of item.errors) console.log(`  오류: ${message}`);
  }
  printSummary(result.summary);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = {
  applySection,
  applySteps,
  checkDocument,
  checkSteps,
  findSectionFile,
  loadSourceIndex,
  main,
  readEdges,
  readSections,
  resolvePaths,
};

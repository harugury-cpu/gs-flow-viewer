const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
// 브라우저의 단계 따라가기와 같은 노드 정의 파서로 steps 키를 확인한다.
const { nodeDefinitions } = require('./public/diagram-services');
// 클로드에게 묻기(선택 기능): 질문창을 쓸 때만 실행한 사람의 Claude Code CLI를 부른다.
const { createAsk } = require('./ask-runner');

const PORT = Number(process.env.PORT) || 4747;
const PUBLIC_DIR = path.join(__dirname, 'public');
const LOCAL_DIAGRAM_PATH = path.join(__dirname, 'diagrams.local.md');
const SOURCE_MARKDOWN_PATH = process.env.DIAGRAM_SOURCE
  ? path.resolve(process.env.DIAGRAM_SOURCE)
  : fs.existsSync(LOCAL_DIAGRAM_PATH)
    ? LOCAL_DIAGRAM_PATH
    : path.join(__dirname, 'diagrams.md');
const DEFAULT_CONFIG_PATH = path.join(PUBLIC_DIR, 'viewer.config.js');
const LOCAL_CONFIG_PATH = path.join(__dirname, 'viewer.config.local.js');
const VIEWER_CONFIG_PATH = process.env.VIEWER_CONFIG
  ? path.resolve(process.env.VIEWER_CONFIG)
  : fs.existsSync(LOCAL_CONFIG_PATH)
    ? LOCAL_CONFIG_PATH
    : DEFAULT_CONFIG_PATH;

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function extractFileName(title) {
  const lastPathSegment = title.split('/').pop().trim();
  return lastPathSegment.replace(/\s+\(legacy\)\s*$/i, '').trim();
}

/* ——— 단계 설명(steps 블록) ———
 * 섹션의 mermaid 블록 뒤, 다음 `## ` 제목 전에 정보 문자열이 `steps`인 펜스 블록 하나를 둔다.
 * 내용은 JSON이고 키는 그 섹션의 Mermaid 노드 ID다. 뷰어는 글을 만들지 않고 읽어서 보여 주기만 한다.
 *   { "A": { "what": "…", "records": [{ "when": "시작", "text": "…" }], "code": [{ "name": "…", "file": "…" }] } }
 * 문제가 있어도 그 섹션의 다른 설명과 다른 섹션은 그대로 쓰고, 문제는 stepsErrors로 화면·서버 출력에 드러낸다.
 */
const STEP_FIELDS = ['what', 'records', 'code'];
const RENDER_CHECK_BODY_LIMIT = 4 * 1024 * 1024;

function lineNumberAt(text, offset) {
  return text.slice(0, offset).split('\n').length;
}

function nextHeadingIndex(markdown, from) {
  const headingPattern = /^## /gm;
  headingPattern.lastIndex = from;
  const match = headingPattern.exec(markdown);
  return match ? match.index : markdown.length;
}

function findStepsBlocks(markdown, from, to) {
  const lines = markdown.slice(from, to).split('\n');
  const firstLine = lineNumberAt(markdown, from);
  const blocks = [];
  const errors = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^```steps\s*$/.test(lines[index])) continue;
    let close = index + 1;
    while (close < lines.length && !/^```\s*$/.test(lines[close])) close += 1;
    if (close >= lines.length) {
      errors.push(`steps 블록이 닫히지 않았습니다(원본 ${firstLine + index}행).`);
      break;
    }
    blocks.push({ source: lines.slice(index + 1, close).join('\n'), line: firstLine + index + 1 });
    index = close;
  }
  return { blocks, errors };
}

function readStepText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function readStepRecords(value, id, errors) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push(`${id}: records는 [{ "when": "…", "text": "…" }] 배열이어야 합니다.`);
    return [];
  }
  const records = [];
  value.forEach((item, index) => {
    const text = readStepText(item && item.text);
    if (!text || (item.when !== undefined && typeof item.when !== 'string')) {
      errors.push(`${id}: records ${index + 1}번째 항목을 읽지 못했습니다(text 글자 필요, when은 선택 글자).`);
      return;
    }
    const when = readStepText(item.when);
    records.push(when ? { when, text } : { text });
  });
  return records;
}

function readStepCode(value, id, errors) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push(`${id}: code는 [{ "name": "…", "file": "…" }] 배열이어야 합니다.`);
    return [];
  }
  const code = [];
  value.forEach((item, index) => {
    const name = readStepText(item && item.name);
    if (!name || (item.file !== undefined && typeof item.file !== 'string')) {
      errors.push(`${id}: code ${index + 1}번째 항목을 읽지 못했습니다(name 글자 필요, file은 선택 글자).`);
      return;
    }
    const file = readStepText(item.file);
    code.push(file ? { name, file } : { name });
  });
  return code;
}

/** steps 블록 내용 한 개를 읽어 노드 ID별 설명과 문제 목록을 돌려준다. line은 원본에서 내용이 시작하는 행. */
function parseStepsSource(source, nodeIds, { line = 1 } = {}) {
  let data;
  try {
    data = JSON.parse(source);
  } catch (error) {
    const message = String(error && error.message ? error.message : error);
    const position = Number((message.match(/position (\d+)/) || [])[1]);
    const at = Number.isFinite(position) ? line + lineNumberAt(source, position) - 1 : line;
    return {
      steps: null,
      errors: [`steps 블록을 JSON으로 읽지 못했습니다(원본 ${at}행 부근): ${message.replace(/\s*\(line \d+ column \d+\)/, '')}`],
    };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { steps: null, errors: ['steps 블록은 { "노드 ID": { "what": "…" } } 모양의 객체여야 합니다.'] };
  }

  const errors = [];
  const steps = {};
  const unknownIds = [];
  for (const [id, entry] of Object.entries(data)) {
    if (!nodeIds.has(id)) {
      unknownIds.push(id);
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${id}: 설명은 { "what": "…" } 모양의 객체여야 합니다.`);
      continue;
    }
    const what = readStepText(entry.what);
    if (!what) {
      errors.push(`${id}: what(여기서 일어나는 일)이 비어 있어 이 단계 설명을 표시하지 않습니다.`);
      continue;
    }
    const extra = Object.keys(entry).filter((field) => !STEP_FIELDS.includes(field));
    if (extra.length > 0) {
      errors.push(`${id}: 읽지 않는 필드 ${extra.join(', ')} — what·records·code만 읽습니다.`);
    }
    const step = { what };
    const records = readStepRecords(entry.records, id, errors);
    const code = readStepCode(entry.code, id, errors);
    if (records.length > 0) step.records = records;
    if (code.length > 0) step.code = code;
    steps[id] = step;
  }
  if (unknownIds.length > 0) {
    const known = [...nodeIds];
    const knownText = known.length > 20 ? `${known.slice(0, 20).join(', ')} 외 ${known.length - 20}개` : known.join(', ');
    errors.push(`이 흐름에 없는 노드 ID: ${unknownIds.join(', ')} (있는 ID: ${knownText || '없음'})`);
  }
  return { steps, errors };
}

/** 섹션 꼬리(mermaid 뒤 ~ 다음 제목 전)에서 steps 블록을 찾아 diagram에 steps·stepsErrors를 붙인다. 블록이 없으면 손대지 않는다. */
function attachSteps(diagram, markdown, from, to, { isOverview = false } = {}) {
  const found = findStepsBlocks(markdown, from, to);
  if (found.blocks.length === 0 && found.errors.length === 0) {
    return diagram;
  }
  const errors = [...found.errors];
  if (isOverview) {
    errors.push('전체 구조에서는 단계 설명을 표시하지 않습니다. 상세 섹션에 적어 주세요.');
  } else if (found.blocks.length > 0) {
    if (found.blocks.length > 1) {
      errors.push(`steps 블록이 ${found.blocks.length}개 있습니다. 섹션마다 하나만 쓰며, 첫 번째 블록만 읽었습니다.`);
    }
    const nodeIds = new Set(nodeDefinitions(diagram.mermaidCode).map((node) => node.id));
    const result = parseStepsSource(found.blocks[0].source, nodeIds, { line: found.blocks[0].line });
    errors.push(...result.errors);
    if (result.steps && Object.keys(result.steps).length > 0) {
      diagram.steps = result.steps;
    } else if (errors.length === 0) {
      errors.push('steps 블록에 표시할 단계 설명이 없습니다.');
    }
  }
  if (errors.length > 0) {
    diagram.stepsErrors = errors;
  }
  return diagram;
}

function parseDiagrams(markdown) {
  const sectionPattern = /^## ([^\r\n]+)\r?\n(?:\r?\n)*```mermaid\r?\n([\s\S]*?)(?:\r?\n)?```/gm;
  const diagrams = [];
  let match;

  // fileName이 여러 폴더(파일이 여러 시트/프로젝트에 복사되는 경우)에서 겹칠 수 있으므로
  // title(전체 경로) 기준으로만 유지하고 fileName으로는 중복 제거하지 않는다.
  while ((match = sectionPattern.exec(markdown)) !== null) {
    const heading = match[1];
    const separatorIndex = heading.indexOf(' | ');
    const title = separatorIndex === -1 ? heading : heading.slice(0, separatorIndex).trim();
    const fileName = extractFileName(title);
    const displayName = separatorIndex === -1
      ? fileName
      : heading.slice(separatorIndex + 3).trim();

    const diagram = {
      id: diagrams.length === 0 ? 'overview' : `diagram-${diagrams.length}`,
      title,
      fileName,
      displayName,
      mermaidCode: match[2],
    };
    const tailStart = sectionPattern.lastIndex;
    attachSteps(diagram, markdown, tailStart, nextHeadingIndex(markdown, tailStart), {
      isOverview: diagrams.length === 0 || title === '전체 구조',
    });
    diagrams.push(diagram);
  }

  return diagrams;
}

/** 서버 출력용: 단계 설명 문제를 섹션 제목과 함께 한 줄씩. */
function collectStepsWarnings(diagrams) {
  return diagrams.flatMap((diagram) => (diagram.stepsErrors || [])
    .map((message) => `[단계 설명] ${diagram.title}: ${message}`));
}

let lastStepsWarnings = '';

// /diagrams.json은 요청마다 원본을 다시 읽으므로, 문제 목록이 바뀔 때만 출력해 같은 경고가 반복되지 않게 한다.
function reportStepsWarnings(diagrams) {
  const text = collectStepsWarnings(diagrams).join('\n');
  if (text === lastStepsWarnings) return;
  if (text) {
    console.warn(text);
  } else {
    console.log('[단계 설명] 문제 없음');
  }
  lastStepsWarnings = text;
}

function readDiagrams() {
  const markdown = fs.readFileSync(SOURCE_MARKDOWN_PATH, 'utf8');
  const diagrams = parseDiagrams(markdown);
  reportStepsWarnings(diagrams);
  return diagrams;
}

function readViewerConfig() {
  return fs.readFileSync(VIEWER_CONFIG_PATH, 'utf8');
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(payload));
}

function getSafePublicPath(requestPath) {
  const relativePath = requestPath === '/' ? 'index.html' : requestPath.slice(1);
  const absolutePath = path.resolve(PUBLIC_DIR, relativePath);

  if (absolutePath !== PUBLIC_DIR && !absolutePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    return null;
  }

  return absolutePath;
}

function sendIndex(response, ask, request, { renderCheck = false } = {}) {
  fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8', (error, html) => {
    if (error) {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Internal Server Error');
      return;
    }
    // 화면의 스크립트는 이 응답에서 만든 nonce가 붙은 것과 이 서버의 파일만 실행되고, 이 서버 밖으로는 요청하지 못한다.
    // 흐름도 내용으로 화면에 스크립트가 끼어들더라도 질문 토큰으로 얻은 답을 밖으로 보낼 길이 없게 한다.
    const nonce = crypto.randomBytes(16).toString('base64');
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': MIME_TYPES['.html'],
      'Content-Security-Policy': [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    });
    // 질문창 토큰은 이 컴퓨터 주소로 받은 화면에만 넣는다. 토큰이 없으면 화면에 질문창이 생기지 않는다.
    const page = html
      .replace('</head>', `${ask.pageScript(request)}${renderCheck ? '<script>window.FLOW_VIEWER_RENDER_CHECK = true;</script>' : ''}</head>`)
      .replace(/<script\b/g, `<script nonce="${nonce}"`);
    response.end(page);
  });
}

/**
 * @param {object} [options]
 * @param {object} [options.ask] 질문 기능 설정(테스트용 덮어쓰기). 기본은 환경 변수
 *   FLOW_ASK(off면 끔) · FLOW_CLAUDE_BIN(CLI 경로) · FLOW_SOURCE_DIR(읽을 프로젝트 폴더).
 * @param {Function} [options.renderCheck] 렌더링 검사(scripts/render-check.js)가 넘기는 결과 받는 함수.
 *   있을 때만 화면이 모든 흐름을 차례로 그려 보고 겹침·잘림 목록을 POST /api/render-check로 돌려준다. 평소 서버에는 없다.
 */
function createServer(options = {}) {
  const ask = createAsk({
    enabled: !/^(off|0|false|no)$/i.test(process.env.FLOW_ASK || ''),
    claudeBin: process.env.FLOW_CLAUDE_BIN || '',
    sourceDir: process.env.FLOW_SOURCE_DIR || '',
    diagramPath: SOURCE_MARKDOWN_PATH,
    parseDiagrams,
    viewerDir: __dirname,
    ...options.ask,
  });

  const server = http.createServer(async (request, response) => {
    let requestUrl;
    try {
      requestUrl = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    } catch (error) {
      // 주소로 읽을 수 없는 Host·경로는 서버를 멈추지 않고 거절한다.
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Bad Request');
      return;
    }

    try {
      if (await ask.route(request, response, requestUrl)) {
        return;
      }
    } catch (error) {
      if (!response.headersSent) {
        sendJson(response, 500, { error: '질문을 처리하지 못했습니다.' });
      }
      return;
    }

    if (requestUrl.pathname === '/api/render-check' && request.method === 'POST' && typeof options.renderCheck === 'function') {
      let raw = '';
      request.setEncoding('utf8');
      request.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > RENDER_CHECK_BODY_LIMIT) request.destroy();
      });
      request.on('end', () => {
        try {
          options.renderCheck(JSON.parse(raw));
          sendJson(response, 200, { ok: true });
        } catch (error) {
          sendJson(response, 400, { error: '렌더링 검사 결과를 읽지 못했습니다.' });
        }
      });
      return;
    }

    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET' });
      response.end('Method Not Allowed');
      return;
    }

    if (requestUrl.pathname === '/' || requestUrl.pathname === '/index.html') {
      sendIndex(response, ask, request, { renderCheck: typeof options.renderCheck === 'function' });
      return;
    }

    if (requestUrl.pathname === '/diagrams.json') {
      try {
        sendJson(response, 200, readDiagrams());
      } catch (error) {
        sendJson(response, 500, { error: '다이어그램 원본을 읽거나 파싱하지 못했습니다.' });
      }
      return;
    }

    if (requestUrl.pathname === '/viewer.config.js') {
      try {
        response.writeHead(200, {
          'Cache-Control': 'no-store',
          'Content-Type': 'text/javascript; charset=utf-8',
        });
        response.end(readViewerConfig());
      } catch (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Viewer configuration could not be read.');
      }
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(requestUrl.pathname);
    } catch (error) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Bad Request');
      return;
    }

    const filePath = getSafePublicPath(decodedPath);
    if (!filePath) {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Forbidden');
      return;
    }

    fs.readFile(filePath, (error, file) => {
      if (error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500, {
          'Content-Type': 'text/plain; charset=utf-8',
        });
        response.end(error.code === 'ENOENT' ? 'Not Found' : 'Internal Server Error');
        return;
      }

      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      });
      response.end(file);
    });
  });
  server.ask = ask;
  server.on('close', () => ask.close());
  return server;
}

if (require.main === module) {
  const server = createServer();
  // 질문 실행 중 서버를 끄면 Claude Code와 흐름도 사본도 함께 정리한다.
  // 터미널 창을 닫을 때(SIGHUP)도 정리한다.
  ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((signal) => process.on(signal, () => {
    server.ask.close();
    process.exit(0);
  }));
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Project Flow Viewer listening at http://localhost:${PORT}`);
    if (server.ask.enabled) {
      const source = server.ask.sourceInfo();
      console.log(source.configured
        ? `[클로드에게 묻기] 읽을 프로젝트: ${source.path}`
        : `[클로드에게 묻기] ${source.problem || '읽을 프로젝트 없음 — 다이어그램만 보고 답합니다(FLOW_SOURCE_DIR로 지정 가능)'}`);
    }
    try {
      // 시작할 때 한 번 읽어 단계 설명 현황과 문제를 바로 보여 준다(문제가 있으면 reportStepsWarnings가 출력).
      const described = readDiagrams().filter((diagram) => diagram.steps);
      if (described.length > 0) {
        const count = described.reduce((sum, diagram) => sum + Object.keys(diagram.steps).length, 0);
        console.log(`[단계 설명] 설명이 있는 흐름 ${described.length}개 · 단계 ${count}개`);
      }
    } catch (error) {
      console.warn(`다이어그램 원본을 읽지 못했습니다: ${error.message}`);
    }
  });
}

module.exports = {
  PORT,
  SOURCE_MARKDOWN_PATH,
  VIEWER_CONFIG_PATH,
  collectStepsWarnings,
  createServer,
  extractFileName,
  parseDiagrams,
  parseStepsSource,
  readViewerConfig,
};

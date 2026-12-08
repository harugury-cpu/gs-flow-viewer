#!/usr/bin/env node
/**
 * 렌더링 검사. 흐름도 원본의 모든 섹션을 실제 브라우저(화면 없는 Chrome·Edge·Chromium)로 그려 보고,
 * 겹침·잘림·글자 위를 지나가는 선이 있는 섹션만 알려 준다. 섹션마다 화면을 직접 들여다보는 확인을 대신한다.
 *
 *   node scripts/render-check.js [--file <diagrams.md>] [--all] [--timeout <초>]
 *
 * 원본 경로: --file → DIAGRAM_SOURCE → 뷰어의 diagrams.local.md → diagrams.md
 * 브라우저: FLOW_BROWSER(실행 파일 경로) → 흔한 설치 위치의 Chrome·Edge·Chromium·Brave
 * 끝나는 값: 0 문제 없음 · 1 고칠 문제 있음 · 2 검사하지 못함(브라우저 없음·시간 초과)
 */
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function parseArgs(argv) {
  const options = { all: false, timeout: 180 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--file') options.file = argv[++index];
    else if (arg === '--timeout') options.timeout = Number(argv[++index]) || options.timeout;
    else if (arg === '--all') options.all = true;
  }
  return options;
}

function onPath(command) {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0] || null;
  } catch {
    return null;
  }
}

function findBrowser(env = process.env) {
  if (env.FLOW_BROWSER) return fs.existsSync(env.FLOW_BROWSER) ? env.FLOW_BROWSER : null;
  const home = os.homedir();
  const candidates = process.platform === 'darwin' ? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ] : process.platform === 'win32' ? [
    ...['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((key) => (env[key] ? [
      path.join(env[key], 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(env[key], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ] : [])),
  ] : [];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (found) return found;
  for (const command of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'chrome']) {
    const resolved = onPath(command);
    if (resolved) return resolved;
  }
  return null;
}

/** 검사 결과를 글로. 문제 있는 섹션만(all이면 전부) 적고 마지막에 요약한다. { lines, problems, notes } */
function formatResult(result, { all = false } = {}) {
  const lines = [];
  let problems = 0;
  let notes = 0;
  for (const section of result.sections || []) {
    const items = section.problems || [];
    const hard = items.filter((item) => item.level !== '참고');
    problems += hard.length;
    notes += items.length - hard.length;
    if (items.length === 0 && !all) continue;
    lines.push(`[${hard.length > 0 ? '문제' : items.length > 0 ? '참고' : '정상'}] ${section.heading}`);
    for (const item of items) lines.push(`  ${item.level}: ${item.text}`);
  }
  if (result.failure) lines.push(`[검사 중단] ${result.failure}`);
  lines.push(`그려 본 섹션 ${(result.sections || []).length}개 · 고칠 문제 ${problems}건 · 참고 ${notes}건`);
  return { lines, problems, notes };
}

/** 뷰어 서버와 브라우저를 띄워 검사 결과를 받는다. */
function runRenderCheck({ file, browser, timeoutSeconds = 180 }) {
  // 서버는 불러올 때 원본 경로를 정하므로 먼저 알려 준다.
  if (file) process.env.DIAGRAM_SOURCE = path.resolve(file);
  const { createServer, SOURCE_MARKDOWN_PATH } = require('../server');
  return new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-viewer-render-'));
    let child = null;
    let finished = false;
    const finish = (error, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (child && child.exitCode === null) child.kill();
      server.close();
      // 브라우저가 프로필 폴더를 놓은 뒤에 지운다.
      setTimeout(() => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }), 300).unref();
      if (error) reject(error);
      else resolve({ ...result, file: SOURCE_MARKDOWN_PATH });
    };
    const server = createServer({ ask: { enabled: false }, renderCheck: (result) => finish(null, result) });
    const timer = setTimeout(() => finish(new Error(`${timeoutSeconds}초 안에 끝나지 않았습니다.`)), timeoutSeconds * 1000);
    server.on('error', (error) => finish(error));
    server.listen(0, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/`;
      child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
        '--disable-extensions', '--hide-scrollbars', '--window-size=1440,1000', '--remote-debugging-port=0',
        `--user-data-dir=${profile}`, url], { stdio: 'ignore' });
      child.on('error', (error) => finish(error));
      child.on('exit', () => setTimeout(() => finish(new Error('브라우저가 결과를 보내기 전에 끝났습니다.')), 200));
    });
  });
}

async function main(argv) {
  const options = parseArgs(argv);
  const browser = findBrowser();
  if (!browser) {
    console.log('[검사 못 함] Chrome·Edge·Chromium을 찾지 못했습니다. FLOW_BROWSER에 실행 파일 경로를 넣거나, 렌더링은 확인하지 못했다고 보고합니다.');
    return 2;
  }
  let result;
  try {
    result = await runRenderCheck({ file: options.file, browser, timeoutSeconds: options.timeout });
  } catch (error) {
    console.log(`[검사 못 함] ${error.message}`);
    return 2;
  }
  const formatted = formatResult(result, options);
  formatted.lines.forEach((line) => console.log(line));
  if (result.failure) return 2;
  return formatted.problems > 0 ? 1 : 0;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => process.exit(code));

module.exports = { findBrowser, formatResult, runRenderCheck };

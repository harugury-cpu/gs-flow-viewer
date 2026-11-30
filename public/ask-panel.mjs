/* 클로드에게 묻기(선택 기능) — 화면 쪽
 *
 * 뷰어 서버가 이 컴퓨터 주소로 준 화면에서만 app.js가 이 파일을 불러온다(window.FLOW_VIEWER_ASK의 토큰).
 * 질문을 서버(/api/ask)로 보내면 서버가 실행한 사람의 Claude Code로 답을 받아 온다.
 * - 여는 버튼은 화면 오른쪽 위에 떠 있는 아이콘이다(헤더의 테마·내보내기 버튼과 따로).
 * - 패널은 단계 설명 기둥과 같은 칸(넓은 화면은 캔버스 오른쪽, 좁은 화면은 따라가기 줄 아래)에 번갈아 뜬다.
 * - 답의 「관련 위치」는 실제 흐름도와 대조한 뒤에만 이동 버튼이 되고, 못 찾은 위치는 글자로만 남긴다.
 * - 답 글은 텍스트 노드로만 그린다(innerHTML 없음). 문단·목록·`code`·**굵게**·코드 블록만 표시한다.
 * - 만든 요소에는 data-export="omit"을 붙여 HTML 내보내기에서 빠지게 한다.
 */

const TITLE = '클로드에게 묻기';
const DEFAULT_STEP_QUESTION = '이 단계가 실제 코드에서 어떻게 동작하는지 설명해 줘.';
const DEFAULT_FLOW_QUESTION = '이 흐름이 실제 코드에서 어떻게 동작하는지 설명해 줘.';

/** 질문할 수 없을 때 화면에 보일 안내. 문자열 조각 중 { code }는 명령어로 표시한다. */
const GUIDES = {
  cli_missing: {
    title: 'Claude Code CLI를 찾지 못했습니다',
    steps: [
      ['Claude Code를 설치합니다 — ', { code: 'docs.claude.com/en/docs/claude-code' }],
      ['다른 위치에 설치했다면 뷰어를 ', { code: 'FLOW_CLAUDE_BIN=<claude 경로>' }, '로 다시 실행합니다'],
    ],
  },
  not_logged_in: {
    title: 'Claude Code 로그인이 필요합니다',
    steps: [
      ['이 뷰어를 띄운 컴퓨터의 터미널에서 ', { code: 'claude auth login' }, '을 실행합니다'],
      ['다른 Claude Code 세션 안에서 뷰어를 띄웠다면, 일반 터미널에서 뷰어를 다시 띄웁니다'],
    ],
  },
  cli_outdated: {
    title: 'Claude Code를 업데이트해야 합니다',
    steps: [['터미널에서 ', { code: 'claude update' }, '를 실행한 뒤 다시 확인합니다']],
  },
  server: {
    title: '뷰어 서버에 연결하지 못했습니다',
    steps: [['뷰어 서버가 켜져 있는지 확인하고 화면을 새로고침합니다']],
  },
};

const FAILURE_TEXT = {
  not_logged_in: '로그인이 필요해 답하지 못했습니다. 아래 안내를 따라 주세요.',
  cli_missing: 'Claude Code CLI를 찾지 못해 답하지 못했습니다. 아래 안내를 따라 주세요.',
  cli_outdated: '지금 Claude Code가 이 기능의 옵션을 모릅니다. 아래 안내를 따라 주세요.',
  rate_limited: '사용 한도에 걸렸습니다. 잠시 뒤 다시 보내 주세요.',
  timeout: '답이 너무 오래 걸려 멈췄습니다. 질문 범위를 좁혀 다시 보내 주세요.',
  busy: '다른 질문이 아직 진행 중입니다. 끝난 뒤 다시 보내 주세요.',
  session_lost: '이전 대화를 찾지 못했습니다. 다음 질문은 새 대화로 시작합니다.',
  stopped: '멈췄습니다.',
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 떠 있는 버튼 아이콘(말풍선 + 반짝임 / 닫기 ×). 글자색(currentColor)을 따라 테마가 바뀌어도 맞는다. */
function fabIcon(kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `ask-fab__icon ask-fab__icon--${kind}`);
  const paths = kind === 'close'
    ? ['M7 7l10 10', 'M17 7L7 17']
    : ['M5.5 4.5h13a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H12l-4.5 3.5v-3.5h-2a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2z',
      // 변을 안쪽으로 휜 네 갈래 반짝임(✦) — 직선 변이면 작은 크기에서 +로 읽힌다.
      'M12 6.5Q12.45 10.3 16.25 10.75Q12.45 11.2 12 15Q11.55 11.2 7.75 10.75Q11.55 10.3 12 6.5Z'];
  paths.forEach((d) => {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  });
  return svg;
}

function textButton(label, onClick, className = 'text-button') {
  const control = el('button', className, label);
  control.type = 'button';
  control.addEventListener('click', onClick);
  return control;
}

function appendInline(parent, text) {
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parent.append(text.slice(last, match.index));
    const token = match[0];
    parent.append(token.startsWith('`')
      ? el('code', 'ask-md__code', token.slice(1, -1))
      : el('strong', '', token.slice(2, -2)));
    last = match.index + token.length;
  }
  if (last < text.length) parent.append(text.slice(last));
}

/** 답 글을 DOM으로 그린다. 모르는 문법은 글자 그대로 둔다. */
function renderAnswerText(container, text) {
  let paragraph = [];
  let list = null;
  let code = null;
  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const node = el('p');
    appendInline(node, paragraph.join(' '));
    container.append(node);
    paragraph = [];
  };
  for (const line of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    if (code) {
      if (/^\s*```/.test(line)) {
        code = null;
      } else {
        code.textContent += `${code.textContent ? '\n' : ''}${line}`;
      }
      continue;
    }
    if (/^\s*```/.test(line)) {
      flushParagraph();
      list = null;
      const pre = el('pre', 'ask-md__pre');
      code = el('code');
      pre.append(code);
      container.append(pre);
      continue;
    }
    const item = line.match(/^(\s*)(?:[-*•]|(\d+)[.)])\s+(.*)$/);
    if (item) {
      flushParagraph();
      const indent = item[1].replace(/\t/g, '  ').length;
      const ordered = Boolean(item[2]);
      const newList = () => {
        const node = el(ordered ? 'ol' : 'ul', 'ask-md__list');
        // 번호 목록이 중간에서 다시 시작해도 원래 번호를 이어 쓴다.
        if (ordered && Number(item[2]) > 1) node.start = Number(item[2]);
        return { ordered, indent, node, last: null, child: null };
      };
      let target;
      if (list && indent > list.indent && list.last) {
        // 들여쓴 항목은 바로 위 항목 안의 하위 목록으로 넣는다.
        if (!list.child || list.child.ordered !== ordered) {
          list.child = newList();
          list.last.append(list.child.node);
        }
        target = list.child;
      } else {
        if (!list || list.ordered !== ordered) {
          list = newList();
          container.append(list.node);
        }
        list.child = null;
        target = list;
      }
      const row = el('li');
      appendInline(row, item[3]);
      target.node.append(row);
      target.last = row;
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      list = null;
      continue;
    }
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (heading) {
      flushParagraph();
      list = null;
      const node = el('p', 'ask-md__heading');
      appendInline(node, heading[1]);
      container.append(node);
      continue;
    }
    list = null;
    paragraph.push(line.trim());
  }
  flushParagraph();
}

/** 서버가 보내는 text/event-stream을 읽어 (event, data)로 넘긴다. */
async function readEvents(body, onEvent) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let split;
    while ((split = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      let event = 'message';
      let data = '';
      block.split('\n').forEach((line) => {
        if (line.startsWith('event: ')) event = line.slice(7).trim();
        if (line.startsWith('data: ')) data += line.slice(6);
      });
      let payload = {};
      try {
        payload = data ? JSON.parse(data) : {};
      } catch {
        payload = {};
      }
      onEvent(event, payload);
    }
  }
}

export function initAsk(api, config) {
  const token = config && config.token;
  const stage = api.elements.diagramStage;
  const viewport = document.querySelector('#diagramViewport');
  if (!token || !stage || !viewport) return;

  const state = {
    open: false,
    status: null,
    statusPromise: null,
    session: null,
    context: null,
    running: null,
  };

  /* ——— 요소 만들기 ———
   * 여는 버튼은 헤더 동작(테마·내보내기)과 섞이지 않게 화면 오른쪽 위에 따로 떠 있는 아이콘으로 둔다.
   * 스크롤해도 같은 자리에 있고, 열려 있으면 같은 자리가 닫기(×)가 된다.
   */
  const toggle = el('button', 'ask-fab');
  toggle.type = 'button';
  toggle.dataset.export = 'omit';
  toggle.setAttribute('aria-pressed', 'false');
  toggle.setAttribute('aria-controls', 'askPanel');
  const fabLabel = el('span', 'ask-fab__label', TITLE);
  fabLabel.setAttribute('aria-hidden', 'true');
  toggle.append(fabIcon('ask'), fabIcon('close'), fabLabel);
  document.body.append(toggle);

  const panel = el('aside', 'ask-panel');
  panel.id = 'askPanel';
  panel.hidden = true;
  panel.dataset.export = 'omit';
  panel.setAttribute('aria-label', TITLE);

  const head = el('div', 'ask-panel__head');
  const titleRow = el('div', 'ask-panel__title-row');
  const resetButton = textButton('새 대화', () => resetConversation());
  resetButton.hidden = true;
  const closeButton = textButton('닫기', () => setOpen(false));
  const actions = el('div', 'ask-panel__actions');
  actions.append(resetButton, closeButton);
  titleRow.append(el('h3', 'ask-panel__title', TITLE), actions);
  const sourceLine = el('p', 'ask-panel__source', '읽는 곳 확인 중');
  head.append(titleRow, sourceLine);

  const log = el('div', 'ask-log');
  log.setAttribute('aria-live', 'polite');
  const guide = el('div', 'ask-guide');
  guide.hidden = true;

  const form = el('form', 'ask-composer');
  const contextChip = el('div', 'ask-context');
  contextChip.hidden = true;
  const contextText = el('span', 'ask-context__text');
  const contextClear = textButton('×', () => setContext(null), 'ask-context__clear');
  contextClear.setAttribute('aria-label', '이 흐름·단계를 함께 보내지 않기');
  contextClear.title = '함께 보내지 않기';
  contextChip.append(el('span', 'ask-context__label', '함께 보냄'), contextText, contextClear);
  const input = el('textarea', 'ask-input');
  input.rows = 3;
  input.maxLength = 4000;
  input.setAttribute('aria-label', '질문');
  const composerRow = el('div', 'ask-composer__row');
  const hint = el('span', 'ask-composer__hint', 'Enter 보내기 · Shift+Enter 줄바꿈');
  const sendButton = el('button', 'ask-send', '보내기');
  sendButton.type = 'submit';
  composerRow.append(hint, sendButton);
  form.append(contextChip, input, composerRow);

  panel.append(head, log, guide, form);
  stage.insertBefore(panel, viewport);

  /* ——— 맥락(질문에 함께 넣을 흐름·단계) ——— */
  function diagramName(diagram) {
    return api.isOverview(diagram) ? '전체 구조' : diagram.displayName;
  }

  function flowContext() {
    const diagram = api.activeDiagram();
    if (!diagram || api.isOverview(diagram)) return null;
    return { flow: diagram.title, label: `${diagram.displayName} 흐름` };
  }

  function stepContext(diagramId, nodeId) {
    const diagram = api.diagrams().find((item) => item.id === diagramId);
    if (!diagram) return null;
    const hasStep = Boolean(diagram.steps && Object.hasOwn(diagram.steps, nodeId));
    const title = api.nodeTitle(diagram, nodeId) || nodeId;
    return {
      flow: diagram.title,
      node: nodeId,
      withStep: hasStep,
      label: `${diagram.displayName} 흐름 › ${title} 단계${hasStep ? ' + 적어 둔 설명' : ''}`,
    };
  }

  function setContext(context) {
    state.context = context;
    contextChip.hidden = !context;
    contextText.textContent = context ? context.label : '';
    updatePlaceholder();
  }

  function updatePlaceholder() {
    const context = state.context;
    if (context) {
      input.placeholder = `질문을 적어 주세요. 비워 두고 보내면 "${context.node ? DEFAULT_STEP_QUESTION : DEFAULT_FLOW_QUESTION}"를 묻습니다.`;
    } else {
      input.placeholder = state.session ? '이어서 묻기 — 같은 대화로 이어집니다' : '이 프로젝트 흐름에서 궁금한 점';
    }
  }

  /* ——— 열고 닫기 ——— */
  function syncLayout() {
    stage.classList.toggle('has-ask', state.open);
    panel.hidden = !state.open;
    toggle.setAttribute('aria-pressed', String(state.open));
    const fabName = state.open ? '질문창 닫기' : TITLE;
    toggle.setAttribute('aria-label', fabName);
    fabLabel.textContent = fabName;
    // 닫으면 설명 기둥이 돌아오는 흐름에서는 버튼 이름으로 그 결과를 알린다.
    closeButton.textContent = stage.classList.contains('has-steps') ? '단계 설명 보기' : '닫기';
  }

  function setOpen(open, context) {
    state.open = open;
    if (open && context !== undefined) setContext(context);
    syncLayout();
    if (open) {
      ensureStatus();
      // 위에 붙는 따라가기 줄·아이콘 밑(scroll-margin-top 띠)은 화면 안이어도 안 보인다. 'nearest'는 화면 안이면
      // 그 띠를 무시하고 움직이지 않으므로, 머리가 띠 안에 걸려 있으면 'start'로 띠 바로 아래에 맞춘다.
      const coveredTop = parseFloat(getComputedStyle(panel).scrollMarginTop) || 0;
      panel.scrollIntoView({ block: panel.getBoundingClientRect().top < coveredTop ? 'start' : 'nearest' });
      if (!form.hidden) {
        form.scrollIntoView({ block: 'nearest' });
        input.focus({ preventScroll: true });
      }
    } else {
      toggle.focus({ preventScroll: true });
    }
  }

  toggle.addEventListener('click', () => setOpen(!state.open, state.open ? undefined : flowContext()));
  document.addEventListener('flowviewer:rendered', syncLayout);
  api.setStepAsk(({ diagramId, nodeId }) => setOpen(true, stepContext(diagramId, nodeId)));

  /* ——— 사용할 수 있는지(CLI·로그인)와 읽는 곳 ——— */
  function renderSource(source) {
    sourceLine.classList.remove('is-notice');
    sourceLine.removeAttribute('title');
    if (source && source.configured) {
      sourceLine.textContent = `읽는 곳: ${source.name} 폴더의 소스`;
      sourceLine.title = source.path;
      return;
    }
    sourceLine.classList.add('is-notice');
    if (source && source.problem) {
      sourceLine.textContent = `${source.problem} · 다이어그램만 보고 답함`;
    } else if (source && source.via === 'example') {
      sourceLine.textContent = '기본 예시라 읽을 소스가 없음 · 다이어그램만 보고 답함';
    } else {
      sourceLine.textContent = '소스 폴더를 정하지 않음 · 다이어그램만 보고 답함 (FLOW_SOURCE_DIR)';
    }
  }

  function renderGuide(code, detail) {
    const info = GUIDES[code] || GUIDES.server;
    const list = el('ol', 'ask-guide__steps');
    info.steps.forEach((parts) => {
      const row = el('li');
      parts.forEach((part) => row.append(typeof part === 'string' ? part : el('code', 'ask-md__code', part.code)));
      list.append(row);
    });
    const retry = textButton('다시 확인', () => ensureStatus(true), 'action-button ask-guide__retry');
    guide.replaceChildren(
      el('strong', 'ask-guide__title', info.title),
      el('p', 'ask-guide__lead', '질문창을 쓰려면 아래가 필요합니다.'),
      list,
      ...(detail ? [el('p', 'ask-guide__detail', detail)] : []),
      retry,
    );
  }

  function renderStatus() {
    const status = state.status;
    renderSource(status && status.source);
    const ready = Boolean(status && status.ready);
    guide.hidden = ready;
    form.hidden = !ready;
    if (!ready) renderGuide(status ? status.code : 'server', status && status.detail);
  }

  function ensureStatus(force = false) {
    if (state.statusPromise && !force) return state.statusPromise;
    sourceLine.textContent = '읽는 곳 확인 중';
    state.statusPromise = fetch('/api/ask/status', { headers: { 'X-Flow-Viewer-Token': token }, cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((status) => { state.status = status; })
      .catch((error) => { state.status = { ready: false, code: 'server', detail: error.message }; })
      .then(() => {
        renderStatus();
        if (state.open && !form.hidden && force) input.focus({ preventScroll: true });
        return state.status;
      });
    return state.statusPromise;
  }

  /* ——— 질문·답 기록 ——— */
  function resolveRef(ref) {
    const diagrams = api.diagrams();
    const flow = String(ref.flow || '').trim();
    let diagram = diagrams.find((item) => item.title === flow)
      || diagrams.find((item) => `${item.title} | ${item.displayName}` === flow)
      || (flow === '전체 구조' ? diagrams.find((item) => api.isOverview(item)) : null);
    if (!diagram) {
      const named = diagrams.filter((item) => item.displayName === flow || item.fileName === flow);
      diagram = named.length === 1 ? named[0] : null;
    }
    if (!diagram) return null;
    const nodeTitle = ref.node ? api.nodeTitle(diagram, ref.node) : '';
    return {
      diagram,
      nodeId: nodeTitle ? ref.node : null,
      label: nodeTitle ? `${diagramName(diagram)} › ${nodeTitle}` : diagramName(diagram),
      missingNode: Boolean(ref.node && !nodeTitle),
    };
  }

  /** 누를 수 있는 위치는 버튼 목록으로, 흐름도에서 못 찾은 위치는 목록 뒤에 한 줄로 따로 모은다. */
  function renderRefs(refs) {
    const items = Array.isArray(refs) ? refs : [];
    if (items.length === 0) return [];
    const list = el('ul', 'ask-refs');
    const buttons = [];
    const missing = [];
    items.forEach((ref) => {
      const found = resolveRef(ref);
      if (!found) {
        missing.push(`${ref.flow}${ref.node ? ` › ${ref.node}` : ''}`);
        return;
      }
      const row = el('li', 'ask-ref');
      const go = textButton(found.label, async () => {
        buttons.forEach((other) => other.removeAttribute('aria-current'));
        go.setAttribute('aria-current', 'true');
        await api.goTo(found.diagram.id, found.nodeId);
      }, 'action-button ask-ref__button');
      buttons.push(go);
      row.append(go);
      // 노드를 못 찾은 위치는 버튼 이름이 흐름 이름뿐이라, 누르면 그 흐름이 열린다는 것이 이름으로 보인다.
      if (ref.note) row.append(el('span', 'ask-ref__note', ref.note));
      list.append(row);
    });
    return [
      el('h4', 'ask-refs__title', '관련 위치 — 누르면 그림에서 그 단계로 이동'),
      ...(buttons.length ? [list] : []),
      ...(missing.length ? [el('p', 'ask-ref__missing',
        `답에 나온 위치 중 ${missing.length}곳(${missing.join(', ')})은 이 흐름도에 없어 버튼을 만들지 않았습니다.`)] : []),
    ];
  }

  /** 이 질문이 기록 맨 위에 오게 하고, 다음 질문을 쓸 입력칸이 화면 안에 있게 한다. */
  function showTurn(root) {
    log.scrollTop += root.getBoundingClientRect().top - log.getBoundingClientRect().top;
    if (!form.hidden) form.scrollIntoView({ block: 'nearest' });
  }

  function createTurn(questionText, context) {
    const root = el('section', 'ask-turn');
    const question = el('div', 'ask-turn__question');
    if (context) question.append(el('span', 'ask-turn__context', context.label));
    question.append(el('p', 'ask-turn__q', questionText));
    const progress = el('p', 'ask-turn__progress', 'Claude Code 시작하는 중');
    root.append(question, progress);
    log.append(root);
    showTurn(root);
    let progressText = 'Claude Code 시작하는 중';
    let seconds = 0;
    const paint = () => { progress.textContent = `${progressText} · ${seconds}초`; };
    const timer = setInterval(() => { seconds += 1; paint(); }, 1000);
    const stop = () => {
      clearInterval(timer);
      progress.remove();
    };
    return {
      progress(text) {
        progressText = text;
        paint();
      },
      answer(data) {
        stop();
        const body = el('div', 'ask-turn__answer');
        renderAnswerText(body, data.answer || '(답이 비어 있습니다)');
        root.append(body, ...renderRefs(data.refs));
        const meta = data.meta || {};
        root.append(el('p', 'ask-turn__meta', `읽은 파일 ${meta.filesRead || 0}개 · ${meta.seconds || seconds}초`));
        showTurn(root);
      },
      fail(code, message) {
        stop();
        root.append(el('p', 'ask-turn__error', FAILURE_TEXT[code] || message || '답을 받지 못했습니다.'));
        // 원인을 확인할 수 있게 CLI가 낸 원문은 작게 한 번만 남긴다.
        if (FAILURE_TEXT[code] && message && code !== 'stopped') root.append(el('p', 'ask-turn__meta', message));
        showTurn(root);
      },
    };
  }

  function setRunning(controller) {
    state.running = controller;
    sendButton.textContent = controller ? '멈추기' : '보내기';
    sendButton.classList.toggle('is-stop', Boolean(controller));
    resetButton.hidden = !state.session && log.childElementCount === 0;
  }

  function resetConversation() {
    if (state.running) state.running.abort();
    state.session = null;
    log.replaceChildren();
    resetButton.hidden = true;
    updatePlaceholder();
    input.focus({ preventScroll: true });
  }

  async function send() {
    const typed = input.value.trim();
    const context = state.context;
    if (!typed && !context) {
      input.focus();
      return;
    }
    const shown = typed || (context && context.node ? DEFAULT_STEP_QUESTION : DEFAULT_FLOW_QUESTION);
    const turn = createTurn(shown, context);
    input.value = '';
    setContext(null);
    const controller = new AbortController();
    setRunning(controller);
    let finished = false;
    const restore = () => {
      // 실패하면 다시 보낼 수 있게 질문을 입력칸에 돌려놓는다.
      if (!input.value) input.value = typed;
      if (!state.context && context) setContext(context);
    };
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Flow-Viewer-Token': token },
        body: JSON.stringify({
          question: typed,
          session: state.session,
          context: context ? { flow: context.flow, node: context.node || null, withStep: Boolean(context.withStep) } : null,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || `HTTP ${response.status}`);
      }
      await readEvents(response.body, (event, data) => {
        if (event === 'progress') turn.progress(data.text || '');
        if (event === 'answer') {
          finished = true;
          state.session = data.session || state.session;
          turn.answer(data);
        }
        if (event === 'failure') {
          finished = true;
          turn.fail(data.code, data.message);
          if (data.code === 'session_lost') state.session = null;
          if (GUIDES[data.code]) {
            // 원문은 위 질문 기록에 이미 있으므로 안내에는 반복하지 않는다.
            state.status = { ...(state.status || {}), ready: false, code: data.code, detail: null };
            renderStatus();
          }
          restore();
        }
      });
      if (!finished) {
        turn.fail('', '답을 받기 전에 연결이 끝났습니다.');
        restore();
      }
    } catch (error) {
      if (controller.signal.aborted) {
        turn.fail('stopped');
      } else {
        turn.fail('', `질문을 보내지 못했습니다: ${error.message}`);
      }
      restore();
    } finally {
      setRunning(null);
      updatePlaceholder();
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.running) {
      state.running.abort();
      return;
    }
    send();
  });
  input.addEventListener('keydown', (event) => {
    // 한글 조합 중 Enter는 글자를 확정할 뿐 보내지 않는다.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  updatePlaceholder();
  syncLayout();
}

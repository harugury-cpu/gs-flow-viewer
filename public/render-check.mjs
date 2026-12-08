/* 렌더링 검사 — 화면 쪽
 *
 * scripts/render-check.js가 띄운 서버의 화면에서만 불려 온다. 모든 흐름을 차례로 그려 보고, 그려진 좌표로
 * 겹침·잘림·글자 위를 지나가는 선을 찾아 서버에 알린다. 사람이나 AI가 섹션마다 화면을 들여다보던 확인을 대신한다.
 * 찾는 것은 좌표로 판정되는 것뿐이다. 문구가 알맞은지, 흐름이 맞는지는 보지 못한다.
 */

const SAMPLE_STEP = 5;
const ROW_LIMIT = 6;

/* ——— 좌표 계산(브라우저 없이도 쓸 수 있는 순수 함수) ——— */

export function shrink(box, by) {
  return { left: box.left + by, top: box.top + by, right: box.right - by, bottom: box.bottom - by };
}

export function overlap(a, b) {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? { width, height } : null;
}

export function contains(box, point) {
  return point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom;
}

/** 가운데 좌표가 가까운 것끼리 한 줄로 묶어, 줄마다 몇 개인지 센다. */
export function rowCounts(centers, tolerance = 12) {
  const rows = [];
  for (const center of [...centers].sort((a, b) => a - b)) {
    const row = rows[rows.length - 1];
    if (row && center - row.last <= tolerance) {
      row.count += 1;
      row.last = center;
    } else {
      rows.push({ count: 1, last: center });
    }
  }
  return rows.map((row) => row.count);
}

/** 상자 안에 고르게 찍은 점 9개. 도형(마름모 등)과 실제로 겹치는지 볼 때 쓴다. */
export function gridPoints(box) {
  const points = [];
  for (const fx of [0.1, 0.5, 0.9]) {
    for (const fy of [0.1, 0.5, 0.9]) {
      points.push({ x: box.left + (box.right - box.left) * fx, y: box.top + (box.bottom - box.top) * fy });
    }
  }
  return points;
}

/** 글자 상자가 노드 도형과 겹치는가. 노드에 hit이 있으면 도형 모양으로, 없으면 상자로 본다. */
function coversNode(box, node) {
  const hit = overlap(box, shrink(node.box, 2));
  if (!hit || hit.width <= 2 || hit.height <= 2) return false;
  return !node.hit || gridPoints(box).some((point) => contains(node.box, point) && node.hit(point));
}

/**
 * 그려진 것의 좌표로 문제를 찾는다.
 * 문제 = 글자가 가려지거나 잘려 읽을 수 없는 것(고친다). 참고 = 읽을 수는 있지만 헷갈릴 수 있는 것(한 번 보고 판단한다).
 * Mermaid는 묶음 → 선 → 엣지 라벨 → 노드 순서로 그리므로 선은 노드·엣지 라벨의 뒤로 지나간다. 묶음 제목은 뷰어가 선보다
 * 위 층으로 옮겨 그리고, 옮기지 못해 묶음과 같은 층에 남은 제목만 선에 덮인다.
 * @param {object} drawn
 * @param {Array<{id?:string, name:string, box:object, shape?:object, label?:object, hit?:Function}>} drawn.nodes
 *   box=노드 전체, shape=도형, label=글자, hit(point)=그 점이 도형 안인가(마름모·둥근 도형은 네모 상자와 다르다. 없으면 상자로 본다)
 * @param {Array<{points:Array<{x:number,y:number}>, from?:string, to?:string}>} drawn.edges 선을 따라 찍은 점과 양 끝 노드 ID
 * @param {Array<{text:string, box:object}>} drawn.edgeLabels
 * @param {Array<{text:string, box:object, onTop?:boolean}>} drawn.groupTitles onTop=선보다 위 층에 그려짐
 * @param {string} drawn.direction TD·TB·BT·LR·RL
 * @returns {Array<{kind:string, level:'문제'|'참고', text:string}>}
 */
export function findProblems(drawn) {
  const problems = [];
  const add = (kind, text, level = '문제') => {
    if (!problems.some((item) => item.text === text)) problems.push({ kind, level, text });
  };
  const { nodes, edges, edgeLabels, groupTitles } = drawn;

  for (const node of nodes) {
    if (node.shape && node.label) {
      const over = Math.max(node.shape.left - node.label.left, node.label.right - node.shape.right,
        node.shape.top - node.label.top, node.label.bottom - node.shape.bottom);
      if (over > 3) add('label-cut', `노드 ${node.name}: 라벨이 도형 밖으로 ${Math.round(over)}px 나갑니다. 라벨을 줄이거나 <br/>로 나눕니다.`);
    }
    if (node.clipped) add('label-cut', `노드 ${node.name}: 라벨이 잘립니다. 라벨을 줄이거나 <br/>로 나눕니다.`);
  }

  for (let a = 0; a < nodes.length; a += 1) {
    for (let b = a + 1; b < nodes.length; b += 1) {
      const hit = overlap(shrink(nodes[a].box, 2), shrink(nodes[b].box, 2));
      if (!hit || hit.width <= 2 || hit.height <= 2) continue;
      const shared = { left: Math.max(nodes[a].box.left, nodes[b].box.left), top: Math.max(nodes[a].box.top, nodes[b].box.top),
        right: Math.min(nodes[a].box.right, nodes[b].box.right), bottom: Math.min(nodes[a].box.bottom, nodes[b].box.bottom) };
      const inBoth = (point) => (!nodes[a].hit || nodes[a].hit(point)) && (!nodes[b].hit || nodes[b].hit(point));
      if (gridPoints(shared).some(inBoth)) add('node-overlap', `노드 ${nodes[a].name}과(와) ${nodes[b].name}이(가) 겹칩니다.`);
    }
  }

  // 선마다 양 끝 노드는 빼고, 그 밖의 노드 도형 위를 지나가는지 본다. 스치는 것은 빼려고 연달아 두 점 이상일 때만 센다.
  edges.forEach((edge) => {
    if (edge.points.length < 2) return;
    const ends = [edge.points[0], edge.points[edge.points.length - 1]];
    for (const node of nodes) {
      if (edge.from || edge.to) {
        if (node.id === edge.from || node.id === edge.to) continue;
      } else if (ends.some((point) => contains(shrink(node.box, -10), point))) {
        continue;
      }
      const inner = shrink(node.box, 3);
      const inside = (point) => contains(inner, point) && (!node.hit || node.hit(point));
      if (edge.points.some((point, index) => index > 0 && inside(point) && inside(edge.points[index - 1]))) {
        add('edge-behind-node', `${edge.from && edge.to ? `${edge.from} → ${edge.to} ` : ''}선이 노드 ${node.name} 뒤로 지나가 그 노드에서 나오는 선처럼 보일 수 있습니다.`, '참고');
      }
    }
    for (const title of groupTitles) {
      const inner = shrink(title.box, 2);
      if (!edge.points.some((point) => contains(inner, point))) continue;
      if (title.onTop) add('edge-behind-title', `선이 묶음 제목 「${title.text}」 뒤로 지나갑니다.`, '참고');
      else add('edge-over-title', `선이 묶음 제목 「${title.text}」 위를 지나갑니다.`);
    }
  });

  // 엣지 라벨은 가장 가까운 선의 것으로 보고, 다른 선이 그 위를 지나가는지 본다.
  edgeLabels.forEach((label, index) => {
    const center = { x: (label.box.left + label.box.right) / 2, y: (label.box.top + label.box.bottom) / 2 };
    let own = -1;
    let best = Infinity;
    edges.forEach((edge, edgeIndex) => {
      for (const point of edge.points) {
        const distance = Math.hypot(point.x - center.x, point.y - center.y);
        if (distance < best) {
          best = distance;
          own = edgeIndex;
        }
      }
    });
    const inner = shrink(label.box, 2);
    edges.forEach((edge, edgeIndex) => {
      if (edgeIndex !== own && edge.points.some((point) => contains(inner, point))) {
        add('edge-behind-label', `다른 선이 엣지 라벨 「${label.text}」 뒤로 지나가 그 선의 라벨처럼 보일 수 있습니다.`, '참고');
      }
    });
    for (const node of nodes) {
      if (coversNode(inner, node)) add('label-overlap', `엣지 라벨 「${label.text}」이(가) 노드 ${node.name}에 가려집니다.`);
    }
    for (const other of edgeLabels.slice(index + 1)) {
      const hit = overlap(inner, shrink(other.box, 2));
      if (hit && hit.width > 2 && hit.height > 2) add('label-overlap', `엣지 라벨 「${label.text}」과(와) 「${other.text}」이(가) 겹칩니다.`);
    }
  });

  for (const title of groupTitles) {
    for (const node of nodes) {
      if (coversNode(shrink(title.box, 1), node)) add('title-overlap', `묶음 제목 「${title.text}」이(가) 노드 ${node.name}에 가려집니다.`);
    }
  }

  const horizontal = /^(LR|RL)$/.test(drawn.direction || '');
  const centers = nodes.map((node) => (horizontal ? (node.box.left + node.box.right) / 2 : (node.box.top + node.box.bottom) / 2));
  const widest = Math.max(0, ...rowCounts(centers));
  if (widest > ROW_LIMIT) add('wide', `한 줄에 노드가 ${widest}개 놓입니다(대략 ${ROW_LIMIT}개 이하 권장). 단계를 묶거나 순서를 바꿔 봅니다.`, '참고');

  return problems;
}

/* ——— 화면에서 좌표 읽기 ——— */

function boxOf(element) {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

function nodeIdOf(renderedId) {
  const match = /flowchart-(.+)-\d+$/.exec(renderedId || '');
  return match ? match[1] : renderedId;
}

function oneLine(text, limit = 28) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function samplePath(path) {
  const points = [];
  let total = 0;
  try {
    total = path.getTotalLength();
  } catch {
    return points;
  }
  const matrix = path.getScreenCTM();
  if (!matrix || !total) return points;
  for (let at = 0; at <= total; at += SAMPLE_STEP) {
    const point = path.getPointAtLength(at).matrixTransform(matrix);
    points.push({ x: point.x, y: point.y });
  }
  const last = path.getPointAtLength(total).matrixTransform(matrix);
  points.push({ x: last.x, y: last.y });
  return points;
}

/** 도형을 이루는 요소들로 "이 화면 좌표가 도형 안인가"를 만든다. 마름모의 빈 모서리는 도형 밖이다. */
function hitTester(shapes) {
  const parts = shapes.filter((shape) => typeof shape.isPointInFill === 'function' && shape.getScreenCTM());
  if (parts.length === 0) return null;
  const svg = parts[0].ownerSVGElement;
  return (point) => parts.some((shape) => {
    const local = svg.createSVGPoint();
    local.x = point.x;
    local.y = point.y;
    try {
      return shape.isPointInFill(local.matrixTransform(shape.getScreenCTM().inverse()));
    } catch {
      return true;
    }
  });
}

/** 선 요소 ID(…L_<시작>_<끝>_<번호>)에서 양 끝 노드 ID를 찾는다. ID에 밑줄이 있을 수 있어 실제 노드 ID와 맞춰 본다. */
function edgeEnds(pathId, nodeIds) {
  const match = /L[_-](.+)[_-]\d+$/.exec(pathId || '');
  if (!match) return {};
  for (const from of nodeIds) {
    if (!match[1].startsWith(from)) continue;
    const to = match[1].slice(from.length + 1);
    if (/[_-]/.test(match[1][from.length] || '') && nodeIds.includes(to)) return { from, to };
  }
  return {};
}

function readDrawn(api, diagram) {
  const mount = api.elements.diagramMount;
  const nodes = [...mount.querySelectorAll('g.node')].map((element) => {
    const id = nodeIdOf(element.id);
    const title = api.nodeTitle(diagram, id);
    const shapes = [...element.querySelectorAll(':scope > rect, :scope > polygon, :scope > circle, :scope > ellipse, :scope > path, :scope > .label-container, :scope > .label-container *, :scope > g > .label-container')]
      .filter((item) => !item.closest('foreignObject'));
    const shape = shapes[0];
    const holder = element.querySelector('foreignObject');
    const label = holder && (holder.querySelector('.nodeLabel') || holder.firstElementChild);
    const inner = holder && holder.firstElementChild;
    return {
      id,
      hit: hitTester(shapes),
      name: title ? `${id}(${oneLine(title)})` : id,
      box: boxOf(element),
      shape: shape ? boxOf(shape) : null,
      label: label ? boxOf(label) : null,
      clipped: Boolean(inner && (inner.scrollWidth > inner.clientWidth + 1 || inner.scrollHeight > inner.clientHeight + 1)),
    };
  });
  const nodeIds = nodes.map((node) => node.id).sort((a, b) => b.length - a.length);
  const edges = [...new Set([...mount.querySelectorAll('.edgePaths path, path.flowchart-link')])]
    .map((path) => ({ points: samplePath(path), ...edgeEnds(path.id, nodeIds) }));
  // 라벨 하나가 바깥 g.edgeLabel과 안쪽 span.edgeLabel 두 겹으로 그려지므로 바깥 것만 센다.
  const edgeLabels = [...mount.querySelectorAll('g.edgeLabels > g.edgeLabel')]
    .map((element) => ({ text: oneLine(element.textContent, 20), box: boxOf(element) }))
    .filter((label) => label.text && label.box.right - label.box.left > 1);
  // 제목이 선보다 뒤에 그려지면(문서 순서가 앞) 선이 글자를 덮고, 위 층에 있으면 선이 제목 뒤로 지나간다.
  const edgeLayer = mount.querySelector('.edgePaths');
  const groupTitles = [...mount.querySelectorAll('.flow-group-title, g.cluster > .cluster-label')]
    .map((element) => ({ text: oneLine(element.textContent, 24), box: boxOf(element),
      onTop: Boolean(edgeLayer && (edgeLayer.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)) }))
    .filter((title) => title.text && title.box.right - title.box.left > 1);
  const direction = (/^\s*(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/m.exec(diagram.mermaidCode) || [])[1] || 'TD';
  return { nodes, edges, edgeLabels, groupTitles, direction };
}

function waitFor(test, timeoutMs) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (test()) resolve();
      else if (Date.now() - started > timeoutMs) reject(new Error('화면이 제시간에 그려지지 않았습니다.'));
      else setTimeout(tick, 30);
    };
    tick();
  });
}

const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

async function report(payload) {
  await fetch('/api/render-check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** 모든 흐름을 차례로 그려 보고 결과를 서버에 보낸다. */
export async function run(api) {
  const sections = [];
  const { elements } = api;
  const done = () => elements.diagramStatus.textContent === '렌더링 완료' || !elements.diagramError.hidden;
  try {
    await waitFor(() => api.diagrams().length > 0 && done(), 30000);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    for (const diagram of api.diagrams()) {
      let rendered = false;
      const onRendered = (event) => {
        if (event.detail && event.detail.diagramId === diagram.id) rendered = true;
      };
      document.addEventListener('flowviewer:rendered', onRendered);
      const alreadyOpen = api.activeDiagram() && api.activeDiagram().id === diagram.id;
      await api.goTo(diagram.id);
      await waitFor(() => rendered || !elements.diagramError.hidden || (alreadyOpen && done()), 30000);
      document.removeEventListener('flowviewer:rendered', onRendered);
      await settle();
      const heading = diagram.displayName && diagram.title !== diagram.displayName ? `${diagram.title} | ${diagram.displayName}` : diagram.title;
      if (!elements.diagramError.hidden) {
        sections.push({ heading, problems: [{ kind: 'render', level: '문제', text: oneLine(elements.diagramError.textContent, 300) }] });
        continue;
      }
      const drawn = readDrawn(api, diagram);
      sections.push({ heading, nodes: drawn.nodes.length, problems: findProblems(drawn) });
    }
    await report({ sections });
  } catch (error) {
    await report({ sections, failure: String(error && error.message ? error.message : error) });
  }
}

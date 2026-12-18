import { dateAt, formatDate } from './dates.js';
import { TYPES } from './types.js';
import { formatItemDates, isPoint, itemRange, overlaps } from './items.js';
import { packLanes, ticks } from './layout.js';

const MIN_SPAN = 6 / 365;
const MAX_SPAN = 1_300_000;
const LIMITS = [-1_100_000, 11_000];
const DRAG_THRESHOLD = 4;

const div = (className, parent) => {
  const node = document.createElement('div');
  node.className = className;
  parent?.append(node);
  return node;
};

/**
 * The zoomable timeline. It owns the visible range and draws what it is given;
 * the lanes, items and selection belong to the app.
 */
export function createTimeline(root, { onSelect, onMoveLane, onHideLane }) {
  const axis = div('axis', root);
  const ticksEl = div('axis-ticks', axis);
  const cursorLabel = div('cursor-label', axis);
  const body = div('body', root);
  const canvas = div('canvas', body);
  const grid = div('grid', canvas);
  const band = div('band', canvas);
  const cursor = div('cursor', canvas);
  const lanesEl = div('lanes', canvas);
  const itemsEl = div('items', canvas);
  body.tabIndex = 0;
  body.setAttribute('role', 'group');
  body.setAttribute('aria-label', 'Timeline. Arrow keys move, plus and minus zoom, 0 zooms to fit.');

  let items = [];
  let groups = [];
  let selectedId = null;
  let hoverId = null;
  let preview = null; // [from, to] of a search result being looked at
  let pointerX = null;
  let view = { start: 1300, span: 600 };
  let width = Math.max(body.clientWidth, 1);
  let layout = null;
  let layoutScale = null;
  let frame = 0;
  let animation = 0;
  const nodes = new Map();
  const laneNodes = new Map();

  const scale = () => width / view.span;
  const toX = (pos) => (pos - view.start) * scale();
  const toPos = (x) => view.start + x / scale();

  // Labels are measured rather than guessed so that packing is exact.
  const measure = document.createElement('canvas').getContext('2d');
  const widths = new Map();
  function labelWidth(item) {
    const key = `${item.type}|${item.title}`;
    if (!widths.has(key)) {
      const style = getComputedStyle(nodes.get(item.id).label);
      measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      widths.set(key, Math.ceil(measure.measureText(item.title).width) + 2);
    }
    return widths.get(key);
  }

  // --- Drawing ---------------------------------------------------------

  const invalidate = () => { frame ||= requestAnimationFrame(draw); };

  function draw() {
    frame = 0;
    if (!layout || layoutScale !== scale()) {
      layout = packLanes(groups, scale(), labelWidth);
      layoutScale = scale();
      canvas.style.height = `${layout.height}px`;
      drawLanes();
    }
    drawTicks();
    drawItems();
    drawBand();
    drawCursor();
  }

  function createLane(key) {
    const node = div('lane');
    const header = div('lane-header', node);
    const name = div('lane-name', header);
    const button = (text, onClick) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = text;
      el.addEventListener('click', onClick);
      header.append(el);
      return el;
    };
    const up = button('↑', () => onMoveLane(key, -1));
    const down = button('↓', () => onMoveLane(key, 1));
    const hide = button('Hide', () => onHideLane(key));
    // The header sits on the timeline, but using it must not drag, zoom or deselect.
    for (const type of ['pointerdown', 'click', 'dblclick']) {
      header.addEventListener(type, (e) => e.stopPropagation());
    }
    return { node, name, up, down, hide };
  }

  function drawLanes() {
    const { lanes } = layout;
    for (const key of laneNodes.keys()) {
      if (!lanes.some((lane) => lane.key === key)) laneNodes.delete(key);
    }
    const focused = lanesEl.contains(document.activeElement) ? document.activeElement : null;
    const ordered = lanes.map(({ key, label, top, height }, i) => {
      if (!laneNodes.has(key)) laneNodes.set(key, createLane(key));
      const { node, name, up, down, hide } = laneNodes.get(key);
      node.style.top = `${top}px`;
      node.style.height = `${height}px`;
      name.textContent = label;
      up.disabled = i === 0;
      down.disabled = i === lanes.length - 1;
      for (const [el, text] of [[up, `Move ${label} up`], [down, `Move ${label} down`], [hide, `Hide ${label}`]]) {
        el.title = text;
        el.setAttribute('aria-label', text);
      }
      return node;
    });
    // Reordering the DOM drops focus, so only do it when needed and restore it.
    if (ordered.length === lanesEl.children.length && ordered.every((n, i) => n === lanesEl.children[i])) return;
    lanesEl.replaceChildren(...ordered);
    if (focused?.isConnected) {
      const target = focused.disabled ? focused.parentNode.querySelector('button:enabled') : focused;
      target.focus({ preventScroll: true });
    }
  }

  function drawTicks() {
    const { major, minor } = ticks(view.start - 100 / scale(), view.start + view.span, scale());
    const line = (pos, className) => {
      const node = div(className);
      node.style.left = `${toX(pos)}px`;
      return node;
    };
    grid.replaceChildren(
      ...minor.map((pos) => line(pos, 'line minor')),
      ...major.map(({ pos }) => line(pos, 'line')),
    );
    ticksEl.replaceChildren(...major.map(({ pos, label }) => {
      const node = line(pos, 'tick');
      if (toX(pos) > -6) node.textContent = label; // no half-cut labels
      return node;
    }));
  }

  function drawItems() {
    const selected = items.find((item) => item.id === selectedId);
    const selectedRange = preview ?? (selected && itemRange(selected));

    for (const item of items) {
      const { node, bar, label } = nodes.get(item.id);
      const box = layout.boxes.get(item.id);
      const left = toX(box.range[0]);
      const right = toX(box.range[1]);
      const isSpan = !isPoint(item);
      const visible = left < width + 10 && right + (box.inside ? 0 : box.label + 20) > -10;
      node.hidden = !visible;
      if (!visible) continue;

      // Clamp to just outside the view: at high zoom a bar can be millions of
      // pixels wide, which browsers do not position reliably.
      const x0 = Math.max(left, -40);
      const x1 = Math.min(Math.max(right, left + (isSpan ? 3 : 0)), width + 40);
      node.style.transform = `translateX(${x0}px)`;
      node.style.top = `${box.top}px`;
      node.style.height = `${TYPES[item.type].rowHeight - 4}px`;
      bar.style.width = `${Math.max(x1 - x0, 0)}px`;

      // Keep an inside label in view while its bar is partly scrolled off.
      let labelX;
      if (box.inside) {
        const lead = isSpan ? 10 : 24;
        labelX = Math.min(Math.max(left, 0) + lead, right - box.label - 10);
      } else {
        labelX = isSpan ? x1 + 6 : Math.max(x1, (left + right) / 2 + 5) + 5;
      }
      label.style.left = `${labelX - x0}px`;
      label.style.width = `${box.label}px`;
      node.style.width = `${Math.max(x1, labelX + box.label) - x0}px`;

      node.classList.toggle('inside', box.inside);
      node.classList.toggle('ranged', !isSpan && right - left > 12);
      node.classList.toggle('selected', item.id === selectedId);
      node.classList.toggle('dimmed', !!selectedRange && !overlaps(selectedRange, box.range));
      node.setAttribute('aria-pressed', item.id === selectedId);
      if (!isSpan) {
        const dot = box.inside ? Math.max(left, 0) + 12 : (left + right) / 2;
        node.style.setProperty('--dot', `${dot - x0}px`);
      }
    }
  }

  /** Project the hovered or selected item's dates through every lane. */
  function drawBand() {
    const item = items.find((i) => i.id === hoverId) ?? (preview ? null : items.find((i) => i.id === selectedId));
    const range = item ? itemRange(item) : preview;
    band.hidden = !range;
    band.classList.toggle('preview', !item && !!preview);
    if (!range) return;
    const [from, to] = range;
    const x0 = Math.max(toX(from), -10);
    const x1 = Math.min(toX(to), width + 10);
    band.hidden = x1 < -5 || x0 > width + 5;
    band.style.left = `${x0}px`;
    band.style.width = `${Math.max(x1 - x0, 1)}px`;
  }

  function drawCursor() {
    const show = pointerX !== null;
    cursor.hidden = cursorLabel.hidden = !show;
    if (!show) return;
    const date = dateAt(toPos(pointerX));
    // Only as precise as a pixel is.
    if (scale() < 365) date.day = null;
    if (scale() < 24) date.month = null;
    cursor.style.left = `${pointerX}px`;
    cursorLabel.textContent = formatDate(date);
    const half = cursorLabel.offsetWidth / 2;
    cursorLabel.style.left = `${Math.min(Math.max(pointerX, half), width - half)}px`;
  }

  // --- Moving around ---------------------------------------------------

  function setView(start, span) {
    const clampedSpan = Math.min(Math.max(span, MIN_SPAN), MAX_SPAN);
    view = {
      start: Math.min(Math.max(start, LIMITS[0] - clampedSpan / 2), LIMITS[1] - clampedSpan / 2),
      span: clampedSpan,
    };
    invalidate();
  }

  const stop = () => { cancelAnimationFrame(animation); animation = 0; };

  function animateTo(start, span) {
    stop();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setView(start, span);
    const from = { ...view };
    const began = performance.now();
    const step = (now) => {
      const t = Math.min(Math.max((now - began) / 350, 0), 1);
      const k = 1 - (1 - t) ** 3;
      const s = from.span * (span / from.span) ** k;
      // Move the edges in step with the zoom so the motion stays steady.
      const p = Math.abs(span - from.span) < 1e-9 ? k : (s - from.span) / (span - from.span);
      setView(from.start + (start - from.start) * p, s);
      animation = t < 1 ? requestAnimationFrame(step) : 0;
    };
    animation = requestAnimationFrame(step);
  }

  function pan(px) { stop(); setView(view.start + px / scale(), view.span); }

  function zoomAt(x, factor) {
    stop();
    const span = Math.min(Math.max(view.span * factor, MIN_SPAN), MAX_SPAN);
    setView(toPos(x) - (x / width) * span, span);
  }

  function zoomBy(factor) {
    const span = Math.min(Math.max(view.span * factor, MIN_SPAN), MAX_SPAN);
    animateTo(view.start + (view.span - span) / 2, span);
  }

  function showRange(from, to) {
    const span = Math.max((to - from) / 0.84, MIN_SPAN);
    animateTo(from - span * 0.04, span); // more room on the right, for labels
  }

  function fit() {
    if (!items.length) return;
    // Choose the largest scale at which every entry and its label fits.
    const from = Math.min(...items.map((item) => itemRange(item)[0]));
    const margin = width * 0.04;
    const fitted = Math.min(...items.map((item) => {
      const room = Math.max(width - margin * 2 - labelWidth(item) - 16, width * 0.3);
      return room / (itemRange(item)[1] - from);
    }));
    const span = Math.min(Math.max(width / fitted, MIN_SPAN), MAX_SPAN);
    animateTo(from - span * 0.04, span);
  }

  /** Bring an item into view, keeping the current zoom if it fits. */
  function reveal(id) {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    revealRange(...itemRange(item));
    requestAnimationFrame(() => nodes.get(id)?.node.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }

  /** Move the view, as little as possible, to show a stretch of time. */
  function revealRange(from, to) {
    const end = view.start + view.span;
    if (to - from > view.span * 0.9) {
      if (from >= end || to <= view.start) showRange(from, to);
    } else if (from < view.start) {
      animateTo(from - view.span * 0.05, view.span);
    } else if (to > end - view.span * 0.05) {
      // Leave room for a label on the right, unless that hides the start.
      animateTo(Math.min(to - view.span * 0.8, from - view.span * 0.02), view.span);
    }
  }

  // --- Input -----------------------------------------------------------

  const localX = (e) => e.clientX - body.getBoundingClientRect().left;

  root.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = Math.max(-60, Math.min(60, e.deltaY));
      zoomAt(localX(e), Math.exp(delta * 0.01));
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      pan(e.deltaX || e.deltaY);
    }
  }, { passive: false });

  // Safari reports trackpad pinches as gesture events instead of ctrl+wheel.
  let gestureScale = 1;
  root.addEventListener('gesturestart', (e) => { e.preventDefault(); gestureScale = 1; });
  root.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    zoomAt(localX(e), gestureScale / e.scale);
    gestureScale = e.scale;
  });

  let drag = null;
  let suppressClick = false;
  root.addEventListener('pointerdown', (e) => {
    suppressClick = false;
    if (e.button === 0) drag = { x: e.clientX, last: e.clientX, moving: false };
  });
  root.addEventListener('pointermove', (e) => {
    pointerX = localX(e);
    if (drag) {
      if (!drag.moving && Math.abs(e.clientX - drag.x) > DRAG_THRESHOLD) {
        drag.moving = true;
        root.setPointerCapture(e.pointerId);
        root.classList.add('dragging');
      }
      if (drag.moving) {
        pan(drag.last - e.clientX);
        drag.last = e.clientX;
      }
    }
    invalidate();
  });
  const endDrag = () => {
    suppressClick = !!drag?.moving;
    drag = null;
    root.classList.remove('dragging');
  };
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', endDrag);
  root.addEventListener('pointerleave', () => { pointerX = null; if (!drag?.moving) drag = null; invalidate(); });

  root.addEventListener('click', (e) => {
    // detail is 0 for keyboard clicks, which never follow a drag.
    if (suppressClick && e.detail) { suppressClick = false; return; }
    onSelect(e.target.closest('.item')?.dataset.id ?? null);
  });
  root.addEventListener('dblclick', (e) => {
    if (!e.target.closest('.item')) zoomAt(localX(e), 0.5);
  });

  const setHover = (e) => {
    const id = e.target.closest?.('.item')?.dataset.id ?? null;
    if (id !== hoverId) { hoverId = id; invalidate(); }
  };
  itemsEl.addEventListener('pointerover', setHover);
  itemsEl.addEventListener('pointerout', () => { hoverId = null; invalidate(); });

  body.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const actions = {
      ArrowLeft: () => pan(-width * 0.1),
      ArrowRight: () => pan(width * 0.1),
      '+': () => zoomBy(0.6),
      '=': () => zoomBy(0.6),
      '-': () => zoomBy(1 / 0.6),
      0: fit,
    };
    if (!actions[e.key]) return;
    e.preventDefault();
    actions[e.key]();
  });

  new ResizeObserver(() => {
    width = Math.max(body.clientWidth, 1);
    invalidate();
  }).observe(body);

  // --- Data ------------------------------------------------------------

  function createNode(item) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'item';
    node.dataset.id = item.id;
    const bar = document.createElement('span');
    bar.className = 'bar';
    const label = document.createElement('span');
    label.className = 'label';
    node.append(bar, label);
    return { node, bar, label };
  }

  /** Draw these lanes, as returned by groupItems, from top to bottom. */
  function setLanes(next) {
    groups = next;
    items = groups.flatMap((group) => group.items);
    layout = null;
    const keep = new Set(items.map((item) => item.id));
    for (const [id, { node }] of nodes) {
      if (!keep.has(id)) { node.remove(); nodes.delete(id); }
    }
    for (const item of items) {
      if (!nodes.has(item.id)) nodes.set(item.id, createNode(item));
      const { node, label } = nodes.get(item.id);
      node.dataset.type = item.type;
      node.classList.toggle('point', isPoint(item));
      node.classList.toggle('fuzzy-start', item.start.circa);
      node.classList.toggle('fuzzy-end', !!item.end && (item.end.circa || item.end.present));
      node.title = `${item.title}\n${formatItemDates(item)}`;
      node.setAttribute('aria-label', `${item.title}, ${formatItemDates(item)}`);
      label.textContent = item.title;
    }
    // DOM order matches lane order, so Tab follows what is on screen.
    itemsEl.append(...items.map((item) => nodes.get(item.id).node));
    if (hoverId && !keep.has(hoverId)) hoverId = null;
    invalidate();
  }

  return {
    setLanes,
    getView: () => ({ ...view }),
    setView({ start, span }) { stop(); setView(start, span); },
    scrollToTop() { body.scrollTop = 0; },
    /** Scroll just enough to keep a lane's header in view after it has moved. */
    revealLane(key) {
      requestAnimationFrame(() => {
        const lane = layout?.lanes.find((l) => l.key === key);
        if (!lane) return;
        const lowest = lane.top + Math.min(lane.height, body.clientHeight) - body.clientHeight;
        body.scrollTop = Math.min(Math.max(body.scrollTop, lowest), lane.top);
      });
    },
    focus() { body.focus({ preventScroll: true }); },
    setPreview(range) { preview = range; invalidate(); },
    revealRange,
    setSelected(id) { selectedId = id; invalidate(); },
    fit,
    reveal,
    zoomIn: () => zoomBy(0.6),
    zoomOut: () => zoomBy(1 / 0.6),
    flash(id) {
      const node = nodes.get(id)?.node;
      if (!node) return;
      node.classList.add('flash');
      setTimeout(() => node.classList.remove('flash'), 1600);
    },
  };
}

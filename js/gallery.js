import { fromDocument } from './documents.js';
import { isAiDraft } from './ai.js';
import { formatYear } from './dates.js';
import { itemRange } from './items.js';
import { FORM_ORDER, TYPES } from './types.js';

const SVG = 'http://www.w3.org/2000/svg';

const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
};

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const UNITS = [['year', 31536e6], ['month', 2592e6], ['week', 6048e5], ['day', 864e5], ['hour', 36e5], ['minute', 6e4]];

/** "5 minutes ago", "yesterday", "last month" */
export function timeAgo(iso, now = Date.now()) {
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms)) return '';
  for (const [unit, size] of UNITS) {
    if (Math.abs(ms) >= size) return relative.format(Math.round(ms / size), unit);
  }
  return 'just now';
}

const plural = (n, word, words) => `${n} ${n === 1 ? word : words}`;

/** "1 view", "1,234 views", or nothing when there are none. */
export function viewsText(n) {
  return n > 0 ? `${n.toLocaleString('en')} ${n === 1 ? 'view' : 'views'}` : '';
}

/** What a card says about a timeline: counts, the period it covers, a sketch. */
export function summarize(doc) {
  const { entries } = fromDocument(doc);
  const counts = FORM_ORDER
    .map((type) => [type, entries.filter((e) => e.type === type).length])
    .filter(([, n]) => n)
    .map(([type, n]) => plural(n, TYPES[type].label.toLowerCase(), TYPES[type].plural.toLowerCase()));
  const ranges = entries.map((entry) => ({ entry, range: itemRange(entry) }));
  const from = Math.min(...ranges.map((r) => r.range[0]));
  const to = Math.max(...ranges.map((r) => r.range[1]));
  return {
    counts: counts.join(' · ') || 'Empty',
    period: entries.length ? `${formatYear(Math.floor(from))} – ${formatYear(Math.ceil(to) - 1)}` : '',
    ranges, from, to,
  };
}

/** A small picture of the timeline: one band per type, as on the timeline itself. */
function sketch({ ranges, from, to }) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 300 64');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('sketch');
  const order = Object.keys(TYPES);
  const band = 64 / order.length;
  const span = Math.max(to - from, 1e-6);
  for (const { entry, range } of ranges) {
    const rect = document.createElementNS(SVG, 'rect');
    const x = ((range[0] - from) / span) * 292 + 4;
    const width = Math.max(((range[1] - range[0]) / span) * 292, 2.5);
    const row = order.indexOf(entry.type);
    rect.setAttribute('x', x.toFixed(1));
    rect.setAttribute('width', width.toFixed(1));
    rect.setAttribute('y', (row * band + band * 0.25).toFixed(1));
    rect.setAttribute('height', (band * 0.5).toFixed(1));
    rect.dataset.type = entry.type;
    svg.append(rect);
  }
  return svg;
}

/**
 * The page listing every saved timeline, as cards or as a list.
 *
 *   store                         where timelines are kept
 *   legacy                        { list(), forget(key) } for timelines saved only in this browser
 *   onOpen(doc)  onNew()  onDelete(doc)  onDownload(doc)  onImport(file)
 *   currentId()                   the timeline open now, to mark it
 */
export function createGallery(root, { store, legacy, onOpen, onNew, onDelete, onDownload, onImport, currentId }) {
  const listEl = root.querySelector('.gallery-items');
  const status = root.querySelector('.gallery-status');
  const layoutToggle = root.querySelector('.gallery-layout');
  let layout = localStorage.getItem('history:gallery-layout') ?? 'grid';

  function setLayout(next) {
    layout = next;
    localStorage.setItem('history:gallery-layout', next);
    listEl.dataset.layout = next;
    for (const input of layoutToggle.querySelectorAll('input')) input.checked = input.value === next;
  }
  layoutToggle.addEventListener('change', (e) => setLayout(e.target.value));
  setLayout(layout);

  root.querySelector('.gallery-new').addEventListener('click', onNew);
  const fileInput = root.querySelector('.gallery-import input');
  fileInput.addEventListener('change', () => {
    const [file] = fileInput.files;
    fileInput.value = '';
    if (file) onImport(file);
  });

  function card(doc, views) {
    let summary;
    try {
      summary = summarize(doc);
    } catch {
      return null; // not a timeline we can read
    }
    const open = h('button', { type: 'button', className: 'card-open', onclick: () => onOpen(doc) },
      summary.ranges.length ? sketch(summary) : h('div', { className: 'sketch empty' }),
      h('span', { className: 'card-title', textContent: doc.title || 'Untitled timeline' }));
    const current = doc.id === currentId();
    return h('li', { className: `card${current ? ' current' : ''}` },
      open,
      doc.description ? h('p', { className: 'card-description', textContent: doc.description }) : null,
      h('p', { className: 'card-meta' },
        [summary.counts, summary.period].filter(Boolean).join(' · '),
        viewsText(views) ? h('span', { className: 'card-views', textContent: viewsText(views),
          title: 'Times opened, counting each browser once a day and not the creator' }) : null),
      h('p', { className: 'card-byline', textContent: [
        doc.creator && `By ${doc.creator}`,
        doc.updatedAt && `updated ${timeAgo(doc.updatedAt)}`,
        Array.isArray(doc.entries) && doc.entries.some(isAiDraft) && 'drafted with AI',
      ].filter(Boolean).join(', ').replace(/^[ud]/, (c) => c.toUpperCase()) }),
      current ? h('p', { className: 'card-current', textContent: 'Open now' }) : null,
      h('div', { className: 'card-actions' },
        h('button', { type: 'button', textContent: 'Download', title: 'Download as a file', onclick: () => onDownload(doc) }),
        doc.editable ? h('button', { type: 'button', textContent: 'Delete', onclick: () => onDelete(doc) }) : null));
  }

  async function render() {
    status.textContent = 'Loading…';
    let docs, views;
    try {
      [docs, views] = await Promise.all([store.list(), store.viewCounts?.() ?? new Map()]);
    } catch (error) {
      status.textContent = `Couldn’t load the saved timelines. ${error.message}`;
      listEl.replaceChildren();
      return;
    }
    docs.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const cards = docs.map((doc) => card(doc, views.get(doc.id))).filter(Boolean);
    status.textContent = cards.length
      ? `${plural(cards.length, 'timeline', 'timelines')}, saved ${store.where}. Anyone with a link can see them.`
      : 'No saved timelines yet. Build one, then press Save.';
    listEl.replaceChildren(...cards);
    renderLegacy();
  }

  // Timelines from before saving went online, still only in this browser.
  const legacyBar = root.querySelector('.gallery-legacy');
  function renderLegacy() {
    const found = legacy.list();
    legacyBar.hidden = !found.length;
    if (!found.length) return;
    const upload = h('button', { type: 'button', textContent: 'Upload them', className: 'primary' });
    upload.addEventListener('click', async () => {
      upload.disabled = true;
      upload.textContent = 'Uploading…';
      let failed = 0;
      for (const { key, doc } of found) {
        try {
          fromDocument(doc); // only upload what can be read back
          await store.save({ ...doc, id: legacy.newId() });
          legacy.forget(key);
        } catch {
          failed++;
        }
      }
      if (failed) legacyBar.dataset.failed = failed;
      render();
    });
    const failed = +legacyBar.dataset.failed || 0;
    legacyBar.replaceChildren(
      h('p', { textContent: failed
        ? `${plural(failed, 'timeline', 'timelines')} couldn’t be uploaded. Try again, or download them first.`
        : `${plural(found.length, 'timeline is', 'timelines are')} saved only in this browser, from before saving went online.` }),
      upload);
  }

  return { render };
}

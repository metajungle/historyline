import { formatItemDates, isPoint } from './items.js';
import { findRelated } from './related.js';

const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** Its dates by year only, as there is little room. */
function years({ start, end }) {
  const year = (date) => date && { ...date, month: null, day: null };
  const oneYear = end && !end.present && end.year === start.year;
  return formatItemDates({ start: year(start), end: oneYear ? null : year(end) });
}

/**
 * The folded "Related" list of an entry. It looks for suggestions when first
 * opened, and keeps them for as long as the list itself is kept.
 *
 *   articleOf()          resolves to the title of the entry's article, or null
 *   isAdded(candidate)   whether it is on the timeline
 *   onAdd(candidate)  onShow(candidate)  onRead(title)
 *   onPreview(candidate) show where it would go; null to stop
 *   onHelp()             explain how the list is made
 *
 * Returns { node, refresh }. Call refresh() when the timeline has changed.
 */
export function createRelatedList(entry, { articleOf, isAdded, onAdd, onShow, onRead, onPreview, onHelp }) {
  const list = make('ul');
  const status = make('p', { className: 'muted' });
  status.setAttribute('role', 'status');
  const more = make('button', { type: 'button', className: 'link', textContent: 'Show more', hidden: true, onclick: load });
  const help = make('button', { type: 'button', className: 'fold-help', textContent: '?', onclick: onHelp });
  help.setAttribute('aria-label', 'How Related works');
  const node = make('details', { className: 'fold related' }, make('summary', { textContent: 'Related' }), help, list, status, more);
  const rows = [];
  let next = null;
  let busy = false;

  function addRow({ candidate, title, reason }) {
    const add = make('button', { type: 'button' });
    const read = make('button', { type: 'button', textContent: 'Read', onclick: () => onRead(title) });
    read.setAttribute('aria-label', `Read about ${candidate.title}`);
    const row = make('li', { className: `related-row swatch${isPoint(candidate) ? ' point' : ''}` },
      make('span', { className: 'relation-title', textContent: candidate.title }),
      make('span', { className: 'relation-text', textContent: `${years(candidate)} · ${reason}` }),
      make('span', { className: 'related-actions' }, add, read));
    row.dataset.type = candidate.type;
    row.title = [formatItemDates(candidate), candidate.description].filter(Boolean).join('\n');
    add.addEventListener('click', () => {
      onPreview(null);
      if (isAdded(candidate)) onShow(candidate);
      else onAdd(candidate);
    });
    const show = () => onPreview(isAdded(candidate) ? null : candidate);
    const hide = () => onPreview(null);
    row.addEventListener('pointerenter', show);
    row.addEventListener('pointerleave', hide);
    row.addEventListener('focusin', show);
    row.addEventListener('focusout', hide);
    rows.push({
      refresh() {
        const added = isAdded(candidate);
        add.textContent = added ? 'Show' : 'Add';
        add.setAttribute('aria-label', `${added ? 'Show' : 'Add'} ${candidate.title}`);
        row.classList.toggle('added', added);
      },
    });
    rows.at(-1).refresh();
    list.append(row);
  }

  async function load() {
    if (busy) return;
    busy = true;
    more.hidden = true;
    status.textContent = 'Looking for connections…';
    try {
      if (!next) {
        const title = await articleOf();
        if (!title) {
          status.textContent = 'This needs a Wikipedia article. Choose one above.';
          return;
        }
        next = await findRelated(entry, title, isAdded);
      }
      const page = await next();
      page.forEach(addRow);
      status.textContent = page.length ? '' : rows.length ? 'That’s all.' : 'Nothing with dates was found.';
      more.textContent = 'Show more';
      more.hidden = !page.length;
    } catch (error) {
      status.textContent = error.message;
      more.textContent = 'Try again';
      more.hidden = false;
    } finally {
      busy = false;
    }
  }

  node.addEventListener('toggle', () => { if (node.open && !rows.length) load(); });
  return { node, refresh: () => rows.forEach((row) => row.refresh()) };
}

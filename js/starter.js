import { formatItemDates, isPoint, itemRange } from './items.js';
import { FORM_ORDER, TYPES } from './types.js';

const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
};

/**
 * A button that opens a ready-made list of entries, grouped by type, to add
 * to the timeline with a click.
 *
 *   entries                    candidates, each with a unique source.id
 *   onPreview(entry | null, { pan })
 *   onAdd(entries)             add one or more entries
 *   onShow(entry)              an entry that is already on the timeline
 *   isAdded(entry)
 */
export function createStarter(root, { entries, onPreview, onAdd, onShow, isAdded }) {
  const toggle = root.querySelector('button');
  const popup = root.querySelector('.starter-popup');
  const body = popup.querySelector('.starter-groups');

  const open = (show) => {
    popup.hidden = !show;
    toggle.setAttribute('aria-expanded', show);
    if (show) render();
    else onPreview(null, {});
  };

  function render() {
    // Keep focus on the same row across re-renders.
    const focusedKey = document.activeElement?.dataset?.key;
    body.replaceChildren(...FORM_ORDER.map((type) => {
      const group = entries
        .filter((entry) => entry.type === type)
        .sort((a, b) => itemRange(a)[0] - itemRange(b)[0]);
      if (!group.length) return null;
      const remaining = group.filter((entry) => !isAdded(entry));
      const addAll = h('button', {
        type: 'button',
        className: 'starter-add-all',
        textContent: remaining.length ? `Add all ${remaining.length}` : 'All added',
        disabled: !remaining.length,
        onclick: () => { onAdd(remaining); render(); },
      });
      addAll.dataset.key = `all:${type}`;
      addAll.setAttribute('aria-label', `Add all ${remaining.length} ${TYPES[type].plural.toLowerCase()}`);
      const headingId = `starter-${type}`;
      return h('section', {},
        h('div', { className: 'starter-heading' },
          h('h2', { id: headingId, textContent: TYPES[type].plural }),
          addAll),
        h('ul', {}, ...group.map((entry) => h('li', {}, row(entry)))));
    }).filter(Boolean));
    body.querySelector(`[data-key="${CSS.escape(focusedKey ?? '')}"]`)?.focus();
  }

  function row(entry) {
    const added = isAdded(entry);
    const button = h('button', { type: 'button', className: 'starter-row swatch' },
      h('span', { className: 'result-title', textContent: entry.title }),
      h('span', { className: 'result-meta', textContent: [formatItemDates(entry), entry.region].filter(Boolean).join(' · ') }),
      added ? h('span', { className: 'result-note', textContent: 'On the timeline' }) : null);
    button.dataset.type = entry.type;
    button.dataset.key = entry.source.id;
    button.classList.toggle('point', isPoint(entry));
    button.classList.toggle('added', added);
    button.setAttribute('aria-label', `${entry.title}, ${formatItemDates(entry)}${added ? ', on the timeline' : ''}`);
    button.addEventListener('click', () => {
      if (isAdded(entry)) onShow(entry);
      else { onAdd([entry]); render(); }
    });
    button.addEventListener('pointerenter', () => onPreview(entry, { pan: false }));
    button.addEventListener('pointerleave', () => onPreview(null, {}));
    button.addEventListener('focus', () => onPreview(entry, { pan: true }));
    return button;
  }

  toggle.addEventListener('click', () => open(popup.hidden));
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget) && e.relatedTarget) open(false);
  });
  // Clicking elsewhere closes it, even where nothing takes focus.
  document.addEventListener('pointerdown', (e) => {
    if (!popup.hidden && !root.contains(e.target)) open(false);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !popup.hidden) {
      e.stopPropagation(); // don't also clear the selection on the timeline
      open(false);
      toggle.focus();
    }
    // Up and down move between rows, as in the search results.
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && !popup.hidden) {
      const buttons = [...popup.querySelectorAll('button:enabled')];
      const next = buttons[buttons.indexOf(document.activeElement) + step];
      if (next) { e.preventDefault(); next.focus(); }
    }
  });

  return { refresh() { if (!popup.hidden) render(); } };
}

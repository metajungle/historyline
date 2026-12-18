import { formatDate } from './dates.js';
import { formatItemDates, isPoint } from './items.js';
import { find } from './sources/wikidata.js';
import { TYPES } from './types.js';

const DELAY = 250;

const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
};

/** What a candidate's dates look like, even when one is missing. */
function describeDates(candidate) {
  if (!candidate.missing) return formatItemDates(candidate);
  if (!candidate.type) return '';
  const [first, second] = TYPES[candidate.type].fields;
  if (candidate.start) return `${first} ${formatDate(candidate.start)}`;
  if (candidate.end) return `${second} ${formatDate(candidate.end)}`;
  return '';
}

/**
 * A search box with a list of results under it. Moving through the results
 * previews each one on the timeline; choosing one adds it.
 *
 *   onPreview(candidate | null, { pan })  show where a result falls in time
 *   onAdd(candidate)                      add a complete result
 *   onEdit(candidate)                     open a result in the form first
 *   onShow(candidate)                     a result that is already added
 *   isAdded(candidate)
 */
export function createSearch(root, { onPreview, onAdd, onEdit, onShow, isAdded }) {
  const input = root.querySelector('input');
  const popup = root.querySelector('.search-popup');
  const status = root.querySelector('.search-status');
  const list = root.querySelector('[role="listbox"]');

  let results = [];
  let active = -1;
  let timer = 0;
  let controller = null;
  let lastQuery = '';

  const open = (show) => {
    popup.hidden = !show;
    input.setAttribute('aria-expanded', show);
    if (!show) setActive(-1);
  };

  function setActive(index, { pan = false } = {}) {
    active = index;
    for (const [i, row] of [...list.children].entries()) row.setAttribute('aria-selected', i === index);
    const row = list.children[index];
    if (row) {
      input.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
    const candidate = results[index];
    onPreview(candidate?.start ? candidate : null, { pan });
  }

  function render() {
    list.replaceChildren(...results.map((candidate, i) => {
      const added = isAdded(candidate);
      const meta = [
        describeDates(candidate),
        TYPES[candidate.type]?.label,
        candidate.region,
      ].filter(Boolean).join(' · ');
      const note = added ? 'On the timeline'
        : !candidate.type ? 'No dates on Wikidata. Choose to add them yourself.'
          : candidate.missing === 'an end date' ? 'Wikidata has no end date. Choose to add one, or leave it empty for a single date.'
            : candidate.missing ? `Wikidata has no ${candidate.missing.replace(/^an? /, '')}. Choose to add it yourself.`
          : '';
      const edit = h('button', {
        type: 'button', className: 'result-edit', textContent: 'Edit', tabIndex: -1,
        title: 'Edit before adding (Shift+Enter)',
      });
      edit.setAttribute('aria-hidden', 'true');
      const row = h('li', { id: `result-${i}`, className: 'result swatch' },
        h('span', { className: 'result-title', textContent: candidate.title }),
        candidate.description ? h('span', { className: 'result-description', textContent: candidate.description }) : null,
        h('span', { className: 'result-meta', textContent: meta }),
        note ? h('span', { className: 'result-note', textContent: note }) : null,
        added ? null : edit);
      row.setAttribute('role', 'option');
      if (candidate.type) row.dataset.type = candidate.type;
      row.classList.toggle('point', !!candidate.type && isPoint(candidate) && !candidate.missing);
      row.classList.toggle('undated', !candidate.type);
      row.classList.toggle('added', added);
      row.classList.toggle('incomplete', !!candidate.missing);
      // Keep focus in the box, so typing can carry on after a click.
      row.addEventListener('pointerdown', (e) => e.preventDefault());
      row.addEventListener('pointerenter', () => { if (active !== i) setActive(i); });
      row.addEventListener('click', (e) => choose(i, e.target === edit));
      return row;
    }));
  }

  function choose(index, edit = false) {
    const candidate = results[index];
    if (!candidate) return;
    if (isAdded(candidate)) onShow(candidate);
    else if (edit || candidate.missing) {
      open(false);
      onEdit(candidate);
    } else {
      onAdd(candidate);
      render();
      setActive(index);
    }
  }

  async function run(text) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    status.textContent = 'Searching Wikidata…';
    try {
      const found = await find(text, signal);
      results = found;
      status.textContent = found.length ? '' : `Nothing on Wikidata matches “${text}”.`;
    } catch (error) {
      if (error.name === 'AbortError') return;
      results = [];
      status.textContent = 'Couldn’t reach Wikidata. Check the connection and try again.';
    }
    render();
    setActive(-1);
  }

  input.addEventListener('input', () => {
    const text = input.value.trim();
    clearTimeout(timer);
    if (text === lastQuery) return;
    lastQuery = text;
    if (!text) {
      controller?.abort();
      results = [];
      render();
      open(false);
      return;
    }
    open(true);
    timer = setTimeout(() => run(text), DELAY);
  });

  input.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && results.length) {
      e.preventDefault();
      if (popup.hidden) open(true);
      setActive(Math.min(Math.max(active + step, 0), results.length - 1), { pan: true });
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      choose(active, e.shiftKey);
    } else if (e.key === 'Escape') {
      e.stopPropagation(); // don't also clear the selection on the timeline
      if (!popup.hidden) open(false);
      else input.blur();
    }
  });

  input.addEventListener('focus', () => { if (input.value.trim()) open(true); });
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget)) open(false);
  });

  return {
    focus() { input.focus(); input.select(); },
    refresh() { if (!popup.hidden) { render(); setActive(active); } },
  };
}

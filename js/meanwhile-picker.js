import { formatYear } from './dates.js';
import { REGIONS, filterMeanwhile, loadMeanwhile } from './meanwhile.js';

const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
};

const years = ({ start, end }) => (start === end ? `${start}` : `${start}–${end}`);
const PERIODS = [['screen', 'On screen'], ['timeline', 'Whole timeline'], ['selected', 'Selected entry']];

/**
 * The Meanwhile button and its panel: rulers of major realms and major wars,
 * for the period on screen, of the whole timeline or of the selected entry,
 * or found by searching. It opens on the whole timeline, unless another period
 * was picked; with an empty timeline, it can only be searched.
 *
 *   periods            { screen, timeline, selected }: functions giving [from, to), or null if there is none
 *   isAdded(record)
 *   onAdd(records)     resolves once they are added
 *   onShow(record)     one that is already on the timeline
 *   onPreview(record | null, { pan })
 *   onHelp()
 *
 * Returns { open(period), close(), refresh() }.
 */
export function createMeanwhile(root, { periods, isAdded, onAdd, onShow, onPreview, onHelp }) {
  const toggle = root.querySelector(':scope > button');
  const popup = root.querySelector('.starter-popup');
  const search = popup.querySelector('input[type="search"]');
  const summary = popup.querySelector('.meanwhile-summary');
  const results = popup.querySelector('.meanwhile-results');
  const periodBox = popup.querySelector('.meanwhile-period');
  const filterBox = popup.querySelector('.meanwhile-filters');
  let data = null;
  let period = 'timeline';
  let picked = null; // the period last picked by hand
  const shown = { regions: new Set(REGIONS), rulers: true, wars: true };

  // The period and filter controls.
  periodBox.append(...PERIODS.map(([value, label]) => h('label', {},
    h('input', { type: 'radio', name: 'meanwhile-period', value }), h('span', { textContent: label }))));
  periodBox.addEventListener('change', (e) => { period = picked = e.target.value; render(); });
  const checkbox = (label, checked, onchange) => h('label', { className: 'toggle-chip' },
    h('input', { type: 'checkbox', checked, onchange }), h('span', { textContent: label }));
  filterBox.append(
    checkbox('Rulers', true, (e) => { shown.rulers = e.target.checked; render(); }),
    checkbox('Wars', true, (e) => { shown.wars = e.target.checked; render(); }),
    h('span', { className: 'filter-gap' }),
    ...REGIONS.filter((region) => region !== 'Oceania').map((region) => checkbox(region, true, (e) => {
      shown.regions[e.target.checked ? 'add' : 'delete'](region);
      render();
    })));
  search.addEventListener('input', render);
  popup.querySelector('.fold-help').addEventListener('click', onHelp);

  const label = ([from, to]) => {
    const first = Math.floor(from);
    const last = Math.max(first, Math.ceil(to) - 1);
    return first === last ? formatYear(first) : `${formatYear(first)}–${formatYear(last)}`;
  };

  function chip(record) {
    const added = isAdded(record);
    const button = h('button', { type: 'button', className: `chip${added ? ' added' : ''}` },
      h('span', { textContent: record.title }), h('small', { textContent: ` ${years(record)}` }));
    button.dataset.key = record.id;
    button.title = [record.realm ?? record.regions?.join(', '), years(record)].filter(Boolean).join(', ');
    button.setAttribute('aria-label', `${added ? 'Show' : 'Add'} ${record.title}, ${years(record)}`);
    button.addEventListener('click', () => {
      onPreview(null, {});
      if (isAdded(record)) onShow(record);
      else add([record], button);
    });
    button.addEventListener('pointerenter', () => onPreview(record, { pan: false }));
    button.addEventListener('pointerleave', () => onPreview(null, {}));
    button.addEventListener('focus', () => onPreview(record, { pan: false }));
    return button;
  }

  async function add(records, button) {
    button.disabled = true;
    try {
      await onAdd(records);
    } finally {
      button.disabled = false;
      render();
    }
  }

  function group(name, records, kind) {
    const remaining = records.filter((record) => !isAdded(record));
    const addAll = h('button', {
      type: 'button', className: 'starter-add-all',
      textContent: remaining.length ? `Add all ${remaining.length}` : 'All added',
      disabled: !remaining.length,
    });
    addAll.addEventListener('click', () => add(remaining, addAll));
    addAll.dataset.key = `all:${name}`;
    addAll.setAttribute('aria-label', `Add all ${remaining.length} ${kind} of ${name}`);
    return h('section', { className: 'meanwhile-group' },
      h('div', { className: 'meanwhile-group-heading' }, h('h3', { textContent: name }), addAll),
      h('div', { className: 'chips' }, ...records.map(chip)));
  }

  function render() {
    if (!data) return;
    const focusedKey = document.activeElement?.dataset?.key;
    const text = search.value.trim();
    const empty = !periods.timeline();
    periodBox.hidden = empty;
    popup.querySelector('.meanwhile-ai').hidden = empty;
    results.hidden = empty && !text;
    if (empty && !text) {
      summary.textContent = 'Add an entry first, and this shows what else was going on at that time. Or search for any ruler, realm or war.';
      results.replaceChildren();
      return;
    }
    for (const input of periodBox.querySelectorAll('input')) {
      input.checked = input.value === period;
      input.disabled = !periods[input.value]();
    }
    if (!periods[period]()) period = periods.timeline() ? 'timeline' : 'screen';
    periodBox.querySelector(`input[value="${period}"]`).checked = true;
    periodBox.classList.toggle('searching', !!text); // a search looks through all times
    const range = text ? null : periods[period]();
    const found = filterMeanwhile(data, { range, text, ...shown, regions: [...shown.regions] });
    const count = found.realms.reduce((sum, realm) => sum + realm.rulers.length, 0);
    const what = [count && `${count} ${count === 1 ? 'ruler' : 'rulers'}`,
      found.wars.length && `${found.wars.length} ${found.wars.length === 1 ? 'war' : 'wars'}`].filter(Boolean).join(' and ');
    const covered = !range || (range[0] < data.to + 1 && range[1] > data.from);
    summary.textContent = !covered ? `Nothing for ${label(range)}: this covers ${data.from} to ${data.to}.`
      : !what ? 'Nothing found.'
      : text ? `${what} matching “${text}”, at any time.` : `${what} in ${label(range)}.`;
    // Each region's rulers, then its wars; a war fought in several regions is under each.
    const unplaced = found.wars.filter((war) => !war.regions.length);
    results.replaceChildren(...[...REGIONS.filter((region) => shown.regions.has(region)).map((region) => {
      const realms = found.realms.filter((realm) => realm.region === region);
      const wars = found.wars.filter((war) => war.regions.includes(region));
      return realms.length || wars.length ? h('div', {}, h('h2', { textContent: region }),
        ...realms.map((realm) => group(realm.name, realm.rulers, 'rulers')),
        wars.length ? group(`Wars in ${region}`, wars, 'wars') : null) : null;
    }), unplaced.length ? h('div', {}, h('h2', { textContent: 'Elsewhere' }), group('Wars', unplaced, 'wars')) : null]
      .filter(Boolean));
    results.querySelector(`[data-key="${CSS.escape(focusedKey ?? '')}"]`)?.focus();
  }

  async function show(next) {
    period = next ?? picked ?? 'timeline';
    popup.hidden = false;
    toggle.setAttribute('aria-expanded', true);
    if (!data) {
      summary.textContent = 'Loading…';
      try {
        data = await loadMeanwhile();
      } catch (error) {
        summary.textContent = error.message;
        return;
      }
    }
    render();
  }

  function hide() {
    popup.hidden = true;
    toggle.setAttribute('aria-expanded', false);
    onPreview(null, {});
  }

  toggle.addEventListener('click', () => (popup.hidden ? show() : hide()));
  // Clicking elsewhere closes it, even where nothing takes focus.
  document.addEventListener('pointerdown', (e) => {
    if (!popup.hidden && !root.contains(e.target) && !e.target.closest?.('dialog')) hide();
  });
  root.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !root.contains(e.relatedTarget) && !e.relatedTarget.closest('dialog')) hide();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || popup.hidden) return;
    e.stopPropagation(); // don't also clear the selection on the timeline
    hide();
    toggle.focus();
  });

  return {
    open(next) { show(next); search.focus(); },
    close: hide,
    refresh() { if (!popup.hidden) render(); },
  };
}

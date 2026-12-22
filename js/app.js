import { formatDate, parseDate } from './dates.js';
import { formatItemDates, groupItems, isPoint, itemRange, moveLane, relate } from './items.js';
import { SAMPLE } from './sample.js';
import { fromDocument, newId, toDocument } from './documents.js';
import { createAbout } from './about.js';
import { PERSPECTIVE_THEME, isAiDraft } from './ai.js';
import { createAiDialog } from './ai-dialog.js';
import { createGallery } from './gallery.js';
import { createArticlePicker } from './article-picker.js';
import { createReader } from './reader.js';
import { loadMeanwhile } from './meanwhile.js';
import { createRelatedList } from './related-list.js';
import { createMeanwhile } from './meanwhile-picker.js';
import { createSearch } from './search.js';
import { articleFor, knownArticle, titleFromUrl } from './sources/wikipedia.js';
import { fetchCandidates, placeCandidates } from './sources/wikidata.js';
import { store } from './store/index.js';
import { forgetLegacy, legacyTimelines } from './store/legacy.js';
import { createStarter } from './starter.js';
import { linkHash, parseLink } from './permalink.js';
import { createTimeline } from './timeline.js';
import { recordView } from './views.js';
import { FORM_ORDER, GROUPINGS, TYPES } from './types.js';

const $ = (selector) => document.querySelector(selector);

function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// --- State ---------------------------------------------------------------

let nextId = 1;
// The starter set, ready to add. The source id lets the app tell which are
// already on the timeline.
const STARTER = SAMPLE.map(([type, title, start, end, region, theme, description]) => ({
  type,
  title,
  start: parseDate(start).date,
  end: end ? parseDate(end).date : null,
  region,
  theme,
  description,
  source: { name: 'Starter set', id: `starter:${title}` },
}));
let items = [];
let groupBy = 'type';
// How the lanes are arranged, remembered separately for each grouping.
const freshArrangements = () => Object.fromEntries(
  Object.keys(GROUPINGS).map((key) => [key, { order: [], hidden: new Set() }]));
const arrangements = freshArrangements();
let selectedId = null;
let editingId = null;

// The timeline being worked on, as saved. `dirty` means its content has changed
// since. How it is shown (lanes, hidden lanes, lane order) isn't content: changing
// it needs no saving, though saving keeps it as the timeline's starting view.
const CREATOR_KEY = 'history:creator';
const blankMeta = () => ({
  id: null, title: '', description: '', creator: localStorage.getItem(CREATOR_KEY) ?? '',
  createdAt: null, updatedAt: null,
  editable: true, // false for timelines created in another browser
});
let meta = blankMeta();
let dirty = false;
let savedView = ''; // the starting view, as viewKey() gives it

/** How the timeline is shown, apart from the years, to compare with the saved one. */
const viewKey = () => JSON.stringify([groupBy, Object.entries(arrangements)
  .map(([key, { order, hidden }]) => [key, order, [...hidden].sort()])]);

function markDirty() {
  dirty = true;
  renderDocStatus();
}

const timeline = createTimeline($('#timeline'), {
  onSelect: select,
  onMoveLane(key, step) {
    const arrangement = arrangements[groupBy];
    arrangement.order = moveLane(allLanes().map((lane) => lane.key), arrangement.hidden, key, step);
    refresh();
    timeline.revealLane(key);
  },
  onHideLane(key) {
    arrangements[groupBy].hidden.add(key);
    refresh();
    $('#hidden-lanes button')?.focus();
  },
});

const allLanes = () => groupItems(items, groupBy, arrangements[groupBy].order);
const isVisible = (item) => !arrangements[groupBy].hidden.has(item[groupBy]);

/** Bring everything on screen in line with the items and lane arrangement. */
function refresh() {
  const { hidden } = arrangements[groupBy];
  const lanes = allLanes();
  // Keep an entry that is being edited, so hiding its lane doesn't lose the edit.
  if (!editingId && !items.some((item) => item.id === selectedId && isVisible(item))) selectedId = null;
  timeline.setLanes(lanes.filter((lane) => !hidden.has(lane.key)));
  timeline.setSelected(selectedId);
  search.refresh();
  starter.refresh();
  // The starter set is for getting started: once there are entries, it steps back.
  $('#starter').classList.toggle('compact', items.length > 0);
  meanwhile.refresh();
  reader.refresh();
  renderDocStatus();
  renderHiddenLanes(lanes.filter((lane) => hidden.has(lane.key)));
  renderPanel();
}

function renderHiddenLanes(lanes) {
  const show = (keys) => {
    for (const key of keys) arrangements[groupBy].hidden.delete(key);
    refresh();
    if (keys.length === 1) timeline.revealLane(keys[0]);
    ($('#hidden-lanes button') ?? timeline).focus();
  };
  const button = (textContent, keys, label) => {
    const node = h('button', { type: 'button', textContent, onclick: () => show(keys) });
    node.setAttribute('aria-label', label);
    return node;
  };
  const bar = $('#hidden-lanes');
  bar.hidden = !lanes.length;
  bar.replaceChildren(
    h('span', { textContent: 'Hidden lanes' }),
    ...lanes.map(({ key, label }) => button(`+ ${label}`, [key], `Show ${label}`)),
    ...(lanes.length > 1 ? [button('Show all', lanes.map((lane) => lane.key), 'Show all lanes')] : []));
}

function setItems(next) {
  items = next;
  markDirty();
  refresh();
}

function select(id) {
  if (id === selectedId && !editingId) return;
  if (editingId) stopEditing();
  selectedId = id;
  timeline.setSelected(id);
  renderPanel();
  if (reader.isOpen()) readAbout(id);
}

// --- Form ----------------------------------------------------------------

const form = $('#entry');
const fields = form.elements;
const touched = new Set();
let submitted = false;
let pendingSource = null; // where a form filled in from search came from

const radios = (name, options) => options.map(([value, { label }], i) =>
  h('label', {},
    h('input', { type: 'radio', name, value, checked: i === 0 }),
    h('span', { textContent: label })));

$('#types').append(...radios('type', FORM_ORDER.map((type) => [type, TYPES[type]])));


function message(name, text, isError) {
  const node = $(`#${name}-message`);
  node.textContent = text;
  node.classList.toggle('error', isError);
  fields[name].setAttribute('aria-invalid', isError);
}

/** Reuse the spelling of an existing region or theme, so "europe" joins "Europe". */
function groupValue(name) {
  const value = fields[name].value.trim().replace(/\s+/g, ' ');
  const known = items.find((item) => item[name].toLowerCase() === value.toLowerCase());
  return known ? known[name] : value;
}

/** Read the form, showing how each date was understood. Null if incomplete. */
function readForm() {
  let ok = true;
  const check = (name, result) => {
    const empty = !fields[name].value.trim();
    const show = submitted || (touched.has(name) && !empty);
    if (result.error) ok = false;
    if (result.error) message(name, show ? result.error : '', show);
    else message(name, result.date ? formatDate(result.date) : '', false);
    return result.date ?? null;
  };

  const title = fields.title.value.trim();
  check('title', title ? {} : { error: 'Give it a title.' });
  const start = check('start', parseDate(fields.start.value));
  let end = null;
  const optional = TYPES[fields.type.value].endOptional;
  if (!(optional && !fields.end.value.trim())) {
    let result = parseDate(fields.end.value, { allowPresent: true });
    if (start && result.date && itemRange({ start, end: result.date })[1] <= itemRange({ start })[0]) {
      result = { error: `This is before the start, ${formatDate(start)}.` };
    }
    end = check('end', result);
  }
  return ok
    ? {
      type: fields.type.value, title, start, end,
      region: groupValue('region'), theme: groupValue('theme'),
      description: fields.description.value.trim(),
    }
    : null;
}

function syncType() {
  const { hint, fields: [startLabel, endLabel] } = TYPES[fields.type.value];
  $('#type-hint').textContent = hint;
  $('#start-label').textContent = startLabel;
  $('#end-label').textContent = endLabel;
  readForm();
}

function resetForm() {
  for (const name of ['title', 'start', 'end', 'region', 'theme', 'description']) fields[name].value = '';
  touched.clear();
  submitted = false;
  pendingSource = null;
  $('#form-source').hidden = true;
  syncType();
}

function startEditing(item) {
  editingId = item.id;
  fields.type.value = item.type;
  fields.title.value = item.title;
  fields.start.value = formatDate(item.start);
  fields.end.value = item.end ? formatDate(item.end) : '';
  fields.region.value = item.region;
  fields.theme.value = item.theme;
  fields.description.value = item.description;
  syncType();
  renderPanel();
  fields.title.focus();
}

function stopEditing() {
  editingId = null;
  resetForm();
}

form.addEventListener('input', (e) => {
  if (e.target.name === 'type') syncType();
  else readForm();
});
// Hold back errors until a field is left, so nobody is corrected mid-word.
form.addEventListener('focusout', (e) => {
  touched.add(e.target.name);
  readForm();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  submitted = true;
  const values = readForm();
  if (!values) {
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }
  if (editingId) {
    const id = editingId;
    arrangements[groupBy].hidden.delete(values[groupBy]); // never save into a hidden lane
    stopEditing();
    setItems(items.map((item) => (item.id === id ? { ...item, ...values } : item)));
    notify(`Saved “${values.title}”.`);
    timeline.reveal(id);
    timeline.flash(id);
  } else {
    addItem({ ...values, source: pendingSource });
    resetForm();
    fields.title.focus();
  }
});

function addItem(values) {
  return addItems([values]);
}

/** Add entries in one step, with one notice that can undo them all. `note` is added to the notice. */
function addItems(list, note = '') {
  const added = list.map((values) => ({ id: String(nextId++), ...values }));
  for (const item of added) arrangements[groupBy].hidden.delete(item[groupBy]); // never add into a hidden lane
  const ids = new Set(added.map((item) => item.id));
  setItems([...items, ...added]);
  notify(
    (added.length === 1 ? `Added “${added[0].title}”.` : `Added ${added.length} entries.`) + note,
    () => setItems(items.filter((item) => !ids.has(item.id))),
  );
  if (added.length === 1) {
    timeline.reveal(added[0].id);
    timeline.flash(added[0].id);
  } else {
    timeline.fit();
  }
  return added[0]?.id;
}

/** Open a search result in the form, to complete or change it before adding. */
function fillForm(candidate) {
  if (editingId) stopEditing();
  selectedId = null;
  timeline.setSelected(null);
  resetForm();
  setPanel(true);
  fields.type.value = candidate.type ?? 'event';
  fields.title.value = candidate.title;
  fields.start.value = candidate.start ? formatDate(candidate.start) : '';
  fields.end.value = candidate.end ? formatDate(candidate.end) : '';
  fields.region.value = candidate.region;
  fields.theme.value = candidate.theme;
  fields.description.value = candidate.description;
  pendingSource = candidate.source;
  $('#form-source').hidden = false;
  $('#form-source').textContent = !candidate.type
    ? 'From Wikidata, which has no dates for this. Choose a type and add them.'
    : candidate.missing
    ? `From Wikidata, which has no ${candidate.missing.replace(/^an? /, '')}. Add one to continue.`
    : 'From Wikidata. Change anything you like, then add it.';
  syncType();
  renderPanel();
  const required = TYPES[fields.type.value].endOptional ? ['title', 'start'] : ['title', 'start', 'end'];
  const empty = required.find((name) => !fields[name].value);
  const focusEnd = !empty && candidate.missing === 'an end date';
  if (empty || focusEnd) fields[empty ?? 'end'].focus();
  else form.querySelector('input[name="type"]:checked').focus();
}

$('#cancel').addEventListener('click', () => { stopEditing(); refresh(); });

// --- Panel ---------------------------------------------------------------

function renderPanel() {
  const item = items.find((i) => i.id === selectedId);
  const showDetails = !!item && !editingId;
  form.hidden = showDetails;
  $('#details').hidden = !showDetails;
  $('#form-title').textContent = editingId ? 'Edit entry' : 'Add to the timeline';
  $('#submit').textContent = editingId ? 'Save changes' : 'Add to timeline';
  $('#cancel').hidden = !editingId;
  const visible = items.filter(isVisible);
  $('#empty').hidden = visible.length > 0;
  $('#empty').textContent = items.length
    ? 'Every lane is hidden. Show one again below.'
    : 'The timeline is empty. Search Wikidata or open the starter set above, or add your own event, person or epoch.';
  $('#fit').disabled = !visible.length;
  for (const name of ['region', 'theme']) {
    const values = [...new Set(items.map((i) => i[name]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    $(`#${name}-options`).replaceChildren(...values.map((value) => h('option', { value })));
  }
  if (showDetails) renderDetails(item);
}

// --- Further reading -----------------------------------------------------

const titleOf = (entry) => knownArticle(entry)?.title ?? (entry.article || entry.title);
const sameTitle = (a, b) => a.replace(/’/g, "'").toLowerCase() === b.replace(/’/g, "'").toLowerCase();
// On small screens the article lies over the timeline and the form.
const uncover = () => { if (matchMedia('(max-width: 1100px)').matches) reader.close(); };

/** The entry an article is about, if it is on the timeline. */
const findItem = ({ title, wikidataId }) => items.find((item) =>
  (wikidataId && item.source?.id === wikidataId) || sameTitle(titleOf(item), title));

function showItem(item) {
  arrangements[groupBy].hidden.delete(item[groupBy]);
  refresh();
  select(item.id);
  timeline.reveal(item.id);
}

const reader = createReader($('#reader'), {
  findItem,
  onAdd: ({ missing: _, ...values }) => addItem(values),
  onEdit(candidate) {
    uncover();
    fillForm(candidate);
  },
  onShow(item) {
    uncover();
    showItem(item);
  },
  onClose: () => ($('#details .read-more') ?? $('#timeline [tabindex="0"]'))?.focus(),
});

/** With an article open, selecting another entry opens the one about that. */
async function readAbout(id) {
  const item = items.find((i) => i.id === id);
  if (!item) return;
  const article = await articleFor(item).catch(() => null);
  if (article && selectedId === id && reader.isOpen()) reader.open(article.title);
}

const articlePicker = createArticlePicker($('#article-dialog'), {
  onPick(entry, article) {
    const setArticle = (value) => setItems(items.map((i) => (i.id === entry.id ? { ...i, article: value } : i)));
    const previous = items.find((i) => i.id === entry.id)?.article ?? null;
    setArticle(article);
    if (article && reader.isOpen()) reader.open(article);
    notify(article ? `“${entry.title}” now links to “${article}”.` : `“${entry.title}” has no article now.`,
      () => setArticle(previous));
  },
});

/** A short introduction to the entry from Wikipedia, filled in once it arrives. */
function articlePreview(item) {
  const section = h('section', { className: 'article-preview' });
  const button = (textContent, className, onclick) => h('button', { type: 'button', textContent, className, onclick });
  const choose = (text) => button(text, 'link', () => articlePicker.show(item));
  const title = () => h('h3', { textContent: 'Wikipedia' });
  const show = (article) => section.replaceChildren(...(article ? [
    title(),
    article.guess || !sameTitle(article.title, item.title)
      ? h('p', { className: 'muted', textContent: `${article.guess ? 'Closest match' : 'Article'}: ${article.title}` }) : null,
    h('div', { className: 'extract' },
      article.image ? h('img', { src: article.image, alt: '' }) : null,
      h('p', { textContent: article.extract || article.description })),
    h('div', { className: 'actions' },
      button('Read more', 'read-more', () => reader.open(article.title, { focus: true })),
      choose('Wrong article?')),
  ] : [
    title(),
    h('p', { className: 'muted', textContent: item.article === '' ? 'No article chosen.' : 'No article found.' }),
    h('p', {}, choose('Choose an article')),
  ]).filter(Boolean));

  const known = knownArticle(item);
  if (known !== undefined) {
    show(known);
    return section;
  }
  section.append(title(), h('p', { className: 'muted', textContent: 'Looking for an article…' }));
  const load = async () => {
    if (!section.isConnected) return; // moved on to another entry already
    try {
      show(await articleFor(item));
    } catch (error) {
      section.replaceChildren(title(), h('p', { className: 'muted', textContent: error.message }), button('Try again', 'link', load));
    }
  };
  setTimeout(load, 250); // clicking through entries quickly shouldn't ask for each one
  return section;
}

// The "Related" lists, kept while a timeline is open so that going back to an
// entry, or adding a suggestion, doesn't lose them.
const relatedLists = new Map();

function relatedList(item) {
  // A different article means different connections.
  const key = JSON.stringify([item.id, item.article ?? null, item.title]);
  if (!relatedLists.has(key)) {
    const find = (candidate) => findItem({
      title: titleFromUrl(candidate.source.wikipedia) ?? candidate.title, wikidataId: candidate.source.id,
    });
    relatedLists.set(key, createRelatedList(item, {
      articleOf: async () => (await articleFor(item))?.title ?? null,
      isAdded: (candidate) => !!find(candidate),
      onAdd: ({ missing: _, ...values }) => addItem(values),
      onShow: (candidate) => showItem(find(candidate)),
      onRead: (title) => reader.open(title, { focus: true }),
      onPreview: (candidate) => preview(candidate, { pan: false }),
      onHelp: () => showHelp('related'),
    }));
  }
  const list = relatedLists.get(key);
  list.refresh();
  return list.node;
}

const byYears = ({ start, end }) => ({
  start: { year: start, month: null, day: null }, end: { year: end, month: 12, day: 31 },
});

/** Add rulers and wars from Meanwhile, with what Wikidata knows about them. */
async function addRecords(records) {
  const found = [];
  try {
    for (let i = 0; i < records.length; i += 50) found.push(...await fetchCandidates(records.slice(i, i + 50).map((r) => r.id)));
    await placeCandidates(found.filter((candidate) => !records.find((r) => r.id === candidate.source.id)?.region));
  } catch (error) {
    notify(`Couldn’t add ${records.length === 1 ? `“${records[0].title}”` : 'them'}. ${error.message}`);
    return;
  }
  const byId = new Map(found.map((candidate) => [candidate.source.id, candidate]));
  const ready = [];
  const incomplete = [];
  for (const record of records) {
    const candidate = byId.get(record.id);
    if (!candidate) continue;
    const values = { ...candidate, region: record.region || candidate.region };
    (candidate.missing ? incomplete : ready).push(values);
  }
  if (records.length === 1 && incomplete.length) {
    meanwhile.close();
    fillForm(incomplete[0]);
    return;
  }
  const left = records.length - ready.length;
  const note = left ? ` ${left} couldn’t be: Wikidata lacks their dates.` : '';
  if (ready.length) addItems(ready.map(({ missing: _, ...values }) => values), note);
  else notify(`Couldn’t add ${records.length === 1 ? `“${records[0].title}”` : 'them'}: Wikidata lacks the dates.`);
}

// The "?" buttons' explanations, from the <template>s in index.html.
// Pop-ups that only show information, and Create with AI, which keeps what was
// typed when closed, also close with a click outside them, as long as the press
// began outside too, so that selecting text doesn't.
for (const dialog of document.querySelectorAll('#help-dialog, #shortcuts-dialog, #about-dialog, #ai-dialog')) {
  const outside = (e) => {
    const box = dialog.getBoundingClientRect();
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => { pressedOutside = e.target === dialog && outside(e); });
  dialog.addEventListener('click', (e) => {
    if (pressedOutside && e.target === dialog && outside(e)) dialog.close();
    pressedOutside = false;
  });
}

async function showHelp(topic) {
  const dialog = $('#help-dialog');
  const [title, ...body] = $(`#help-${topic}`).content.cloneNode(true).children;
  $('#help-title').textContent = title.textContent;
  $('#help-body').replaceChildren(...body);
  dialog.showModal();
  const realms = $('#help-body .help-realms');
  if (realms) {
    try {
      const data = await loadMeanwhile();
      realms.textContent = `Realms: ${data.realms.map((realm) => realm.name).join(', ')}.`;
    } catch {
      realms.remove();
    }
  }
}

let detailsId = null; // the entry the panel shows

function renderDetails(item) {
  const { during, before, after } = relate(item, items.filter(isVisible));
  const section = (title, entries, emptyText) => {
    if (!entries.length && !emptyText) return null;
    return h('section', {},
      h('h3', { textContent: title }),
      entries.length
        ? h('ul', {}, ...entries.map(({ item: other, text }) => {
          const button = h('button', { type: 'button', className: 'relation swatch' },
            h('span', { className: 'relation-title', textContent: other.title }),
            h('span', { className: 'relation-text', textContent: [text, groupBy !== 'type' && other[groupBy]].filter(Boolean).join(' · ') }));
          button.dataset.type = other.type;
          button.classList.toggle('point', isPoint(other));
          button.addEventListener('click', () => { select(other.id); timeline.reveal(other.id); });
          return h('li', {}, button);
        }))
        : h('p', { className: 'muted', textContent: emptyText }));
  };
  const button = (textContent, className, onclick) =>
    h('button', { type: 'button', textContent, className, onclick });

  const focused = $('#details').contains(document.activeElement) ? document.activeElement : null;
  const { scrollTop } = $('#panel');
  $('#details').replaceChildren(...[
    h('p', { className: 'muted', textContent: [TYPES[item.type].label, item.region, item.theme].filter(Boolean).join(' · ') }),
    h('h2', { textContent: item.title }),
    h('p', { className: 'dates', textContent: formatItemDates(item) }),
    ...(item.description ? [h('p', { textContent: item.description })] : []),
    ...(item.source?.url ? [h('p', { className: 'links' },
      ...[['Wikipedia', item.source.wikipedia], [item.source.name, item.source.url]]
        .filter(([, href]) => /^https:\/\//.test(href)) // timelines come from anyone, so trust no other links
        .map(([text, href]) => h('a', { href, textContent: text, target: '_blank', rel: 'noopener' })))] : []),
    isAiDraft(item) ? h('p', { className: 'muted', textContent: 'Drafted by AI. Check the dates and facts before relying on them.' }) : null,
    h('div', { className: 'actions' },
      button('Edit', '', () => startEditing(item)),
      button('Delete', '', () => remove(item)),
      button('Close', 'quiet', () => select(null))),
    ...[
      articlePreview(item),
      relatedList(item),
      h('p', { className: 'meanwhile-link' }, button('Meanwhile at this time', 'link', () => meanwhile.open('selected'))),
      section('At the same time', during, 'Nothing else on the timeline overlaps with this.'),
      section('Just before', before),
      section('Just after', after),
      items.every(isVisible) ? null
        : h('p', { className: 'muted', textContent: 'Entries in hidden lanes are left out.' }),
    ],
  ].filter(Boolean));
  // Stay in place when only the timeline around the entry has changed.
  $('#panel').scrollTop = item.id === detailsId ? scrollTop : 0;
  if (focused?.isConnected) focused.focus({ preventScroll: true });
  detailsId = item.id;
}

function remove(item) {
  const previous = items;
  setItems(items.filter((i) => i.id !== item.id));
  notify(`Deleted “${item.title}”.`, () => setItems(previous));
}

// --- Toolbar, notices, shortcuts -----------------------------------------

let noticeTimer;
function notify(text, undo) {
  const notice = $('#notice');
  clearTimeout(noticeTimer);
  const hide = () => notice.replaceChildren();
  notice.replaceChildren(h('div', {},
    h('span', { textContent: text }),
    undo ? h('button', { type: 'button', textContent: 'Undo', onclick: () => { undo(); hide(); } }) : null));
  noticeTimer = setTimeout(hide, undo ? 8000 : 3000);
}

$('#grouping').append(...radios('grouping', Object.entries(GROUPINGS)));
$('#grouping').addEventListener('change', (e) => {
  groupBy = e.target.value;
  refresh();
  timeline.scrollToTop();
});
$('#legend').append(...Object.entries(TYPES).map(([type, { label }]) => {
  const entry = h('li', { className: 'swatch', textContent: label });
  entry.dataset.type = type;
  return entry;
}));
// Hiding the panel keeps the selection and any half-filled form. The timeline
// notices its new width and shows the same period with more room.
function setPanel(show) {
  const toggle = $('#toggle-panel');
  $('#panel').hidden = !show;
  document.body.classList.toggle('panel-hidden', !show);
  toggle.setAttribute('aria-expanded', show);
  toggle.setAttribute('aria-label', show ? 'Hide panel' : 'Show panel');
  toggle.title = `${show ? 'Hide panel' : 'Show panel'} (⌘/Ctrl+B)`;
}
function togglePanel() {
  // Don't leave the keyboard focus inside a panel that is no longer there.
  if ($('#panel').contains(document.activeElement)) $('#toggle-panel').focus();
  setPanel($('#panel').hidden);
}
$('#toggle-panel').addEventListener('click', togglePanel);

const fromSource = (candidate) => items.find((item) => item.source?.id === candidate.source.id);
const preview = (candidate, { pan }) => {
  const range = candidate && itemRange(candidate);
  timeline.setPreview(range);
  if (range && pan) timeline.revealRange(...range);
};
const showAdded = (candidate) => {
  const item = fromSource(candidate);
  arrangements[groupBy].hidden.delete(item[groupBy]);
  select(item.id);
  timeline.reveal(item.id);
};
const starter = createStarter($('#starter'), {
  entries: STARTER,
  onPreview: preview,
  onAdd: addItems,
  onShow: showAdded,
  isAdded: (candidate) => !!fromSource(candidate),
});
const meanwhile = createMeanwhile($('#meanwhile'), {
  periods: {
    screen: () => { const { start, span } = timeline.getView(); return [start, start + span]; },
    timeline: () => (items.length ? [
      Math.min(...items.map((item) => itemRange(item)[0])),
      Math.max(...items.map((item) => itemRange(item)[1]))] : null),
    selected: () => { const item = items.find((i) => i.id === selectedId); return item ? itemRange(item) : null; },
  },
  isAdded: (record) => !!findItem({ title: record.title, wikidataId: record.id }),
  onAdd: addRecords,
  onShow: (record) => showItem(findItem({ title: record.title, wikidataId: record.id })),
  onPreview: (record, { pan }) => preview(record && byYears(record), { pan }),
  onHelp: () => showHelp('meanwhile'),
});
const search = createSearch($('#search'), {
  onPreview: preview,
  onAdd: ({ missing: _, ...values }) => addItem(values),
  onEdit: fillForm,
  onShow: showAdded,
  isAdded: (candidate) => !!fromSource(candidate),
});
$('#zoom-in').addEventListener('click', timeline.zoomIn);
$('#zoom-out').addEventListener('click', timeline.zoomOut);
$('#fit').addEventListener('click', timeline.fit);

// --- Saving and opening timelines ----------------------------------------

function renderDocStatus() {
  $('#doc-name').textContent = meta.title || 'Untitled timeline';
  // Long titles are cut short in the panel, so the tooltip has all of it.
  $('#doc-title').title = `${meta.title ? `${meta.title}\n` : ''}Edit the title and description`;
  const readOnly = !!meta.id && !meta.editable;
  $('#doc-status').textContent = readOnly
    ? `Created in another browser, so it can only be changed there. ${dirty ? 'Save a copy to keep your changes.' : 'You can save a copy.'}`
    : dirty && (items.length || meta.id) ? 'Unsaved changes' : meta.id ? 'Saved' : '';
  $('#save').textContent = readOnly ? 'Save a copy' : 'Save';
  // A saved timeline with nothing new has nothing to save, but a new view can be
  // saved as its starting view.
  const newView = !dirty && !!meta.id && viewKey() !== savedView;
  $('#save').disabled = !readOnly && !!meta.id && !dirty && !newView;
  $('#save').title = newView && !readOnly ? 'Save this view as the timeline’s starting view (⌘S)' : readOnly ? 'Save a copy (⌘S)' : 'Save (⌘S)';
  document.title = meta.title ? `${meta.title} · History` : 'History';
  $('#gallery .gallery-back').textContent = `← Back to ${meta.title ? `“${meta.title}”` : 'the timeline'}`;
}

/** Ask before throwing away changes. True if it's fine to go on. */
function confirmDiscard() {
  if (!dirty || (!items.length && !meta.id)) return true;
  return confirm(`Discard the unsaved changes to “${meta.title || 'this timeline'}”?`);
}

/** Replace everything on screen with a timeline. */
function load({ meta: nextMeta, entries, groupBy: nextGroupBy, arrangements: nextArrangements, view }) {
  reader.close();
  relatedLists.clear();
  if (editingId) stopEditing();
  resetForm();
  selectedId = null;
  items = entries.map((entry) => ({ id: String(nextId++), ...entry }));
  groupBy = nextGroupBy;
  for (const input of document.querySelectorAll('input[name="grouping"]')) input.checked = input.value === groupBy;
  Object.assign(arrangements, nextArrangements);
  meta = nextMeta;
  dirty = false;
  savedView = viewKey();
  $('#notice').replaceChildren(); // an undo from another timeline would make no sense here
  refresh();
  timeline.scrollToTop();
  if (view) timeline.setView(view);
  else timeline.fit();
  renderDocStatus();
}

/** Show a view from a link: lanes, hidden lanes, years and selection. It isn't a change to save. */
function applyView({ groupBy: nextGroupBy, view, hidden, selected }) {
  if (GROUPINGS[nextGroupBy]) {
    groupBy = nextGroupBy;
    for (const input of document.querySelectorAll('input[name="grouping"]')) input.checked = input.value === groupBy;
    arrangements[groupBy].hidden = new Set(hidden);
  }
  const item = selected && findItem({ title: selected, wikidataId: selected });
  if (item) arrangements[groupBy].hidden.delete(item[groupBy]);
  refresh();
  timeline.scrollToTop();
  if (view) timeline.setView(view);
  if (item) select(item.id);
}

/** Copy a link to the timeline as it is shown now. */
async function copyLink() {
  if (!meta.id) {
    notify('Save the timeline first, so that there is something to link to.');
    return;
  }
  if (dirty && meta.editable !== false) {
    notify('Save your changes first: a link shows the saved entries, in the view you see now.');
    return;
  }
  const selected = items.find((item) => item.id === selectedId);
  const hash = linkHash(meta.id, {
    groupBy,
    view: timeline.getView(),
    hidden: [...arrangements[groupBy].hidden],
    selected: selected && (selected.source?.id ?? selected.title),
  });
  const url = new URL(hash, location.href).href;
  history.replaceState(null, '', hash);
  const note = dirty ? ' It shows the saved entries, without your changes.' : '';
  try {
    await navigator.clipboard.writeText(url);
    notify(`Copied a link to this timeline, in this view.${note}`);
  } catch {
    prompt(`Copy this link to the timeline, in this view.${note}`, url);
  }
}
$('#copy-link').addEventListener('click', copyLink);

function startNew() {
  load({ meta: blankMeta(), entries: [], groupBy: 'type', arrangements: freshArrangements(), view: null });
}

async function save({ asNew = false } = {}) {
  const now = new Date().toISOString();
  const next = { ...meta, updatedAt: now };
  if (asNew || !meta.id) Object.assign(next, { id: newId(), createdAt: now });
  const doc = toDocument({ meta: next, items, groupBy, arrangements, view: timeline.getView() });
  try {
    await store.save(doc);
  } catch (error) {
    notify(`Couldn’t save the timeline. ${error.message}`);
    return false;
  }
  meta = { ...next, editable: true };
  dirty = false;
  savedView = viewKey();
  // On the Timelines page, stay there and show the new state of the list.
  if (galleryOpen()) gallery.render();
  else history.replaceState(null, '', `#t/${encodeURIComponent(meta.id)}`);
  renderDocStatus();
  notify(`Saved “${meta.title}”.`);
  return true;
}

// The details dialog asks for a title before the first save, and lets the
// title, description and name be changed later.
const dialog = $('#save-dialog');
const dialogForm = $('#save-form');

function openDetails() {
  const f = dialogForm.elements;
  f['doc-title'].value = meta.title;
  f['doc-description'].value = meta.description;
  f['doc-creator'].value = meta.creator;
  $('#doc-title-message').textContent = '';
  f['doc-title'].removeAttribute('aria-invalid');
  // Someone else's timeline can only be saved as a copy.
  const copyOnly = !!meta.id && !meta.editable;
  $('#save-dialog-title').textContent = copyOnly ? 'Save a copy' : meta.id ? 'Timeline details' : 'Save timeline';
  $('#save-submit').hidden = copyOnly;
  $('#save-as-new').hidden = !meta.id;
  $('#save-as-new').textContent = copyOnly ? 'Save a copy' : 'Save as a new timeline';
  $('#doc-dates').hidden = !meta.id;
  $('#doc-dates').textContent = meta.id
    ? `Created ${new Date(meta.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. `
      + `Last saved ${new Date(meta.updatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.`
    : '';
  dialog.showModal();
}

dialogForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = dialogForm.elements;
  const title = f['doc-title'].value.trim();
  if (!title) {
    $('#doc-title-message').textContent = 'Give the timeline a title.';
    f['doc-title'].setAttribute('aria-invalid', 'true');
    f['doc-title'].focus();
    return;
  }
  const previous = meta;
  meta = {
    ...meta, title,
    description: f['doc-description'].value.trim(),
    creator: f['doc-creator'].value.trim(),
  };
  if (meta.creator) localStorage.setItem(CREATOR_KEY, meta.creator);
  if (await save({ asNew: e.submitter?.id === 'save-as-new' })) dialog.close();
  else meta = previous;
});
$('#save-cancel').addEventListener('click', () => dialog.close());

function saveOrAsk() {
  if ($('#save').disabled) return;
  if (meta.id && meta.editable) save();
  else openDetails();
}

$('#save').addEventListener('click', saveOrAsk);
$('#doc-title').addEventListener('click', openDetails);

function download(doc) {
  const slug = (doc.title || 'timeline').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const link = h('a', {
    href: URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' })),
    download: `${slug || 'timeline'}.json`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const gallery = createGallery($('#gallery'), {
  store,
  legacy: { list: legacyTimelines, forget: forgetLegacy, newId },
  currentId: () => meta.id,
  onOpen: (doc) => { location.hash = `#t/${encodeURIComponent(doc.id)}`; },
  onNew() {
    if (!confirmDiscard()) return;
    startNew();
    history.pushState(null, '', location.pathname);
    showGallery(false);
    $('#search input').focus();
  },
  async onDelete(doc) {
    try {
      await store.remove(doc.id);
    } catch (error) {
      notify(`Couldn’t delete “${doc.title}”. ${error.message}`);
      return;
    }
    const wasOpen = doc.id === meta.id;
    const before = { meta, dirty };
    if (wasOpen) {
      // What is on screen stays, but is no longer saved anywhere.
      meta = { ...meta, id: null, createdAt: null, updatedAt: null };
      dirty = true;
      history.replaceState(null, '', location.pathname + '#timelines');
      renderDocStatus();
    }
    gallery.render();
    notify(`Deleted “${doc.title}”.`, async () => {
      try {
        await store.save(doc);
      } catch (error) {
        notify(`Couldn’t bring back “${doc.title}”. ${error.message}`);
        return;
      }
      if (wasOpen) ({ meta, dirty } = before);
      renderDocStatus();
      gallery.render();
    });
  },
  onDownload: download,
  async onImport(file) {
    try {
      const doc = JSON.parse(await file.text());
      fromDocument(doc); // check it can be read before keeping it
      if (!UUID.test(doc.id ?? '') || (await store.get(doc.id))) doc.id = newId();
      await store.save(doc);
      gallery.render();
      notify(`Imported “${doc.title || file.name}”.`);
    } catch (error) {
      notify(error instanceof SyntaxError || error.message.startsWith('This')
        ? `Couldn’t import ${file.name}. ${error instanceof SyntaxError ? 'It isn’t a saved timeline.' : error.message}`
        : `Couldn’t import ${file.name}.`);
    }
  },
});

function showGallery(show) {
  document.body.classList.toggle('gallery-open', show);
  $('#gallery').hidden = !show;
  // The panel isn't shown on the Timelines page, so its toggle has nothing to do.
  $('#toggle-panel').disabled = show;
  if (show) {
    gallery.render();
    $('#gallery h2').focus();
  }
}

async function openById(id, view = null) {
  if (!confirmDiscard()) {
    // Stay where we were, on the Timelines page if that's where this came from.
    history.replaceState(null, '', galleryOpen() ? '#timelines'
      : meta.id ? `#t/${encodeURIComponent(meta.id)}` : location.pathname);
    return;
  }
  let doc = null;
  let problem = 'It may have been deleted.';
  try {
    doc = await store.get(id);
  } catch (error) {
    problem = error.message;
  }
  if (!doc) {
    notify(`That timeline couldn’t be opened. ${problem}`);
    history.replaceState(null, '', meta.id ? `#t/${encodeURIComponent(meta.id)}` : location.pathname);
    showGallery(false);
    return;
  }
  const state = fromDocument(doc);
  state.meta.editable = doc.editable !== false;
  showGallery(false);
  load(state);
  if (view) applyView(view);
  recordView(doc);
  if (state.skipped) notify(`${state.skipped} entries couldn’t be read and were left out.`);
}

// A draft from AI opens like a new timeline with everything still to be saved,
// so it can be checked before it becomes public.
const aiDialog = createAiDialog($('#ai-dialog'), {
  onCreate({ title, description, entries, problems }) {
    if (!confirmDiscard()) return false;
    history.pushState(null, '', location.pathname);
    showGallery(false);
    load({
      meta: { ...blankMeta(), title, description },
      entries, groupBy: 'type', arrangements: freshArrangements(), view: null,
    });
    markDirty();
    notify(`Opened a draft with ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}.`
      + (problems.length ? ` ${problems.length} left out.` : ''));
    return true;
  },
  // Perspective is added to the open timeline, under one theme, so that it can
  // be seen side by side with Lanes by Theme, or hidden at once.
  onAdd({ entries, problems }) {
    const fresh = entries.filter((entry) => !findItem({ title: entry.title }));
    const repeated = entries.length - fresh.length;
    const left = [repeated && `${repeated} already on the timeline`, problems.length && `${problems.length} that couldn’t be read`]
      .filter(Boolean).join(' and ');
    if (!fresh.length) {
      notify(`Nothing to add: ${left}.`);
      return;
    }
    meanwhile.close();
    addItems(fresh.map((entry) => ({ ...entry, theme: PERSPECTIVE_THEME })),
      ` Their theme is “${PERSPECTIVE_THEME}”.${left ? ` Left out ${left}.` : ''}`);
  },
  timeline: () => ({ title: meta.title, description: meta.description, items }),
  isOnTimeline: (entry) => !!findItem({ title: entry.title }),
});
$('#create-ai').addEventListener('click', () => aiDialog.show());
$('#gallery .gallery-ai').addEventListener('click', () => aiDialog.show('new'));
$('#meanwhile .meanwhile-ai').addEventListener('click', () => aiDialog.show('perspective'));

/** #timelines shows the gallery; #t/<id> opens a timeline. */
function route() {
  if (location.hash === '#timelines') return showGallery(true);
  const link = parseLink(location.hash);
  if (link && link.id !== meta.id) return openById(link.id, link.view);
  showGallery(false);
  if (link?.view) applyView(link.view); // another view of the open timeline
}
addEventListener('hashchange', route);

const galleryOpen = () => document.body.classList.contains('gallery-open');

$('#show-timelines').addEventListener('click', () => { location.hash = '#timelines'; });
$('#gallery .gallery-back').addEventListener('click', () => {
  // Going back shows the open timeline, even if the address already names it.
  if (meta.id) history.pushState(null, '', `#t/${encodeURIComponent(meta.id)}`);
  else history.pushState(null, '', location.pathname);
  showGallery(false);
});

const about = createAbout($('#about-dialog'));
$('#show-about').addEventListener('click', about.show);
const showShortcuts = () => $('#shortcuts-dialog').showModal();
$('#show-shortcuts').addEventListener('click', showShortcuts);

// Shortcuts that work anywhere. Keep the list in #shortcuts-dialog up to date.
addEventListener('keydown', (e) => {
  const dialogOpen = !!document.querySelector('dialog[open]');
  const typing = !!e.target.closest?.('input:not([type="radio"]), textarea, select, [contenteditable]');
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    if (!dialogOpen && !galleryOpen() && !e.repeat) togglePanel();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (!dialogOpen) saveOrAsk();
    return;
  }
  if (dialogOpen) return;
  if (e.key === '?' && !typing) {
    e.preventDefault();
    showShortcuts();
    return;
  }
  if (galleryOpen()) return;
  // "/" jumps to search, as on many sites, unless someone is typing.
  if (e.key === '/' && !typing) {
    e.preventDefault();
    search.focus();
    return;
  }
  if (e.key !== 'Escape') return;
  if (editingId) { stopEditing(); refresh(); } else select(null);
});
addEventListener('beforeunload', (e) => { if (dirty && (items.length || meta.id)) e.preventDefault(); });

syncType();
refresh();
timeline.fit();
renderDocStatus();
route();

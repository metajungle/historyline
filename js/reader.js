import { ANCHOR, cleanArticle } from './clean.js';
import { formatItemDates } from './items.js';
import { fetchCandidate } from './sources/wikidata.js';
import { articleUrl, fetchArticle } from './sources/wikipedia.js';
import { TYPES } from './types.js';

/**
 * The reading panel: whole Wikipedia articles next to the timeline. Links to
 * other articles open here too, and what they are about can be added.
 *
 *   findItem({ title, wikidataId })  the entry an article is about, if any
 *   onAdd(candidate)   add an entry
 *   onEdit(candidate)  open it in the form, to complete it first
 *   onShow(item)       show an entry on the timeline
 *   onClose()          after closing; the place to move the focus
 */
export function createReader(root, { findItem, onAdd, onEdit, onShow, onClose }) {
  const $ = (selector) => root.querySelector(selector);
  const scroller = $('.reader-scroll');
  const back = $('.reader-back');
  const heading = $('.reader-title');
  const actions = $('.reader-actions');
  const status = $('.reader-status');
  const contents = $('.reader-contents');
  const body = $('.article');
  const credit = $('.reader-credit');

  let past = []; // where Back goes: [{ title, scroll }]
  let current = null; // { title, article, candidate }
  let visit = 0; // tells a slow answer for an earlier article from the current one

  const button = (textContent, onclick, className = '') =>
    Object.assign(document.createElement('button'), { type: 'button', textContent, onclick, className });

  function renderActions() {
    if (!current?.article) return actions.replaceChildren();
    const { article, candidate } = current;
    const item = findItem(article);
    if (item) return actions.replaceChildren(button('Show on the timeline', () => onShow(item)));
    if (!candidate) return actions.replaceChildren();
    const note = document.createElement('span');
    note.className = 'muted';
    note.textContent = candidate.missing
      ? `Wikidata has no ${candidate.missing.replace(/^an? /, '')} for this.`
      : `${TYPES[candidate.type].label} · ${formatItemDates(candidate)}`;
    actions.replaceChildren(candidate.missing
      ? button('Add with your own dates', () => onEdit(candidate))
      : button('Add to timeline', () => { onAdd(candidate); renderActions(); }, 'primary'), note);
  }

  function goTo(anchor) {
    const target = anchor ? body.querySelector(`#${CSS.escape(ANCHOR + anchor)}`) : null;
    target?.scrollIntoView({ block: 'start' });
    return !!target;
  }

  function clear(title) {
    heading.textContent = title;
    contents.hidden = true;
    contents.open = false;
    credit.hidden = true;
    body.replaceChildren();
    actions.replaceChildren();
    scroller.scrollTop = 0;
  }

  async function show(title, { scroll = 0, anchor = '' } = {}) {
    const id = ++visit;
    current = { title, article: null, candidate: null };
    back.disabled = !past.length;
    clear(title);
    status.textContent = 'Loading the article…';
    let article;
    try {
      article = await fetchArticle(title);
    } catch (error) {
      if (id !== visit) return;
      status.replaceChildren(`${error.message} `, button('Try again', () => show(title, { scroll, anchor }), 'link'));
      return;
    }
    if (id !== visit) return;
    if (!article) {
      status.textContent = 'Wikipedia has no article with this title.';
      return;
    }
    status.textContent = '';
    current.article = article;
    heading.textContent = article.title;
    const { content, sections } = cleanArticle(article.html);
    body.replaceChildren(content);
    contents.hidden = sections.length < 2;
    contents.querySelector('ul').replaceChildren(...sections.map((section) => {
      const item = document.createElement('li');
      item.append(button(section.title, () => goTo(section.id.slice(ANCHOR.length)), 'link'));
      return item;
    }));
    credit.hidden = false;
    for (const link of root.querySelectorAll('.reader-source')) link.href = articleUrl(article.title);
    if (!goTo(anchor)) scroller.scrollTop = scroll;
    renderActions();

    if (!article.wikidataId || findItem(article)) return;
    try {
      const candidate = await fetchCandidate(article.wikidataId);
      if (id !== visit) return;
      current.candidate = candidate;
      renderActions();
    } catch {
      // Adding is an extra; the article can be read without it.
    }
  }

  function open(title, { focus = false, anchor = '' } = {}) {
    const wasOpen = !root.hidden;
    root.hidden = false;
    document.body.classList.add('reader-open');
    const same = wasOpen && current && [current.title, current.article?.title].includes(title);
    if (same) goTo(anchor);
    else {
      if (wasOpen && current) past.push({ title: current.title, scroll: scroller.scrollTop });
      show(title, { anchor });
    }
    if (focus) heading.focus({ preventScroll: true });
  }

  function close() {
    if (root.hidden) return;
    visit++;
    past = [];
    current = null;
    const hadFocus = root.contains(document.activeElement);
    root.hidden = true;
    document.body.classList.remove('reader-open');
    clear('');
    if (hadFocus) onClose();
  }

  back.addEventListener('click', () => {
    const last = past.pop();
    if (last) show(last.title, { scroll: last.scroll });
    heading.focus({ preventScroll: true });
  });
  $('.reader-close').addEventListener('click', close);
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation(); // Escape elsewhere deselects the entry
    close();
  });
  body.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const { article, anchor = '' } = link.dataset;
    if (article) {
      e.preventDefault();
      open(article, { focus: true, anchor });
    } else if (link.dataset.anchor !== undefined) {
      e.preventDefault(); // the address bar is for timelines
      goTo(anchor);
    }
  });

  return { open, close, refresh: renderActions, isOpen: () => !root.hidden };
}

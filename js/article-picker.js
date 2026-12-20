import { searchArticles } from './sources/wikipedia.js';

/**
 * The dialog for choosing which Wikipedia article belongs to an entry.
 *
 *   onPick(entry, title)  title is '' for "no article"
 */
export function createArticlePicker(dialog, { onPick }) {
  const $ = (selector) => dialog.querySelector(selector);
  const input = $('#article-search');
  const status = $('#article-status');
  const list = $('#article-results');
  let entry = null;
  let search = 0;

  function pick(title) {
    dialog.close();
    onPick(entry, title);
  }

  async function run() {
    const id = ++search;
    const text = input.value.trim();
    list.replaceChildren();
    if (!text) { status.textContent = ''; return; }
    status.textContent = 'Searching…';
    let results;
    try {
      results = await searchArticles(text);
    } catch (error) {
      if (id === search) status.textContent = error.message;
      return;
    }
    if (id !== search) return;
    status.textContent = results.length ? '' : 'No articles found.';
    list.replaceChildren(...results.map(({ title, description }) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', onclick: () => pick(title) });
      const name = Object.assign(document.createElement('strong'), { textContent: title });
      const about = Object.assign(document.createElement('span'), { className: 'muted', textContent: description });
      button.append(name, about);
      const item = document.createElement('li');
      item.append(button);
      return item;
    }));
  }

  $('form').addEventListener('submit', (e) => { e.preventDefault(); run(); });
  $('#article-none').addEventListener('click', () => pick(''));
  $('#article-cancel').addEventListener('click', () => dialog.close());

  return {
    show(item) {
      entry = item;
      input.value = item.title;
      dialog.showModal();
      input.select();
      run();
    },
  };
}

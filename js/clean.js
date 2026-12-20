// Turns a Wikipedia article's HTML into something safe and calm to read. The
// result is built from scratch out of known elements and attributes, so nothing
// else in the original, such as scripts or styles, can come along.

import { articleUrl } from './sources/wikipedia.js';

const SITE = 'https://en.wikipedia.org';
export const ANCHOR = 'wp-'; // keeps the article's ids apart from the app's own

const KEEP = new Set(`abbr b bdi blockquote br caption center cite code dd del dfn div dl dt em figcaption figure
  h2 h3 h4 h5 h6 hr i ins kbd li ol p pre q s small span strong sub sup table tbody td tfoot th thead tr u ul var wbr`.split(/\s+/));

// Left out with everything inside: things that can't work here, page
// furniture, and references, which are a click away on Wikipedia itself.
const DROP = `script, style, link, meta, base, template, noscript, iframe, object, embed, form, input, button, select,
  textarea, svg, math, audio, video, [style*="display:none"], [style*="display: none"],
  .mw-editsection, .navbox, .navbar, .sidebar, .ambox, .metadata, .noprint, .portal-bar, .side-box, .sistersitebox,
  .succession-box, .authority-control, .shortdescription, .mw-empty-elt, .mw-jump-link, .ext-phonos, .magnify,
  .Inline-Template, .reference, .mw-references-wrap, .reflist, .refbegin, .toc, .nomobile, #coordinates`;
const END_SECTIONS = /^(notes|footnotes|references|citations|sources|bibliography|further reading|external links|notes and references|references and notes|works cited|explanatory notes)$/i;
const OTHER_PAGES = /^(file|image|help|category|wikipedia|wp|template|portal|special|talk|user|draft|module|mediawiki|timedtext|[a-z]+ talk):/i;
const IMAGES = /^https:\/\/((upload|thumb)\.wikimedia\.org|wikimedia\.org\/api\/rest_v1\/media)\//;

const decode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

function makeLink(node) {
  const href = node.getAttribute('href');
  if (!href) return null; // the article's links to itself
  const link = document.createElement('a');
  if (href.startsWith('#')) {
    link.href = href;
    link.dataset.anchor = decode(href.slice(1));
    return link;
  }
  let url;
  try { url = new URL(href, `${SITE}/wiki/`); } catch { return null; } // most are like ./Title
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.origin === SITE && (url.pathname.startsWith('/w/') || url.searchParams.has('redlink'))) return null; // articles that don't exist yet
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.href = url.href;
  if (url.origin === SITE && url.pathname.startsWith('/wiki/')) {
    const title = decode(url.pathname.slice(6)).replace(/_/g, ' ');
    if (!OTHER_PAGES.test(title)) {
      link.href = articleUrl(title) + url.hash;
      link.dataset.article = title;
      if (url.hash) link.dataset.anchor = decode(url.hash.slice(1));
    }
  } else link.className = 'external';
  return link;
}

function makeImage(node) {
  let url;
  try { url = new URL(node.getAttribute('src') ?? '', SITE); } catch { return null; }
  if (!IMAGES.test(url.href)) return null;
  const image = document.createElement('img');
  image.loading = 'lazy';
  image.alt = node.getAttribute('alt') ?? '';
  for (const side of ['width', 'height']) {
    const size = parseInt(node.getAttribute(side), 10);
    if (size > 0) image[side] = size;
  }
  if (/math/.test(node.getAttribute('class') ?? '')) image.className = 'math';
  else if (image.width && image.width < 50) image.className = 'icon';
  image.src = url.href;
  return image;
}

function copyChildren(from, to) {
  for (const child of from.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) to.append(child.data);
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = child.localName;
    if (tag === 'img') {
      const image = makeImage(child);
      if (image) to.append(image);
      continue;
    }
    const copy = tag === 'a' ? makeLink(child) : KEEP.has(tag) ? document.createElement(tag) : null;
    if (!copy) {
      copyChildren(child, to); // keep the words, not the element
      continue;
    }
    if (child.id) copy.id = ANCHOR + child.id;
    if (tag === 'td' || tag === 'th') {
      for (const name of ['colspan', 'rowspan']) {
        const span = parseInt(child.getAttribute(name), 10);
        if (span > 1 && span <= 100) copy.setAttribute(name, span);
      }
    }
    if (child.classList.contains('hatnote')) copy.className = 'hatnote';
    if (child.classList.contains('gallery')) copy.className = 'gallery';
    copyChildren(child, copy);
    if (tag === 'table' && child.classList.contains('infobox')) {
      const facts = document.createElement('details');
      facts.className = 'facts';
      const label = document.createElement('summary');
      label.textContent = 'Key facts';
      facts.append(label, copy);
      to.append(facts);
    } else if (tag === 'table' && !child.parentElement.closest('table')) {
      const scroller = document.createElement('div');
      scroller.className = 'table-scroll';
      scroller.append(copy);
      to.append(scroller);
    } else to.append(copy);
  }
}

/** Remove what isn't part of the article's own text. */
function strip(root) {
  for (const node of root.querySelectorAll(DROP)) node.remove();
  for (const section of root.querySelectorAll('section')) {
    const heading = section.firstElementChild;
    if (heading?.localName === 'h2' && END_SECTIONS.test(heading.textContent.trim())) section.remove();
  }
}

/**
 * The other articles this one links to, in order of appearance:
 * [{ title, mentions, lead }], `lead` being true for those in its introduction.
 */
export function articleLinks(html) {
  const root = new DOMParser().parseFromString(html, 'text/html').body;
  strip(root);
  for (const box of root.querySelectorAll('.infobox')) box.remove();
  const links = new Map();
  for (const node of root.querySelectorAll('a[href]')) {
    const title = makeLink(node)?.dataset.article;
    if (!title) continue;
    if (!links.has(title)) links.set(title, { title, mentions: 0, lead: !!node.closest('section[data-mw-section-id="0"]') });
    links.get(title).mentions++;
  }
  return [...links.values()];
}

/** Clean an article. Returns { content, sections: [{ id, title }] }, `content` being a fragment. */
export function cleanArticle(html) {
  const source = new DOMParser().parseFromString(html, 'text/html'); // inert: runs and loads nothing
  const root = source.body;
  const portrait = [...root.querySelectorAll('.infobox img')]
    .find((img) => parseInt(img.getAttribute('width'), 10) >= 120);
  const portraitLink = portrait?.closest('a');
  strip(root);

  const content = document.createDocumentFragment();
  const lead = portrait && makeImage(portrait);
  if (lead) {
    lead.className = 'lead-image';
    const link = portraitLink && makeLink(portraitLink);
    link?.append(lead);
    content.append(link ?? lead);
  }
  copyChildren(root, content);
  const sections = [...content.querySelectorAll('h2')]
    .filter((heading) => heading.id)
    .map((heading) => ({ id: heading.id, title: heading.textContent.trim() }));
  return { content, sections };
}

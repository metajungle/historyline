// Timelines drafted by an AI chatbot. The app never talks to the AI itself: it
// writes a prompt for someone to copy into their own chatbot, and reads the
// reply they paste back. So there is no server, key or account involved.
//
// In the reply, dates are text as people write them ("44 BC", "c. 1350"), not
// the year numbers of saved timelines. parseDate() reads and checks them.

import { formatDate, formatYear, parseDate } from './dates.js';
import { formatItemDates, itemRange } from './items.js';
import { TYPES } from './types.js';

const SOURCE = 'AI draft';
export const isAiDraft = (entry) => entry?.source?.name === SOURCE;

/** Entries added for perspective get this theme, so that they can be shown or hidden together. */
export const PERSPECTIVE_THEME = 'Perspective';
const REGIONS = ['Europe', 'Asia', 'Africa', 'Americas', 'Oceania'];

// The "..." keeps the examples from being valid JSON, so that a prompt pasted
// back along with the reply isn't mistaken for a timeline.
const EXAMPLES = `    { "type": "epoch", "title": "Roman Republic", "start": "c. 509 BC", "end": "27 BC", "region": "Europe", "theme": "Politics and war", "description": "One short sentence." },
    { "type": "event", "title": "Assassination of Julius Caesar", "start": "15 March 44 BC", "end": null, "region": "Europe", "theme": "Politics and war", "description": "One short sentence." },
    ...`;

const TYPE_RULES = `- "epoch": a long period, like the Renaissance. Needs a start and an end.
- "event": something that happened. Needs a start. Add an end only if it lasted longer than the start date says.
- "person": someone relevant, from birth to death. Needs a start (born) and an end (died), or "present" as the end if they are alive.`;

const DATE_RULES = `Dates:
- Write them in English, like "14 July 1789", "May 1453", "1453", "44 BC" or "c. 1350".
- Be only as exact as the historical record. Leave out the day or month if it isn't known, and put "c." before approximate dates.
- Don't write centuries, decades or ranges as a date. Use "c. 1350" rather than "mid-14th century".
- "present" is only allowed as an end.`;

const ACCURACY = 'Accuracy matters more than the number of entries. Leave out anything you aren’t confident about, and don’t invent people, events or dates.';

/** The text to give a chatbot. `size` is roughly how many entries to ask for. */
export function buildPrompt({ topic, size }) {
  return `Create a historical timeline about the following topic:

${topic.trim()}

Include about ${size} entries. Choose the ones that matter most for understanding the topic, and mix the three types where it makes sense:
${TYPE_RULES}

Reply with one JSON code block in exactly this form, and nothing else:

\`\`\`json
{
  "title": "Short title for the timeline",
  "description": "One or two sentences on what it covers.",
  "entries": [
${EXAMPLES}
  ]
}
\`\`\`

${DATE_RULES}

Other fields:
- "region" is one of Europe, Asia, Africa, Americas, Oceania or Antarctica, or "" if none fits.
- "theme" is a short category. Use between 2 and 5 different themes, spelled the same way each time.
- Write titles, themes and descriptions in the language the topic is written in.

${ACCURACY}`;
}

const MAX_LISTED = 150; // entries listed in a perspective prompt; more would make it unwieldy

/**
 * The text to give a chatbot to add perspective to an open timeline: what else
 * was going on, elsewhere, at the same time.
 *
 *   timeline   { title, description, items }
 *   size       roughly how many entries to ask for
 *   focus      optional words on what to look for, such as "science and art"
 *   newRegions ask for regions the timeline doesn't cover yet
 */
export function buildPerspectivePrompt({ timeline: { title, description, items }, size, focus = '', newRegions = true }) {
  const sorted = [...items].sort((a, b) => itemRange(a)[0] - itemRange(b)[0]);
  const from = Math.min(...sorted.map((item) => item.start.year));
  const to = Math.max(...sorted.map((item) => (item.end?.present ? new Date().getFullYear() : (item.end ?? item.start).year)));
  const listed = sorted.slice(0, MAX_LISTED).map((item) =>
    `- ${item.type}: ${item.title}, ${formatItemDates(item)}${item.region ? `, ${item.region}` : ''}`);
  if (sorted.length > MAX_LISTED) listed.push(`- and ${sorted.length - MAX_LISTED} more`);
  const covered = new Set(sorted.map((item) => item.region).filter(Boolean));
  const missing = REGIONS.filter((region) => !covered.has(region));
  return `Here is a historical timeline${title ? ` called “${title}”` : ''}, covering ${formatYear(from)} to ${formatYear(to)}.${description ? `\n\n${description}` : ''}

Its entries:
${listed.join('\n')}

Give it perspective: suggest about ${size} things that were going on elsewhere in the world during the same period, that someone reading this timeline might not think of. Look beyond rulers and wars where it fits, to science, art, religion, trade and daily life. Spread them over the period and over different parts of the world.${missing.length && newRegions ? ` Favor regions the timeline doesn't cover yet: ${missing.join(', ')}.` : ''}${focus.trim() ? `\n\nFocus on: ${focus.trim()}` : ''}

Don't repeat anything that is already in the timeline. For each entry, the "description" is one sentence on how it relates to the timeline, or why it makes an interesting comparison.

Each entry is one of three types:
${TYPE_RULES}

Reply with one JSON code block in exactly this form, and nothing else:

\`\`\`json
{
  "entries": [
${EXAMPLES}
  ]
}
\`\`\`

${DATE_RULES}

Other fields:
- "region" is one of Europe, Asia, Africa, Americas, Oceania or Antarctica, or "" if none fits.
- "theme" is a short category, such as Science or Religion.
- Write titles and descriptions in the language the timeline is written in.

${ACCURACY}`;
}

/** The end of the {...} that starts at `from`, ignoring braces in strings. -1 if it never closes. */
function closingBrace(text, from) {
  let depth = 0;
  let inString = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

function tryJson(text) {
  // Chatbots sometimes leave a comma after the last entry.
  for (const attempt of [text, text.replace(/,(\s*[}\]])/g, '$1')]) {
    try { return JSON.parse(attempt); } catch { /* try the next */ }
  }
  return null;
}

/** The last timeline in the text, whatever is written around it. */
function findTimeline(text) {
  let found = null;
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    const end = closingBrace(text, i);
    if (end < 0) continue;
    const value = tryJson(text.slice(i, end + 1));
    if (!value) continue;
    if (Array.isArray(value.entries)) found = value;
    i = end;
  }
  return found;
}

const string = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');

function readEntry(raw) {
  const title = string(raw?.title);
  if (!title) return { error: 'It has no title.' };
  const type = string(raw.type).toLowerCase();
  if (!Object.hasOwn(TYPES, type)) return { error: `“${string(raw.type)}” isn’t a type of entry.` };

  const startText = string(raw.start);
  if (!startText) return { error: 'It has no start date.' };
  const start = parseDate(startText);
  if (start.error) return { error: `Start “${startText}”: ${start.error}` };

  const endText = string(raw.end);
  if (!endText && !TYPES[type].endOptional) return { error: 'It has no end date.' };
  const end = endText ? parseDate(endText, { allowPresent: true }) : { date: null };
  if (end.error) return { error: `End “${endText}”: ${end.error}` };
  if (end.date && itemRange({ start: start.date, end: end.date })[1] <= itemRange({ start: start.date })[0]) {
    return { error: `It ends before it starts, ${formatDate(start.date)}.` };
  }

  return {
    entry: {
      type, title, start: start.date, end: end.date,
      region: string(raw.region), theme: string(raw.theme), description: string(raw.description),
      source: { name: SOURCE },
    },
  };
}

/**
 * Read a chatbot's reply. Returns { error } if there is no timeline in it, or
 * { title, description, entries, problems }, where `problems` lists the entries
 * that had to be left out as { title, error }.
 */
export function parseReply(text) {
  const raw = findTimeline(text);
  if (!raw) {
    return { error: /"entries"\s*:/.test(text)
      ? 'The timeline in this reply is incomplete or damaged. Copy the whole reply, or ask the AI for fewer entries.'
      : 'There is no timeline in this text. Paste the AI’s whole reply, including the code block.' };
  }
  const entries = [];
  const problems = [];
  raw.entries.forEach((item, i) => {
    const { entry, error } = readEntry(item);
    if (entry) entries.push(entry);
    else problems.push({ title: string(item?.title) || `Entry ${i + 1}`, error });
  });
  if (!raw.entries.length) return { error: 'The timeline in this reply has no entries.' };
  return { title: string(raw.title), description: string(raw.description), entries, problems };
}

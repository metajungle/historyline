// Timelines saved by earlier versions of the app, which kept them in this
// browser only. The Timelines page offers to upload them, once. This file can
// go once nobody has any left.

const PREFIX = 'history:timeline:';

export function legacyTimelines() {
  const found = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key.startsWith(PREFIX)) continue;
    try {
      found.push({ key, doc: JSON.parse(localStorage.getItem(key)) });
    } catch {
      localStorage.removeItem(key); // unreadable, and nothing to recover
    }
  }
  return found;
}

export const forgetLegacy = (key) => localStorage.removeItem(key);

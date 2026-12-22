// Stores timelines in a Supabase table, through its REST API. See
// supabase/schema.sql for the table and the rules on who may change what.
//
// Every store offers the same calls, all returning promises:
//
//   list()      all timeline documents, most recently updated first
//   get(id)     one document, or null
//   save(doc)   create or replace the document with doc.id
//   remove(id)
//   recordView(id)   count one view of the timeline; never fails
//   viewCounts()     each timeline's total views, as a Map from id; empty if unknown
//
// Documents come back with an extra `editable` flag: true if this browser
// created them and so may change or delete them.

import { SUPABASE } from '../config.js';

const KEY_NAME = 'history:editor-key';
const COLUMNS = 'id,editor_hash,document';

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** This browser's editor key, made once and kept. Losing it means losing edit rights. */
function editorKey() {
  let key = localStorage.getItem(KEY_NAME);
  if (!key) {
    key = hex(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(KEY_NAME, key);
  }
  return key;
}

let ownHash;
const editorHash = () => (ownHash ??= crypto.subtle
  .digest('SHA-256', new TextEncoder().encode(editorKey()))
  .then(hex));

function explain(status, detail) {
  if (detail.code === '42501') return 'It was created in another browser, so it can only be changed there.';
  if (detail.code === '23514') return 'It is too large to save.';
  if (status >= 500) return 'The timeline service isn’t answering. Try again in a minute.';
  return detail.message || `The timeline service answered ${status}.`;
}

async function request(path, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: SUPABASE.key, 'x-editor-key': editorKey() };
  if (body) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  let response;
  try {
    response = await fetch(`${SUPABASE.url}/rest/v1/${path}`, {
      method, headers, body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('The timeline service couldn’t be reached. Check your connection and try again.');
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const error = new Error(explain(response.status, detail));
    error.code = detail.code;
    throw error;
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function toDoc(row) {
  return { ...row.document, editable: row.editor_hash === (await editorHash()) };
}

export const supabaseStore = {
  where: 'online',

  async list() {
    const rows = await request(`timelines?select=${COLUMNS}&order=updated_at.desc`);
    return Promise.all(rows.map(toDoc));
  },

  async get(id) {
    try {
      const rows = await request(`timelines?select=${COLUMNS}&id=eq.${encodeURIComponent(id)}`);
      return rows.length ? toDoc(rows[0]) : null;
    } catch (error) {
      if (error.code === '22P02') return null; // not a valid id, so no such timeline
      throw error;
    }
  },

  async save(doc) {
    const { editable, ...document } = doc;
    await request('timelines?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: {
        id: document.id,
        title: document.title,
        description: document.description,
        creator: document.creator,
        created_at: document.createdAt,
        updated_at: document.updatedAt,
        document,
      },
    });
    return { ...document, editable: true };
  },

  async remove(id) {
    // The rules quietly skip rows this browser may not delete, so check.
    const rows = await request(`timelines?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE', prefer: 'return=representation',
    });
    if (!rows.length) throw new Error('It was created in another browser, so it can only be deleted there.');
  },

  async recordView(id) {
    try {
      await request('rpc/record_view', { method: 'POST', body: { timeline: id } });
    } catch {
      // A view that isn't counted is no reason to bother anyone.
    }
  },

  async viewCounts() {
    try {
      const rows = await request('rpc/view_counts');
      return new Map(rows.map((row) => [row.timeline_id, Number(row.views)]));
    } catch {
      return new Map(); // the counts are extra: the page works without them
    }
  },
};

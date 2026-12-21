import { buildPerspectivePrompt, buildPrompt, parseReply } from './ai.js';
import { formatYear } from './dates.js';

const TEXT = {
  new: {
    title: 'Create with AI',
    reply: '2. Paste the AI’s reply',
    note: 'AI can get dates and facts wrong, so check the entries. It opens as a draft, and nothing is public until you save it.',
    submit: () => 'Open draft',
  },
  perspective: {
    title: 'Add perspective with AI',
    reply: '2. Paste the AI’s reply',
    note: 'AI can get dates and facts wrong, so check the entries. They are added to this timeline with the theme “Perspective”, marked as drafted by AI, and can be undone at once.',
    submit: (n) => (n ? `Add ${n} ${n === 1 ? 'entry' : 'entries'}` : 'Add to timeline'),
  },
};

/**
 * The "Create with AI" dialog: describe a topic, copy a prompt into any
 * chatbot, paste the reply back. With a timeline open, it can instead ask for
 * perspective: what else was going on, elsewhere, at the same time.
 *
 *   onCreate(draft)  open the draft from parseReply(). Returns false if the
 *                    user chose to stay with what they had.
 *   onAdd(draft)     add its entries to the open timeline
 *   timeline()       { title, description, items } of the open timeline
 *   isOnTimeline(entry)   true if the open timeline has it already
 *
 * Returns { show(mode) }, where mode is 'new' or 'perspective'.
 */
export function createAiDialog(dialog, { onCreate, onAdd, timeline, isOnTimeline }) {
  const $ = (selector) => dialog.querySelector(selector);
  const form = $('form');
  const topic = $('#ai-topic');
  const size = $('#ai-size');
  const focus = $('#ai-focus');
  const perspectiveSize = $('#ai-perspective-size');
  const newRegions = $('#ai-new-regions');
  const prompt = $('#ai-prompt');
  const copied = $('#ai-copy-status');
  const reply = $('#ai-reply');
  const replyMessage = $('#ai-reply-message');
  const problemList = $('#ai-problems');
  const open = $('#ai-open');
  let draft = null;
  let mode = 'new';

  function renderMode() {
    const { items } = timeline();
    const perspectiveInput = $('input[name="ai-mode"][value="perspective"]');
    perspectiveInput.disabled = !items.length;
    if (!items.length) mode = 'new';
    for (const input of dialog.querySelectorAll('input[name="ai-mode"]')) input.checked = input.value === mode;
    $('#ai-mode').title = items.length ? '' : 'Open a timeline with entries to add perspective to it.';
    const perspective = mode === 'perspective';
    $('.ai-perspective').hidden = !perspective;
    for (const node of dialog.querySelectorAll('.ai-new')) node.hidden = perspective;
    $('#ai-dialog-title').textContent = TEXT[mode].title;
    $('label[for="ai-reply"]').textContent = TEXT[mode].reply;
    $('#ai-note').textContent = TEXT[mode].note;
    if (perspective) {
      const { title } = timeline();
      const years = items.flatMap((item) => [item.start.year, (item.end ?? item.start).year]).filter(Number.isFinite);
      $('#ai-perspective-about').textContent = `What else was going on in the world, ${formatYear(Math.min(...years))}–${formatYear(Math.max(...years))}? `
        + `The prompt includes ${title ? `“${title}” and ` : ''}its ${items.length} ${items.length === 1 ? 'entry' : 'entries'}, and asks for things elsewhere to compare them with.`;
    }
  }

  function renderPrompt() {
    const perspective = mode === 'perspective';
    const ready = perspective || !!topic.value.trim();
    prompt.value = !ready ? ''
      : perspective
        ? buildPerspectivePrompt({ timeline: timeline(), size: perspectiveSize.value, focus: focus.value, newRegions: newRegions.checked })
        : buildPrompt({ topic: topic.value, size: size.value });
    $('#ai-copy').disabled = !ready;
    $('#ai-prompt-details').hidden = !ready;
    copied.textContent = '';
  }

  function renderReply() {
    const result = reply.value.trim() ? parseReply(reply.value) : null;
    const { entries = [], problems = [] } = result ?? {};
    // Perspective leaves out what the timeline has already.
    const repeated = mode === 'perspective' ? entries.filter(isOnTimeline).length : 0;
    const usable = entries.length - repeated;
    draft = usable ? result : null;
    open.disabled = !draft;
    open.textContent = TEXT[mode].submit(usable);
    const failed = !!result && !draft;
    const count = `${usable} ${usable === 1 ? 'entry' : 'entries'}`;
    const already = repeated ? ` ${repeated} ${repeated === 1 ? 'is' : 'are'} on the timeline already.` : '';
    replyMessage.textContent = !result ? ''
      : result.error ?? (!draft ? (repeated ? `All of them are on the timeline already.` : 'None of the entries could be read.')
        : `${result.title && mode === 'new' ? `“${result.title}”, ` : ''}${count} ready.${already}${problems.length ? ` ${problems.length} will be left out:` : ''}`);
    replyMessage.classList.toggle('error', failed);
    reply.setAttribute('aria-invalid', failed);
    problemList.hidden = !problems.length;
    problemList.replaceChildren(...problems.map(({ title, error }) => {
      const item = document.createElement('li');
      item.textContent = `${title}: ${error}`;
      return item;
    }));
  }

  function render() {
    renderMode();
    renderPrompt();
    renderReply();
  }

  $('#ai-mode').addEventListener('change', (e) => {
    mode = e.target.value;
    render();
  });
  for (const input of [topic, focus]) input.addEventListener('input', renderPrompt);
  for (const input of [size, perspectiveSize, newRegions]) input.addEventListener('change', renderPrompt);
  reply.addEventListener('input', renderReply);

  $('#ai-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prompt.value);
      copied.textContent = 'Copied. Paste it into your chatbot.';
    } catch {
      // Not allowed, or not a secure page: leave it selected to copy by hand.
      $('#ai-prompt-details').open = true;
      prompt.focus();
      prompt.select();
      copied.textContent = 'Couldn’t copy it for you. Copy the selected text below.';
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!draft) return;
    if (mode === 'perspective') onAdd(draft);
    else if (onCreate(draft) === false) return;
    dialog.close();
    form.reset();
    $('#ai-prompt-details').open = false;
    render();
  });
  // Closing keeps what was typed, so people can go to their chatbot and back.
  $('#ai-cancel').addEventListener('click', () => dialog.close());

  return {
    show(next) {
      if (typeof next === 'string') mode = next;
      render();
      dialog.showModal();
    },
  };
}

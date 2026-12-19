import { buildPrompt, parseReply } from './ai.js';

/**
 * The "Create with AI" dialog: describe a topic, copy a prompt into any
 * chatbot, paste the reply back.
 *
 *   onCreate(draft)  open the draft from parseReply(). Returns false if the
 *                    user chose to stay with what they had.
 */
export function createAiDialog(dialog, { onCreate }) {
  const $ = (selector) => dialog.querySelector(selector);
  const form = $('form');
  const topic = $('#ai-topic');
  const size = $('#ai-size');
  const prompt = $('#ai-prompt');
  const copied = $('#ai-copy-status');
  const reply = $('#ai-reply');
  const replyMessage = $('#ai-reply-message');
  const problemList = $('#ai-problems');
  const open = $('#ai-open');
  let draft = null;

  function renderPrompt() {
    const ready = !!topic.value.trim();
    prompt.value = ready ? buildPrompt({ topic: topic.value, size: size.value }) : '';
    $('#ai-copy').disabled = !ready;
    $('#ai-prompt-details').hidden = !ready;
    copied.textContent = '';
  }

  function renderReply() {
    const result = reply.value.trim() ? parseReply(reply.value) : null;
    const { entries = [], problems = [] } = result ?? {};
    draft = entries.length ? result : null;
    open.disabled = !draft;
    const failed = !!result && !draft;
    const count = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
    replyMessage.textContent = !result ? ''
      : result.error ?? (!draft ? 'None of the entries could be read.'
        : `${result.title ? `“${result.title}”, ` : ''}${count} ready.${problems.length ? ` ${problems.length} will be left out:` : ''}`);
    replyMessage.classList.toggle('error', failed);
    reply.setAttribute('aria-invalid', failed);
    problemList.hidden = !problems.length;
    problemList.replaceChildren(...problems.map(({ title, error }) => {
      const item = document.createElement('li');
      item.textContent = `${title}: ${error}`;
      return item;
    }));
  }

  topic.addEventListener('input', renderPrompt);
  size.addEventListener('change', renderPrompt);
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
    if (!draft || onCreate(draft) === false) return;
    dialog.close();
    form.reset();
    $('#ai-prompt-details').open = false;
    renderPrompt();
    renderReply();
  });
  // Closing keeps what was typed, so people can go to their chatbot and back.
  $('#ai-cancel').addEventListener('click', () => dialog.close());

  return {
    show() {
      renderPrompt();
      renderReply();
      dialog.showModal();
    },
  };
}

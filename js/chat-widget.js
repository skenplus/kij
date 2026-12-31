/* ========================================
   KIJ Platform — Chat Widget
   Assistant IA propulsé par Claude (Anthropic)
   ======================================== */

(function () {
  'use strict';

  const API_BASE_URL = window.KIJ_CHAT_API_URL || 'https://kij-chat-server.onrender.com';
  const MAX_HISTORY = 12;

  /* ---- Inject styles ---- */
  const style = document.createElement('style');
  style.textContent = `
    #kij-chat-toggle {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9999;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: #1d4ed8;
      color: #fff;
      border: none;
      font-size: 1.5rem;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(0,0,0,0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.2s, transform 0.15s;
    }
    #kij-chat-toggle:hover { background: #1e40af; transform: translateX(-50%) scale(1.07); }

    #kij-chat-panel {
      position: fixed;
      bottom: 90px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9998;
      width: min(380px, calc(100vw - 32px));
      height: min(520px, calc(100vh - 120px));
      background: #0f172a;
      border-radius: 16px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.5);
      display: none;
      flex-direction: column;
      overflow: hidden;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 0.95rem;
    }
    #kij-chat-panel.open { display: flex; }

    .kij-chat-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 16px;
      background: #1d4ed8;
      color: #fff;
      font-weight: 700;
      font-size: 1rem;
      flex-shrink: 0;
    }
    .kij-chat-close {
      background: none;
      border: none;
      color: #fff;
      font-size: 1.3rem;
      cursor: pointer;
      padding: 0 4px;
      line-height: 1;
      opacity: 0.85;
    }
    .kij-chat-close:hover { opacity: 1; }

    .kij-chat-messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      scrollbar-width: thin;
      scrollbar-color: #334155 transparent;
    }
    .kij-chat-messages::-webkit-scrollbar { width: 5px; }
    .kij-chat-messages::-webkit-scrollbar-thumb { background: #334155; border-radius: 4px; }

    .kij-chat-bubble {
      max-width: 88%;
      padding: 10px 14px;
      border-radius: 14px;
      line-height: 1.55;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 0.9rem;
    }
    .kij-chat-bubble--user {
      background: #1d4ed8;
      color: #fff;
      align-self: flex-end;
      border-bottom-right-radius: 4px;
    }
    .kij-chat-bubble--assistant {
      background: #1e293b;
      color: #e2e8f0;
      align-self: flex-start;
      border-bottom-left-radius: 4px;
    }
    .kij-chat-bubble--assistant strong { color: #93c5fd; }
    .kij-chat-bubble--assistant em { color: #cbd5e1; font-style: italic; }
    .kij-chat-bubble--assistant hr { border: none; border-top: 1px solid #334155; margin: 8px 0; }
    .kij-chat-bubble--assistant ul { margin: 4px 0 4px 16px; padding: 0; }
    .kij-chat-bubble--assistant li { margin: 2px 0; }

    .kij-chat-form {
      display: flex;
      gap: 8px;
      padding: 12px;
      background: #1e293b;
      flex-shrink: 0;
      border-top: 1px solid #334155;
    }
    .kij-chat-input {
      flex: 1;
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 10px;
      padding: 10px 12px;
      color: #f1f5f9;
      font-size: 0.9rem;
      outline: none;
      transition: border-color 0.2s;
    }
    .kij-chat-input::placeholder { color: #64748b; }
    .kij-chat-input:focus { border-color: #1d4ed8; }
    .kij-chat-send {
      background: #1d4ed8;
      color: #fff;
      border: none;
      border-radius: 10px;
      padding: 10px 16px;
      font-weight: 600;
      font-size: 0.9rem;
      cursor: pointer;
      transition: background 0.2s;
      white-space: nowrap;
    }
    .kij-chat-send:hover { background: #1e40af; }
    .kij-chat-send:disabled { background: #334155; cursor: default; }
  `;
  document.head.appendChild(style);

  /* ---- Simple markdown renderer ---- */
  function renderMarkdown(text) {
    const div = document.createElement('div');
    // Escape HTML
    let html = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Block elements
    html = html
      .replace(/^---+$/gm, '<hr>')
      .replace(/^\*\*(.+?)\*\*$/gm, '<strong>$1</strong>')  // full-line bold
      .replace(/^## (.+)$/gm, '<strong>$1</strong>')
      .replace(/^# (.+)$/gm, '<strong>$1</strong>');

    // Inline elements
    html = html
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');

    // Lists
    html = html.replace(/^[-•]\s+(.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>(\n|$))+/g, (m) => '<ul>' + m + '</ul>');

    div.innerHTML = html;
    return div;
  }

  /* ---- Build DOM ---- */
  const toggleBtn = document.createElement('button');
  toggleBtn.id = 'kij-chat-toggle';
  toggleBtn.setAttribute('aria-label', 'Ouvrir l\'assistant');
  toggleBtn.textContent = '💬';

  const panel = document.createElement('div');
  panel.id = 'kij-chat-panel';
  panel.innerHTML = [
    '<div class="kij-chat-header">',
    '  <span>Assistant IA</span>',
    '  <button type="button" class="kij-chat-close" aria-label="Fermer">×</button>',
    '</div>',
    '<div class="kij-chat-messages" role="log" aria-live="polite"></div>',
    '<form class="kij-chat-form">',
    '  <input type="text" class="kij-chat-input" placeholder="Posez votre question…" maxlength="4000" autocomplete="off" />',
    '  <button type="submit" class="kij-chat-send">Envoyer</button>',
    '</form>',
  ].join('');

  document.body.appendChild(toggleBtn);
  document.body.appendChild(panel);

  const history = [];
  let isSending = false;
  const messagesEl = panel.querySelector('.kij-chat-messages');
  const formEl = panel.querySelector('.kij-chat-form');
  const inputEl = panel.querySelector('.kij-chat-input');
  const closeBtn = panel.querySelector('.kij-chat-close');

  function appendMessage(role, text) {
    const bubble = document.createElement('div');
    bubble.className = 'kij-chat-bubble kij-chat-bubble--' + role;
    if (role === 'assistant' && text !== '…') {
      bubble.appendChild(renderMarkdown(text));
    } else {
      bubble.textContent = text;
    }
    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
  }

  function setOpen(open) {
    panel.classList.toggle('open', open);
    toggleBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      if (messagesEl.children.length === 0) {
        appendMessage('assistant', 'Bonjour 👋 Je suis votre assistant. Comment puis-je vous aider ?');
      }
      inputEl.focus();
    }
  }

  toggleBtn.addEventListener('click', () => setOpen(!panel.classList.contains('open')));
  closeBtn.addEventListener('click', () => setOpen(false));

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = inputEl.value.trim();
    if (!text || isSending) return;

    appendMessage('user', text);
    history.push({ role: 'user', content: text });
    if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);

    inputEl.value = '';
    isSending = true;
    inputEl.disabled = true;
    const sendBtn = formEl.querySelector('.kij-chat-send');
    sendBtn.disabled = true;

    const pending = document.createElement('div');
    pending.className = 'kij-chat-bubble kij-chat-bubble--assistant';
    pending.textContent = '…';
    messagesEl.appendChild(pending);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    try {
      const res = await fetch(API_BASE_URL + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
      });
      const data = await res.json();
      const reply = data.reply || 'Désolé, je n\'ai pas pu générer de réponse.';
      pending.innerHTML = '';
      pending.appendChild(renderMarkdown(reply));
      if (res.ok) {
        history.push({ role: 'assistant', content: reply });
      }
    } catch {
      pending.textContent = 'Connexion impossible. Réessayez dans quelques secondes.';
    } finally {
      isSending = false;
      inputEl.disabled = false;
      sendBtn.disabled = false;
      inputEl.focus();
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  });

})();

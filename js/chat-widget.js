/* ========================================
   Phare — Assistant IA humanitaire
   Propulsé par Claude (Anthropic)
   ======================================== */

(function () {
  'use strict';

  const API_BASE_URL = window.KIJ_CHAT_API_URL || 'https://kij-chat-server.onrender.com';
  const MAX_HISTORY = 12;

  /* ---- Styles ---- */
  const style = document.createElement('style');
  style.textContent = `
    /* Bouton flottant */
    #phare-toggle {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9999;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 24px;
      border-radius: 50px;
      background: #1d4ed8;
      color: #fff;
      border: none;
      font-size: 1rem;
      font-weight: 700;
      font-family: system-ui, -apple-system, sans-serif;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(29,78,216,0.5);
      animation: phare-pulse 2.5s infinite;
      white-space: nowrap;
      transition: background 0.2s;
    }
    #phare-toggle:hover {
      background: #1e40af;
      animation: none;
    }
    #phare-toggle .phare-icon { font-size: 1.3rem; }
    #phare-toggle .phare-badge {
      background: #ef4444;
      border-radius: 50px;
      padding: 2px 8px;
      font-size: 0.75rem;
      font-weight: 800;
      letter-spacing: 0.03em;
    }

    @keyframes phare-pulse {
      0%, 100% { box-shadow: 0 4px 20px rgba(29,78,216,0.5); }
      50%       { box-shadow: 0 4px 32px rgba(29,78,216,0.85), 0 0 0 10px rgba(29,78,216,0.1); }
    }

    /* Panel */
    #phare-panel {
      position: fixed;
      bottom: 90px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9998;
      width: min(420px, calc(100vw - 24px));
      height: min(460px, calc(100vh - 180px));
      background: #0f172a;
      border-radius: 20px;
      box-shadow: 0 12px 48px rgba(0,0,0,0.6);
      display: none;
      flex-direction: column;
      overflow: hidden;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 0.95rem;
    }
    #phare-panel.open { display: flex; }

    .phare-header {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 18px;
      background: linear-gradient(135deg, #1d4ed8, #1e40af);
      color: #fff;
      flex-shrink: 0;
    }
    .phare-header-icon { font-size: 1.3rem; }
    .phare-header-title {
      flex: 1;
      font-weight: 700;
      font-size: 1rem;
    }
    .phare-header-sub {
      font-size: 0.75rem;
      opacity: 0.8;
      font-weight: 400;
      display: block;
    }
    .phare-close {
      background: rgba(255,255,255,0.15);
      border: none;
      color: #fff;
      font-size: 1.1rem;
      cursor: pointer;
      padding: 6px 10px;
      border-radius: 8px;
      line-height: 1;
    }
    .phare-close:hover { background: rgba(255,255,255,0.3); }

    .phare-messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      scrollbar-width: thin;
      scrollbar-color: #334155 transparent;
    }
    .phare-messages::-webkit-scrollbar { width: 4px; }
    .phare-messages::-webkit-scrollbar-thumb { background: #334155; border-radius: 4px; }

    .phare-bubble {
      max-width: 90%;
      padding: 10px 14px;
      border-radius: 16px;
      line-height: 1.6;
      word-break: break-word;
      font-size: 0.88rem;
    }
    .phare-bubble--user {
      background: #1d4ed8;
      color: #fff;
      align-self: flex-end;
      border-bottom-right-radius: 4px;
    }
    .phare-bubble--assistant {
      background: #1e293b;
      color: #e2e8f0;
      align-self: flex-start;
      border-bottom-left-radius: 4px;
    }
    .phare-bubble--assistant strong { color: #93c5fd; font-weight: 700; }
    .phare-bubble--assistant em { color: #cbd5e1; font-style: italic; }
    .phare-bubble--assistant hr {
      border: none;
      border-top: 1px solid #334155;
      margin: 8px 0;
    }
    .phare-bubble--assistant ul {
      margin: 6px 0 6px 18px;
      padding: 0;
      list-style-type: disc;
    }
    .phare-bubble--assistant li { margin: 3px 0; color: #e2e8f0; }

    .phare-form {
      display: flex;
      gap: 8px;
      padding: 12px 14px;
      background: #1e293b;
      flex-shrink: 0;
      border-top: 1px solid #334155;
    }
    .phare-input {
      flex: 1;
      background: #0f172a;
      border: 1.5px solid #334155;
      border-radius: 12px;
      padding: 10px 14px;
      color: #f1f5f9;
      font-size: 0.88rem;
      outline: none;
      transition: border-color 0.2s;
      font-family: inherit;
    }
    .phare-input::placeholder { color: #64748b; }
    .phare-input:focus { border-color: #1d4ed8; }
    .phare-send {
      background: #1d4ed8;
      color: #fff;
      border: none;
      border-radius: 12px;
      padding: 10px 18px;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
      transition: background 0.2s;
      font-family: inherit;
      flex-shrink: 0;
    }
    .phare-send:hover:not(:disabled) { background: #1e40af; }
    .phare-send:disabled { background: #334155; cursor: default; }
  `;
  document.head.appendChild(style);

  /* ---- Markdown renderer ---- */
  function renderMarkdown(text) {
    const wrap = document.createElement('div');
    let html = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    html = html
      .replace(/^---+$/gm, '<hr>')
      .replace(/^#{1,3} (.+)$/gm, '<strong>$1</strong>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');

    const lines = html.split('\n');
    const out = [];
    let inList = false;
    for (const line of lines) {
      if (/^[-•]\s+/.test(line)) {
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push('<li>' + line.replace(/^[-•]\s+/, '') + '</li>');
      } else {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push(line);
      }
    }
    if (inList) out.push('</ul>');
    wrap.innerHTML = out.join('\n');
    return wrap;
  }

  /* ---- Build DOM ---- */
  const toggleBtn = document.createElement('button');
  toggleBtn.id = 'phare-toggle';
  toggleBtn.setAttribute('aria-label', "Ouvrir l'assistant Phare");
  toggleBtn.innerHTML = `
    <span class="phare-icon">💬</span>
    <span class="phare-label">Besoin d'aide ?</span>
    <span class="phare-badge">IA</span>
  `;

  const panel = document.createElement('div');
  panel.id = 'phare-panel';
  panel.innerHTML = `
    <div class="phare-header">
      <span class="phare-header-icon">🔦</span>
      <div class="phare-header-title">
        Phare
        <span class="phare-header-sub">Assistant humanitaire IA — 24h/24</span>
      </div>
      <button type="button" class="phare-close" aria-label="Fermer">✕</button>
    </div>
    <div class="phare-messages" role="log" aria-live="polite"></div>
    <form class="phare-form">
      <input type="text" class="phare-input" placeholder="Décrivez votre situation…" maxlength="4000" autocomplete="off" />
      <button type="submit" class="phare-send">Envoyer</button>
    </form>
  `;

  document.body.appendChild(toggleBtn);
  document.body.appendChild(panel);

  const history = [];
  let isSending = false;
  const messagesEl = panel.querySelector('.phare-messages');
  const formEl = panel.querySelector('.phare-form');
  const inputEl = panel.querySelector('.phare-input');
  const closeBtn = panel.querySelector('.phare-close');
  const sendBtn = panel.querySelector('.phare-send');

  function appendMessage(role, text, asMarkdown) {
    const bubble = document.createElement('div');
    bubble.className = 'phare-bubble phare-bubble--' + role;
    if (asMarkdown && role === 'assistant') {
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
        appendMessage('assistant',
          'Bonjour 👋 Je suis **Phare**, votre assistant IA humanitaire, disponible 24h/24.\n\nDécrivez votre situation (hébergement, emploi, démarches, santé…) et je vous guide vers les ressources et les droits qui vous correspondent.',
          true);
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

    appendMessage('user', text, false);
    history.push({ role: 'user', content: text });
    if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);

    inputEl.value = '';
    isSending = true;
    inputEl.disabled = true;
    sendBtn.disabled = true;

    const pending = document.createElement('div');
    pending.className = 'phare-bubble phare-bubble--assistant';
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
      const reply = data.reply || "Désolé, je n'ai pas pu générer de réponse.";
      pending.innerHTML = '';
      pending.appendChild(renderMarkdown(reply));
      if (res.ok) history.push({ role: 'assistant', content: reply });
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

/**
 * Cram Web Assistant Widget
 * Embed on any website with:
 *   <script src="https://your-domain.com/widget.js" data-business-id="123"></script>
 *
 * It talks to the ONE visitor chat (server/samChat.ts, POST /api/sam/:businessId/chat; G3.14a): the same agent, prompt
 * rules and kept conversation as the Live Page's chat. The old single-call webAssistant.chat is deleted.
 */
(function () {
  "use strict";

  const script = document.currentScript || (function () {
    const scripts = document.getElementsByTagName("script");
    return scripts[scripts.length - 1];
  })();

  const businessId = parseInt(script.getAttribute("data-business-id") || "0", 10);
  const apiBase = script.src.replace("/widget.js", "");

  if (!businessId) {
    console.warn("[Cram] Missing data-business-id attribute on widget script tag.");
    return;
  }

  // ── Styles ──────────────────────────────────────────────────────────────────
  const style = document.createElement("style");
  style.textContent = `
    #jh-widget-btn {
      position: fixed; bottom: 24px; right: 24px; z-index: 99999;
      width: 56px; height: 56px; border-radius: 50%;
      background: #2563eb; color: #fff; border: none; cursor: pointer;
      box-shadow: 0 4px 20px rgba(37,99,235,0.4);
      display: flex; align-items: center; justify-content: center;
      font-size: 22px; transition: transform 0.2s cubic-bezier(0.23,1,0.32,1);
    }
    #jh-widget-btn:hover { transform: scale(1.08); }
    #jh-widget-btn:active { transform: scale(0.95); }
    #jh-widget-panel {
      position: fixed; bottom: 92px; right: 24px; z-index: 99998;
      width: 340px; max-height: 480px;
      background: #0f1117; border: 1px solid #1e2330; border-radius: 16px;
      box-shadow: 0 8px 40px rgba(0,0,0,0.5);
      display: flex; flex-direction: column; overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      transform: scale(0.95) translateY(8px); opacity: 0;
      transition: transform 0.2s cubic-bezier(0.23,1,0.32,1), opacity 0.2s ease;
      pointer-events: none;
    }
    #jh-widget-panel.jh-open {
      transform: scale(1) translateY(0); opacity: 1; pointer-events: all;
    }
    #jh-widget-header {
      padding: 14px 16px; border-bottom: 1px solid #1e2330;
      display: flex; align-items: center; gap: 10px;
    }
    #jh-widget-header .jh-avatar {
      width: 32px; height: 32px; border-radius: 50%;
      background: #2563eb; display: flex; align-items: center; justify-content: center;
      font-size: 14px; color: #fff; flex-shrink: 0;
    }
    #jh-widget-header .jh-title { font-size: 14px; font-weight: 600; color: #f1f5f9; }
    #jh-widget-header .jh-subtitle { font-size: 11px; color: #64748b; }
    #jh-widget-messages {
      flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px;
      min-height: 200px;
    }
    .jh-msg {
      max-width: 85%; padding: 8px 12px; border-radius: 12px; font-size: 13px; line-height: 1.5;
    }
    .jh-msg.jh-bot { background: #1e2330; color: #cbd5e1; align-self: flex-start; border-bottom-left-radius: 4px; }
    .jh-msg.jh-user { background: #2563eb; color: #fff; align-self: flex-end; border-bottom-right-radius: 4px; }
    .jh-msg.jh-typing { color: #64748b; font-style: italic; }
    #jh-lead-form { padding: 12px; border-top: 1px solid #1e2330; }
    #jh-lead-form input {
      width: 100%; padding: 7px 10px; border-radius: 8px; border: 1px solid #1e2330;
      background: #1a1f2e; color: #f1f5f9; font-size: 12px; margin-bottom: 6px;
      box-sizing: border-box; outline: none;
    }
    #jh-lead-form input:focus { border-color: #2563eb; }
    #jh-lead-form button {
      width: 100%; padding: 8px; border-radius: 8px; background: #2563eb;
      color: #fff; border: none; font-size: 13px; font-weight: 500; cursor: pointer;
    }
    #jh-widget-input-row {
      padding: 10px 12px; border-top: 1px solid #1e2330; display: flex; gap: 8px;
    }
    #jh-widget-input {
      flex: 1; padding: 8px 12px; border-radius: 8px; border: 1px solid #1e2330;
      background: #1a1f2e; color: #f1f5f9; font-size: 13px; outline: none;
    }
    #jh-widget-input:focus { border-color: #2563eb; }
    #jh-widget-send {
      padding: 8px 14px; border-radius: 8px; background: #2563eb;
      color: #fff; border: none; font-size: 13px; cursor: pointer; flex-shrink: 0;
    }
    #jh-widget-send:disabled { opacity: 0.5; cursor: not-allowed; }
    #jh-powered { text-align: center; padding: 6px; font-size: 10px; color: #334155; }
    #jh-powered a { color: #334155; text-decoration: none; }
    #jh-powered a:hover { color: #64748b; }
  `;
  document.head.appendChild(style);

  // ── HTML ─────────────────────────────────────────────────────────────────────
  const btn = document.createElement("button");
  btn.id = "jh-widget-btn";
  btn.setAttribute("aria-label", "Open chat");
  btn.innerHTML = "💬";

  const panel = document.createElement("div");
  panel.id = "jh-widget-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Chat with us");
  panel.innerHTML = `
    <div id="jh-widget-header">
      <div class="jh-avatar">⚡</div>
      <div><div class="jh-title">AI Assistant</div><div class="jh-subtitle">Powered by Cram</div></div>
    </div>
    <div id="jh-widget-messages">
      <div class="jh-msg jh-bot">Hi there! 👋 How can I help you today?</div>
    </div>
    <div id="jh-lead-form" style="display:none">
      <input id="jh-visitor-name" type="text" placeholder="Your name (optional)" />
      <input id="jh-visitor-email" type="email" placeholder="Your email (to receive a follow-up)" />
      <button id="jh-lead-submit">Start chatting →</button>
    </div>
    <div id="jh-widget-input-row">
      <input id="jh-widget-input" type="text" placeholder="Ask a question..." autocomplete="off" />
      <button id="jh-widget-send">Send</button>
    </div>
    <div id="jh-powered"><a href="https://example.com" target="_blank" rel="noopener">Powered by Cram</a></div>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(panel);

  // ── State ────────────────────────────────────────────────────────────────────
  let isOpen = false;
  let isLoading = false;
  let visitorName = "";
  let visitorEmail = "";
  let hasShownLeadForm = false;
  let messageCount = 0;

  // This visitor's own random key, so the conversation is kept and reaches the owner (samChat.ts visitorKey).
  function newKey() {
    const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let k = "";
    for (let i = 0; i < 24; i++) k += abc.charAt(Math.floor(Math.random() * abc.length));
    return k;
  }
  let visitorKey = "";
  try { visitorKey = window.localStorage.getItem("oj-visitor-" + businessId) || ""; } catch (e) { visitorKey = ""; }
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(visitorKey)) {
    visitorKey = newKey();
    try { window.localStorage.setItem("oj-visitor-" + businessId, visitorKey); } catch (e) { /* kept for this page only */ }
  }

  const messagesEl = document.getElementById("jh-widget-messages");
  const inputEl = document.getElementById("jh-widget-input");
  const sendBtn = document.getElementById("jh-widget-send");
  const leadForm = document.getElementById("jh-lead-form");
  const leadSubmit = document.getElementById("jh-lead-submit");

  // ── Toggle ───────────────────────────────────────────────────────────────────
  btn.addEventListener("click", function () {
    isOpen = !isOpen;
    panel.classList.toggle("jh-open", isOpen);
    btn.innerHTML = isOpen ? "✕" : "💬";
    btn.setAttribute("aria-label", isOpen ? "Close chat" : "Open chat");
    if (isOpen && inputEl) inputEl.focus();
  });

  // ── Lead form ────────────────────────────────────────────────────────────────
  if (leadSubmit) {
    leadSubmit.addEventListener("click", function () {
      const nameEl = document.getElementById("jh-visitor-name");
      const emailEl = document.getElementById("jh-visitor-email");
      visitorName = (nameEl && nameEl.value.trim()) || "";
      visitorEmail = (emailEl && emailEl.value.trim()) || "";
      if (leadForm) leadForm.style.display = "none";
      // What the visitor typed in the form is sent as their own message, so the agent files them as a contact.
      const given = [visitorName ? "My name is " + visitorName + "." : "", visitorEmail ? "My email is " + visitorEmail + "." : ""].filter(Boolean).join(" ");
      if (given && inputEl) { inputEl.value = given; sendMessage(); }
      else if (inputEl) inputEl.focus();
    });
  }

  // ── Send message ─────────────────────────────────────────────────────────────
  function addMessage(text, type) {
    const msg = document.createElement("div");
    msg.className = "jh-msg jh-" + type;
    msg.textContent = text;
    if (messagesEl) {
      messagesEl.appendChild(msg);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
    return msg;
  }

  async function sendMessage() {
    if (!inputEl || !inputEl.value.trim() || isLoading) return;
    const text = inputEl.value.trim();
    inputEl.value = "";
    addMessage(text, "user");
    messageCount++;

    // Show lead form after 2nd message if not yet shown
    if (messageCount === 2 && !hasShownLeadForm && leadForm) {
      hasShownLeadForm = true;
      leadForm.style.display = "block";
    }

    isLoading = true;
    if (sendBtn) sendBtn.disabled = true;
    const typingMsg = addMessage("Typing...", "bot jh-typing");

    try {
      const res = await fetch(apiBase + "/api/sam/" + businessId + "/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The conversation is kept on the server under this visitor's key; only the new message is sent.
        body: JSON.stringify({ visitorKey: visitorKey, messages: [{ role: "user", content: text }] }),
      });
      const data = await res.json();
      const reply = data && data.reply;
      if (typingMsg && messagesEl) messagesEl.removeChild(typingMsg);
      if (reply) addMessage(reply, "bot");
    } catch (e) {
      if (typingMsg && messagesEl) messagesEl.removeChild(typingMsg);
    } finally {
      isLoading = false;
      if (sendBtn) sendBtn.disabled = false;
      if (inputEl) inputEl.focus();
    }
  }

  if (sendBtn) sendBtn.addEventListener("click", sendMessage);
  if (inputEl) {
    inputEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") sendMessage();
    });
  }
})();

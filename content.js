(() => {
  "use strict";

  const LOAD_GUARD = "__WWE_CONTENT_SCRIPT_LOADED__";
  const EXTENSION_NAME = "WhatsApp Web Encrypt";
  const MARKER = "\u2063\u2063WWE1:";
  const DISPLAY_ATTR = "data-wwe-decrypted";
  const CIPHER_ATTR = "data-wwe-ciphertext";
  const FAILED_ATTR = "data-wwe-decrypt-failed";
  const ENCRYPTED_BUBBLE_ATTR = "data-wwe-encrypted-bubble";
  const TOGGLE_ID = "wwe-chat-toggle";
  const STYLE_ID = "wwe-style";
  const CHAT_STATE_PREFIX = "wwe-chat-enabled:";
  const DECRYPT_STATE_PREFIX = "wwe-chat-decrypt-enabled:";
  const CHAT_SECRET_PREFIX = "wwe-chat-secret:";

  // Shared text-only fallback. Keep the legacy value for compatibility; it is not private.
  const DEFAULT_KEY = "replace-me-with-a-real-shared-secret-before-using";
  const KEY_SALT = "web-whatsapp-encrypt-static-salt-v1";

  if (window[LOAD_GUARD]) return;
  window[LOAD_GUARD] = true;

  const keyPromises = new Map();
  let sendInProgress = false;
  let syntheticSendTarget = null;
  let observer = null;
  let toggleHost = null;
  let currentChatStorageId = null;

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function log(...args) {
    console.info(`[${EXTENSION_NAME}]`, ...args);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getKey(secret) {
    const normalizedSecret = secret || DEFAULT_KEY;
    if (!keyPromises.has(normalizedSecret)) {
      keyPromises.set(
        normalizedSecret,
        crypto.subtle
        .importKey("raw", encoder.encode(normalizedSecret), "PBKDF2", false, ["deriveKey"])
        .then((baseKey) =>
          crypto.subtle.deriveKey(
            {
              name: "PBKDF2",
              salt: encoder.encode(KEY_SALT),
              iterations: 150000,
              hash: "SHA-256"
            },
            baseKey,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
          )
        )
      );
    }

    return keyPromises.get(normalizedSecret);
  }

  function bytesToBase64Url(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function base64UrlToBytes(value) {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  async function encryptText(plainText, secret) {
    if (!secret) throw new Error("No text encryption key is available.");
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await getKey(secret);
    const encrypted = new Uint8Array(
      await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(plainText))
    );
    const packed = new Uint8Array(iv.length + encrypted.length);
    packed.set(iv, 0);
    packed.set(encrypted, iv.length);
    return `${MARKER}${bytesToBase64Url(packed)}`;
  }

  async function decryptText(markedText) {
    const payload = markedText.slice(MARKER.length).split(MARKER)[0].trim();
    const packed = base64UrlToBytes(payload);
    if (packed.length <= 12) throw new Error("Encrypted payload is too short.");

    const iv = packed.slice(0, 12);
    const ciphertext = packed.slice(12);
    const key = await getKey(getCurrentChatSecret());
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return decoder.decode(decrypted);
  }

  function isMarked(text) {
    return typeof text === "string" && text.startsWith(MARKER);
  }

  function normalizeText(text) {
    return (text || "").replace(/\r/g, "").replace(/\n$/, "");
  }

  function isVisible(element) {
    if (!element || !(element instanceof Element)) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getNodeText(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
    if (!(node instanceof Element)) return "";
    if (node.tagName === "BR") return "\n";
    if (node.tagName === "IMG") return node.getAttribute("alt") || node.getAttribute("aria-label") || "";

    const plainText = node.getAttribute("data-plain-text");
    if (plainText) return plainText;

    let text = "";
    for (const child of node.childNodes) text += getNodeText(child);
    return text;
  }

  function getComposer() {
    const candidates = [
      ...document.querySelectorAll('footer div[contenteditable="true"][role="textbox"]'),
      ...document.querySelectorAll('footer div[contenteditable="true"]')
    ];
    return candidates.reverse().find(isVisible) || null;
  }

  function getComposerText(composer) {
    return normalizeText(composer ? getNodeText(composer) : "");
  }

  function selectComposerContents(composer) {
    composer.focus();
    const range = document.createRange();
    range.selectNodeContents(composer);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function dispatchComposerInput(composer, inputType, data = null) {
    composer.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType,
        data
      })
    );
  }

  function dispatchComposerBeforeInput(composer, inputType, data = null) {
    composer.dispatchEvent(
      new InputEvent("beforeinput", {
        bubbles: true,
        cancelable: true,
        inputType,
        data
      })
    );
  }

  async function waitForComposerText(composer, expectedText, timeoutMs = 700) {
    const startedAt = performance.now();
    while (performance.now() - startedAt < timeoutMs) {
      if (getComposerText(composer) === expectedText) return true;
      await sleep(25);
    }
    return getComposerText(composer) === expectedText;
  }

  async function clearComposer(composer) {
    composer.focus();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      selectComposerContents(composer);
      dispatchComposerBeforeInput(composer, "deleteContentBackward");
      document.execCommand("delete", false);
      if (!getComposerText(composer)) return true;
      await sleep(40);
    }

    composer.replaceChildren();
    dispatchComposerInput(composer, "deleteContentBackward");
    await sleep(80);
    return !getComposerText(composer);
  }

  function pastePlainText(composer, text) {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: data
    });
    return composer.dispatchEvent(pasteEvent);
  }

  async function setComposerText(composer, text) {
    await clearComposer(composer);

    composer.focus();
    selectComposerContents(composer);

    try {
      pastePlainText(composer, text);
      if (await waitForComposerText(composer, text, 350)) return true;
    } catch (error) {
      console.warn("Synthetic paste unavailable; trying composer insertion fallback", error);
    }

    await clearComposer(composer);
    selectComposerContents(composer);
    dispatchComposerBeforeInput(composer, "insertText", text);
    const inserted = document.execCommand("insertText", false, text);
    if (inserted && (await waitForComposerText(composer, text, 400))) return true;

    await clearComposer(composer);
    composer.innerHTML = `<p>${text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)}</p>`;
    dispatchComposerInput(composer, "insertFromPaste");
    return waitForComposerText(composer, text, 400);
  }

  function findSendButton() {
    const footer = document.querySelector("footer");
    if (!footer) return null;

    const icon = footer.querySelector('[data-icon="send"], [data-testid="send"], span[aria-label="Send"]');
    const iconButton = icon?.closest('button, div[role="button"]');
    if (iconButton && isVisible(iconButton)) return iconButton;

    const labelled = [...footer.querySelectorAll('button[aria-label], div[role="button"][aria-label]')].find((button) =>
      /send/i.test(button.getAttribute("aria-label") || "")
    );
    return labelled && isVisible(labelled) ? labelled : null;
  }

  function isSendButton(element) {
    if (!(element instanceof Element)) return false;
    const button = element.closest('button, div[role="button"]');
    if (!button || !document.querySelector("footer")?.contains(button)) return false;

    const label = button.getAttribute("aria-label") || "";
    return /send/i.test(label) || Boolean(button.querySelector('[data-icon="send"], [data-testid="send"]'));
  }

  function dismissUrlPreview() {
    const footer = document.querySelector("footer");
    if (!footer) return;

    const closeButton = [...footer.querySelectorAll('button, div[role="button"]')].find((button) => {
      if (!isVisible(button) || isSendButton(button)) return false;
      const label = button.getAttribute("aria-label") || button.getAttribute("title") || "";
      return /close|dismiss|remove|cancel/i.test(label) || Boolean(button.querySelector('[data-icon*="x"], [data-icon*="close"]'));
    });

    closeButton?.click();
  }

  function findChatTitle() {
    const titleElement = document.querySelector('header [title], header span[dir="auto"], header h1, header h2');
    const title = titleElement?.getAttribute?.("title") || titleElement?.textContent || "";
    return title.trim();
  }

  function getChatStorageId() {
    return findChatTitle() || location.pathname || "unknown-chat";
  }

  function isEncryptionEnabledForCurrentChat() {
    return localStorage.getItem(`${CHAT_STATE_PREFIX}${getChatStorageId()}`) === "true";
  }

  function setEncryptionEnabledForCurrentChat(enabled) {
    localStorage.setItem(`${CHAT_STATE_PREFIX}${getChatStorageId()}`, enabled ? "true" : "false");
  }

  function isDecryptionEnabledForCurrentChat() {
    return localStorage.getItem(`${DECRYPT_STATE_PREFIX}${getChatStorageId()}`) === "true";
  }

  function setDecryptionEnabledForCurrentChat(enabled) {
    localStorage.setItem(`${DECRYPT_STATE_PREFIX}${getChatStorageId()}`, enabled ? "true" : "false");
  }

  function getCurrentChatSecret() {
    return localStorage.getItem(`${CHAT_SECRET_PREFIX}${getChatStorageId()}`) || DEFAULT_KEY;
  }

  function setCurrentChatSecret(secret) {
    const trimmedSecret = secret.trim();
    const key = `${CHAT_SECRET_PREFIX}${getChatStorageId()}`;
    if (trimmedSecret && trimmedSecret !== DEFAULT_KEY) {
      localStorage.setItem(key, trimmedSecret);
    } else {
      localStorage.removeItem(key);
    }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${TOGGLE_ID} {
        align-items: center;
        background: rgba(224, 244, 255, 0.96);
        border: 1px solid rgba(54, 151, 216, 0.48);
        border-radius: 8px;
        color: #0b4f79;
        display: inline-flex;
        flex-wrap: wrap;
        font: 600 12px/1 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        gap: 8px;
        margin: 0 6px;
        max-width: min(520px, 45vw);
        padding: 6px 8px;
        user-select: none;
      }

      #${TOGGLE_ID} label {
        align-items: center;
        display: inline-flex;
        gap: 4px;
        white-space: nowrap;
      }

      #${TOGGLE_ID} input[type="checkbox"] {
        accent-color: #178bd0;
        height: 14px;
        margin: 0;
        width: 14px;
      }

      #${TOGGLE_ID} input[type="password"] {
        background: #ffffff;
        border: 1px solid rgba(54, 151, 216, 0.38);
        border-radius: 6px;
        color: #143044;
        font: 500 12px/1.2 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        min-width: 150px;
        outline: none;
        padding: 5px 7px;
        width: 220px;
      }

      #${TOGGLE_ID} input[type="password"]:focus {
        border-color: rgba(23, 139, 208, 0.9);
        box-shadow: 0 0 0 2px rgba(23, 139, 208, 0.16);
      }

      #${TOGGLE_ID} [data-wwe-control="default-key-warning"] {
        background: #fff0c2;
        border-radius: 4px;
        color: #614300;
        padding: 4px;
      }

      [${ENCRYPTED_BUBBLE_ATTR}="true"] {
        outline: 2px solid rgba(54, 151, 216, 0.62) !important;
        outline-offset: 2px !important;
        box-shadow: 0 0 0 1px rgba(54, 151, 216, 0.18) inset !important;
      }
    `;
    document.documentElement.appendChild(style);
  }

  function updateToggleState() {
    if (!toggleHost) return;
    const encryptCheckbox = toggleHost.querySelector('[data-wwe-control="encrypt"]');
    const decryptCheckbox = toggleHost.querySelector('[data-wwe-control="decrypt"]');
    const secretInput = toggleHost.querySelector('[data-wwe-control="secret"]');
    const defaultKeyWarning = toggleHost.querySelector('[data-wwe-control="default-key-warning"]');
    const secret = getCurrentChatSecret();
    const usingDefault = secret === DEFAULT_KEY;
    encryptCheckbox.checked = isEncryptionEnabledForCurrentChat();
    decryptCheckbox.checked = isDecryptionEnabledForCurrentChat();
    defaultKeyWarning.hidden = !usingDefault;
    if (document.activeElement !== secretInput) {
      secretInput.value = usingDefault ? "" : secret;
    }
  }

  function ensureToggle() {
    injectStyles();

    const footer = document.querySelector("footer");
    const composer = getComposer();
    if (!footer || !composer) return;

    const chatStorageId = getChatStorageId();
    const chatChanged = currentChatStorageId !== chatStorageId;
    currentChatStorageId = chatStorageId;

    const targetParent = composer.closest('div[role="textbox"]')?.parentElement?.parentElement || footer;

    if (!toggleHost || !document.body.contains(toggleHost)) {
      toggleHost = document.createElement("div");
      toggleHost.id = TOGGLE_ID;
      toggleHost.title = "WhatsApp encryption controls for this chat";
      toggleHost.innerHTML = `
        <label title="Encrypt outgoing messages in this chat">
          <input data-wwe-control="encrypt" type="checkbox" aria-label="Encrypt this chat">
          <span>Encrypt</span>
        </label>
        <label title="Show decrypted text for encrypted messages in this chat">
          <input data-wwe-control="decrypt" type="checkbox" aria-label="Decrypt this chat">
          <span>Decrypt</span>
        </label>
        <input data-wwe-control="secret" type="password" aria-label="Custom encryption key for this chat" placeholder="Custom shared key (optional)" autocomplete="off">
        <span data-wwe-control="default-key-warning" title="When Encrypt is enabled, a blank key uses the same built-in key on every installation.">Public default key — not private</span>
      `;
      toggleHost.addEventListener("click", (event) => event.stopPropagation());
      toggleHost.addEventListener("keydown", (event) => event.stopPropagation());
      toggleHost.querySelector('[data-wwe-control="encrypt"]').addEventListener("change", (event) => {
        setEncryptionEnabledForCurrentChat(event.target.checked);
      });
      toggleHost.querySelector('[data-wwe-control="decrypt"]').addEventListener("change", (event) => {
        setDecryptionEnabledForCurrentChat(event.target.checked);
        syncEncryptedMessages(document);
      });
      const secretInput = toggleHost.querySelector('[data-wwe-control="secret"]');
      let editingChat;
      secretInput.addEventListener("focus", () => { editingChat = getChatStorageId(); });
      secretInput.addEventListener("change", () => {
        if (editingChat !== getChatStorageId()) return;
        setCurrentChatSecret(secretInput.value);
        updateToggleState();
        syncEncryptedMessages(document);
      });
    }

    if (toggleHost.parentElement !== targetParent) {
      targetParent.insertBefore(toggleHost, targetParent.firstChild);
    }

    updateToggleState();
    if (chatChanged) syncEncryptedMessages(document);
  }

  function markEncryptedBubble(element) {
    const bubble = element.closest("div.copyable-text, div[role='row'], div.message-in, div.message-out") || element;
    bubble.setAttribute(ENCRYPTED_BUBBLE_ATTR, "true");
  }

  function markRecentlySentEncryptedBubble() {
    setTimeout(() => {
      for (const element of getDecryptableTextElements(document).slice(-5)) {
        markEncryptedBubble(element);
      }
    }, 500);
  }

  async function encryptComposerAndSend(preferredButton = null) {
    if (sendInProgress) return;

    const composer = getComposer();
    const text = getComposerText(composer);
    if (!composer || !text.trim()) return;
    if (!isEncryptionEnabledForCurrentChat() && !isMarked(text)) return;

    const chat = getChatStorageId();
    const secret = getCurrentChatSecret();
    sendInProgress = true;
    const sameComposer = () => getChatStorageId() === chat && getComposer() === composer && getCurrentChatSecret() === secret;
    try {
      let encryptedText = text;
      if (!isMarked(text)) {
        encryptedText = await encryptText(text, secret);
        if (!sameComposer() || getComposerText(composer) !== text) throw new Error("The chat, key or draft changed during encryption.");
        await clearComposer(composer);
        dismissUrlPreview();
        await sleep(120);

        if (!sameComposer() || getComposerText(composer) || !(await setComposerText(composer, encryptedText))) {
          throw new Error("Could not safely replace the WhatsApp composer text.");
        }

        dismissUrlPreview();
        await sleep(180);
      }

      if (!sameComposer() || getComposerText(composer) !== encryptedText) {
        throw new Error("Refusing to send because WhatsApp changed the composer after encryption.");
      }

      const sendButton = preferredButton && isVisible(preferredButton) ? preferredButton : findSendButton();
      syntheticSendTarget = sendButton || composer;
      if (sendButton) {
        sendButton.click();
      } else {
        composer.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
            cancelable: true
          })
        );
      }
      markRecentlySentEncryptedBubble();
    } catch (error) {
      console.error(`[${EXTENSION_NAME}] Failed to encrypt/send message`, error);
      window.alert("Encrypted text was not sent. Check the chat and draft before retrying.");
    } finally {
      syntheticSendTarget = null;
      sendInProgress = false;
    }
  }

  function handleKeydown(event) {
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;

    const composer = getComposer();
    if (!composer || !composer.contains(event.target)) return;
    if (!event.isTrusted && event.target === syntheticSendTarget) return;
    if (!sendInProgress && !isEncryptionEnabledForCurrentChat() && !isMarked(getComposerText(composer))) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    void encryptComposerAndSend();
  }

  function handleClick(event) {
    if (!isSendButton(event.target)) return;
    const button = event.target.closest('button, div[role="button"]');
    if (!event.isTrusted && button === syntheticSendTarget) return;
    const draft = getComposerText(getComposer());
    if (!sendInProgress && (!draft.trim() || (!isEncryptionEnabledForCurrentChat() && !isMarked(draft)))) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    void encryptComposerAndSend(button);
  }

  function getDecryptableTextElements(root = document) {
    const selector = [
      "span.selectable-text",
      "div.copyable-text span",
      'span[dir="ltr"]',
      'span[dir="auto"]'
    ].join(",");

    const scope = root instanceof Element ? root : document;
    const elements = [];
    if (scope.matches?.(selector)) elements.push(scope);
    elements.push(...scope.querySelectorAll(selector));
    return elements.filter((element) => isMarked(element.textContent || "") || element.hasAttribute(CIPHER_ATTR));
  }

  function restoreEncryptedElement(element) {
    const ciphertext = element.getAttribute(CIPHER_ATTR);
    if (!ciphertext) {
      if (isMarked(element.textContent || "")) markEncryptedBubble(element);
      return;
    }

    element.textContent = ciphertext;
    element.removeAttribute(DISPLAY_ATTR);
    element.removeAttribute(FAILED_ATTR);
    markEncryptedBubble(element);
  }

  async function decryptElement(element) {
    markEncryptedBubble(element);

    if (!isDecryptionEnabledForCurrentChat()) {
      restoreEncryptedElement(element);
      return;
    }

    if (element.getAttribute(DISPLAY_ATTR) === "true" || element.getAttribute(FAILED_ATTR) === "true") return;

    const ciphertext = element.getAttribute(CIPHER_ATTR) || element.textContent || "";
    if (!isMarked(ciphertext)) return;

    try {
      const plainText = await decryptText(ciphertext);
      element.setAttribute(DISPLAY_ATTR, "true");
      element.setAttribute(CIPHER_ATTR, ciphertext);
      element.textContent = plainText;
      markEncryptedBubble(element);
    } catch (error) {
      element.setAttribute(FAILED_ATTR, "true");
    }
  }

  function scanForEncryptedMessages(root = document) {
    for (const element of getDecryptableTextElements(root)) {
      void decryptElement(element);
    }
  }

  function syncEncryptedMessages(root = document) {
    for (const element of getDecryptableTextElements(root)) {
      if (isDecryptionEnabledForCurrentChat()) {
        const ciphertext = element.getAttribute(CIPHER_ATTR);
        if (ciphertext) {
          element.textContent = ciphertext;
        }
        element.removeAttribute(DISPLAY_ATTR);
        element.removeAttribute(FAILED_ATTR);
        void decryptElement(element);
      } else {
        restoreEncryptedElement(element);
      }
    }
  }

  function startObserver() {
    if (observer) return;

    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "characterData") {
          const parent = mutation.target.parentElement;
          if (parent) scanForEncryptedMessages(parent);
          continue;
        }

        for (const node of mutation.addedNodes) {
          if (node instanceof Element) scanForEncryptedMessages(node);
        }
      }

      ensureToggle();
    });

    observer.observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true
    });
  }

  function init() {
    document.addEventListener("keydown", handleKeydown, true);
    document.addEventListener("click", handleClick, true);
    startObserver();
    ensureToggle();
    setInterval(ensureToggle, 1500);
    scanForEncryptedMessages();
    log("loaded");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../content.js", import.meta.url), "utf8");

function installation() {
  const storage = new Map();
  const composer = {};
  const sent = [];
  const window = {};
  runInNewContext(script.replace(/\}\)\(\);\s*$/u, `
    // Replace only the WhatsApp DOM interactions, keeping the actual send and key paths.
    let draft;
    findChatTitle = () => "Test chat";
    getComposer = () => composer;
    getComposerText = () => draft;
    clearComposer = () => { draft = ""; };
    setComposerText = (_, text) => { draft = text; return true; };
    dismissUrlPreview = () => {};
    sleep = async () => {};
    findSendButton = () => ({ click: () => sent.push(draft) });
    markRecentlySentEncryptedBubble = () => {};
    window.testChat = {
      async send(text) { draft = text; await encryptComposerAndSend(); },
      setSecret: setCurrentChatSecret,
      enable: setEncryptionEnabledForCurrentChat,
      decrypt: decryptText
    };
  })();`), {
    window, composer, sent, crypto, btoa, atob, TextEncoder, TextDecoder,
    document: { readyState: "loading", addEventListener() {} },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key)
    }
  });
  return { ...window.testChat, sent };
}

test("enabled text sends with the built-in key when blank, and a custom key takes precedence", async () => {
  const sender = installation();
  const recipient = installation();
  await sender.send("Not enabled");
  assert.equal(sender.sent.length, 0);

  sender.enable(true);
  await sender.send("Hello with the built-in key");
  const [defaultMessage] = sender.sent;
  assert.match(defaultMessage, /^\u2063\u2063WWE1:[A-Za-z0-9_-]+$/u);
  assert.equal(await recipient.decrypt(defaultMessage), "Hello with the built-in key");

  sender.setSecret("test-only custom secret");
  await sender.send("Hello with a custom key");
  const [, customMessage] = sender.sent;
  await assert.rejects(recipient.decrypt(customMessage), { name: "OperationError" });
  recipient.setSecret("test-only custom secret");
  assert.equal(await recipient.decrypt(customMessage), "Hello with a custom key");
  await assert.rejects(recipient.decrypt(defaultMessage), { name: "OperationError" });

  sender.setSecret(" ");
  recipient.setSecret("");
  await sender.send("Back to the default");
  assert.equal(await recipient.decrypt(sender.sent[2]), "Back to the default");
});

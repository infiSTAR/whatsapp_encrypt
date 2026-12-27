import { decryptFile, encryptFile } from "./file-crypto.mjs";

const form = document.querySelector("#file-form");
const controls = document.querySelector("#controls");
const mode = document.querySelector("#mode");
const source = document.querySelector("#source");
const passphrase = document.querySelector("#passphrase");
const confirm = document.querySelector("#confirm");
const confirmLabel = document.querySelector("#confirm-label");
const submit = document.querySelector("#submit-file");
const status = document.querySelector("#status");
const download = document.querySelector("#download");

function clearResult() {
  if (download.hasAttribute("href")) URL.revokeObjectURL(download.href);
  download.hidden = true;
  download.removeAttribute("href");
  download.removeAttribute("download");
  download.textContent = "Download result";
  status.textContent = "";
}

function updateMode() {
  const encrypting = mode.value === "encrypt";
  confirm.hidden = confirmLabel.hidden = !encrypting;
  confirm.disabled = !encrypting;
  confirm.value = "";
  passphrase.value = "";
  source.value = "";
  submit.textContent = encrypting ? "Encrypt locally" : "Decrypt locally";
  clearResult();
}

mode.addEventListener("change", updateMode);
form.addEventListener("input", clearResult);
source.addEventListener("change", clearResult);
window.addEventListener("pagehide", clearResult);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (controls.disabled) return;
  clearResult();
  const encrypting = mode.value === "encrypt";
  const secret = passphrase.value;
  if (encrypting && secret !== confirm.value) {
    status.textContent = "Passphrases do not match.";
    return;
  }
  controls.disabled = true;
  status.textContent = encrypting ? "Encrypting…" : "Decrypting…";
  try {
    const operation = encrypting ? encryptFile : decryptFile;
    const { blob, name } = await operation(source.files[0], secret);
    download.href = URL.createObjectURL(blob);
    download.download = name;
    download.textContent = `Download ${name}`;
    download.hidden = false;
    status.textContent = encrypting ? "Encrypted. Send only the .wwe document." : "Authenticated and decrypted. Save the original only if you trust its source.";
  } catch (error) {
    status.textContent = error.message || "The file could not be processed.";
  } finally {
    passphrase.value = confirm.value = "";
    controls.disabled = false;
  }
});

updateMode();

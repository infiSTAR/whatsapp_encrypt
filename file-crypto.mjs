const FORMAT = Uint8Array.of(0x57, 0x57, 0x45, 0x46, 1); // WWEF, version 1
const SALT_END = FORMAT.length + 16;
const HEADER_SIZE = SALT_END + 12;
const TAG_SIZE = 16;
const MAX_NAME_BYTES = 255;
const ITERATIONS = 600_000;
const DEMO_SECRET = "replace-me-with-a-real-shared-secret-before-using";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

function safeFilename(name) {
  const cleaned = name.replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, "_").trim().replace(/[. ]+$/u, "");
  if (!cleaned || /^\./u.test(cleaned) || /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])\s*(?:\.|$)/iu.test(cleaned)) return "decrypted.bin";
  return cleaned;
}

async function deriveKey(passphrase, header, usage) {
  if (!passphrase?.trim() || passphrase.trim() === DEMO_SECRET) throw new Error("Enter a private shared passphrase, not the old demo key.");
  const material = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: header.subarray(FORMAT.length, SALT_END), iterations: ITERATIONS },
    material, { name: "AES-GCM", length: 256 }, false, [usage]
  );
}

function parameters(header) {
  return { name: "AES-GCM", iv: header.subarray(SALT_END), additionalData: header, tagLength: TAG_SIZE * 8 };
}

export async function encryptFile(file, passphrase) {
  if (file.size > MAX_FILE_BYTES) throw new Error("The maximum file size is 25 MiB.");
  const name = encoder.encode(safeFilename(file.name));
  if (name.length > MAX_NAME_BYTES) throw new Error("The filename is too long. Rename the file and try again.");

  const header = new Uint8Array(HEADER_SIZE);
  header.set(FORMAT);
  crypto.getRandomValues(header.subarray(FORMAT.length));
  const key = await deriveKey(passphrase, header, "encrypt");
  const payload = new Uint8Array(2 + name.length + file.size);
  new DataView(payload.buffer).setUint16(0, name.length);
  payload.set(name, 2);
  payload.set(new Uint8Array(await file.arrayBuffer()), 2 + name.length);
  const ciphertext = await crypto.subtle.encrypt(parameters(header), key, payload);
  return {
    blob: new Blob([header, ciphertext], { type: "application/octet-stream" }),
    name: `encrypted-${crypto.randomUUID()}.wwe`
  };
}

export async function decryptFile(file, passphrase) {
  const minimum = HEADER_SIZE + TAG_SIZE + 3;
  const maximum = HEADER_SIZE + TAG_SIZE + 2 + MAX_NAME_BYTES + MAX_FILE_BYTES;
  if (file.size < minimum) throw new Error("This file is too short to be a .wwe document.");
  if (file.size > maximum) throw new Error("This encrypted document exceeds the supported size limit.");
  const header = new Uint8Array(await file.slice(0, HEADER_SIZE).arrayBuffer());
  if (!FORMAT.every((byte, index) => byte === header[index])) throw new Error("This is not a supported .wwe document version.");
  const key = await deriveKey(passphrase, header, "decrypt");
  const ciphertext = await file.slice(HEADER_SIZE).arrayBuffer();
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt(parameters(header), key, ciphertext);
  } catch (error) {
    if (error.name !== "OperationError") throw error;
    throw new Error("Incorrect passphrase or damaged file.");
  }
  const nameSize = new DataView(plaintext).getUint16(0);
  const dataOffset = 2 + nameSize;
  if (!nameSize || nameSize > MAX_NAME_BYTES || dataOffset > plaintext.byteLength || plaintext.byteLength - dataOffset > MAX_FILE_BYTES) {
    throw new Error("Invalid encrypted document contents.");
  }
  let name;
  try {
    name = safeFilename(decoder.decode(new Uint8Array(plaintext, 2, nameSize)));
  } catch {
    throw new Error("Invalid encrypted document filename.");
  }
  return { blob: new Blob([new Uint8Array(plaintext, dataOffset)], { type: "application/octet-stream" }), name };
}

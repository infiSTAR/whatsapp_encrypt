import assert from "node:assert/strict";
import test from "node:test";
import { decryptFile, encryptFile, MAX_FILE_BYTES } from "../file-crypto.mjs";

const secret = " test-only example 🐈 passphrase ";
const file = new File([Uint8Array.of(0, 255, 67, 13, 10)], "音声 🎵.ogg", { type: "audio/ogg" });
const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

test("preserves arbitrary media bytes and Unicode names; encryptions differ", async () => {
  const first = await encryptFile(file, secret);
  const second = await encryptFile(file, secret);
  assert.match(first.name, /^encrypted-[a-f0-9-]+\.wwe$/);
  assert.notEqual(first.name, second.name);
  assert.notDeepEqual(await bytes(first.blob), await bytes(second.blob));
  for (const { blob } of [first, second]) {
    assert.equal(Buffer.from(await bytes(blob)).includes(Buffer.from(file.name)), false);
    const restored = await decryptFile(blob, secret);
    assert.equal(restored.name, file.name);
    assert.deepEqual(await bytes(restored.blob), await bytes(file));
  }
});

test("wrong passphrase and authenticated-header or ciphertext changes never produce output", async () => {
  const { blob } = await encryptFile(file, secret);
  await assert.rejects(decryptFile(blob, secret.trim()), /Incorrect passphrase or damaged file/);
  for (const offset of [5, 21, blob.size - 1]) {
    const altered = await bytes(blob);
    altered[offset] ^= 1;
    await assert.rejects(decryptFile(new Blob([altered]), secret), /Incorrect passphrase or damaged file/);
  }
  const unknownVersion = await bytes(blob);
  unknownVersion[4] = 2;
  await assert.rejects(decryptFile(new Blob([unknownVersion]), secret), /supported .wwe document version/);
  await assert.rejects(decryptFile(blob.slice(0, 33), secret), /too short/);
});

test("empty files are supported and unsafe download names are replaced", async () => {
  const { blob } = await encryptFile(new File([], "NUL.txt"), secret);
  const result = await decryptFile(blob, secret);
  assert.equal(result.name, "decrypted.bin");
  assert.equal(result.blob.size, 0);
});

test("size limits are checked before reading and old demo or empty secrets fail", async () => {
  await assert.rejects(encryptFile({ size: MAX_FILE_BYTES + 1 }, secret), /25 MiB/);
  await assert.rejects(decryptFile({ size: MAX_FILE_BYTES + 1000 }, secret), /size limit/);
  for (const invalid of ["", "  ", "replace-me-with-a-real-shared-secret-before-using"]) {
    await assert.rejects(encryptFile(file, invalid), /private shared passphrase/);
  }
});

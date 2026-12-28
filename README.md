# WhatsApp Web Encrypt

![Green chat bubble with a lock](icons/chat-lock-48.png)

An unofficial browser extension that adds a shared-secret layer on top of WhatsApp Web. Use it with someone you can exchange a secret with in person or through a separate trusted channel. It is not affiliated with WhatsApp or Meta. This is a prototype, not an audited security product.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/whatsapp-web-encrypt/bdojcnimnhokeboaicfhpabmakcjmhia)** — the recommended way to install on Chrome.

[Privacy policy / Datenschutzerklärung](PRIVACY.md)

## Screenshots

| Decrypt off | Decrypt on |
| --- | --- |
| ![Demo chat showing the encrypted WWE1 message](docs/screenshots/chat-encrypted.png) | ![The same demo chat showing the decrypted message](docs/screenshots/chat-decrypted.png) |

The demo chat uses fictional data. The extension generates the ciphertext and decrypts the same message when **Decrypt** is turned on.

![File encryption tool with file and passphrase fields](docs/screenshots/file-tool.png)

## Install on desktop

**Chrome (recommended):** Open the [Chrome Web Store listing](https://chromewebstore.google.com/detail/whatsapp-web-encrypt/bdojcnimnhokeboaicfhpabmakcjmhia), click **Add to Chrome**, then open or reload `https://web.whatsapp.com`. No Developer mode is required, and Chrome installs store updates automatically.

**Chrome (alternative for development or local testing):** Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the project folder. After changing the local files, reload both the extension and the WhatsApp Web tab. If you already installed the store version, disable it before testing the unpacked copy so both do not run in the same tab.

**Firefox desktop 140+:** Build the Firefox ZIP using `./package-extension.ps1 -Browser Firefox`, then open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select the generated ZIP. Temporary installs disappear on restart. The Firefox package does not run in private windows. Firefox for Android is not a tested release target.

### Mozilla Add-ons distribution

Upload `dist/whatsapp-web-encrypt-<version>-firefox.zip` in the [Mozilla Add-ons Developer Hub](https://addons.mozilla.org/developers/addon/submit/distribution). Choose **On this site** for public distribution and select **Firefox** (desktop). Mozilla signs the add-on; after publication, users can install it from the store without developer mode. Use the [privacy policy](PRIVACY.md) and the [demo screenshots](docs/screenshots) for the listing. The Firefox package declares `personalCommunications` because the add-on triggers delivery of encrypted chat text via WhatsApp Web at the user's request; it does not collect messages for the developer.

For reviewer testing, open a linked WhatsApp Web session, set a custom key in a test chat, turn on **Encrypt**, and send a non-sensitive test message. With **Decrypt** off it should show a `WWE1` payload; turning it on should display the original. The toolbar's separate file tool can be tested without signing in to WhatsApp: encrypt a small sample file, then decrypt the resulting `.wwe` with the same passphrase and compare it with the original.

### Chrome Web Store distribution (maintainers)

To prepare an update, run `./package-extension.ps1` in PowerShell and submit the generated `dist/whatsapp-web-encrypt-<version>.zip` for the existing item in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole). The ZIP is a submission package, not the recommended way for users to install the extension.

## Files: photos, videos, and audio

1. Both people install the extension and agree on a strong, unique file passphrase outside the WhatsApp conversation. Don't reuse it in the chat key field. A password-manager-generated secret or several randomly selected words is preferable to a personal phrase.
2. Click the extension icon, then **Encrypt or decrypt a file**. Choose the file (up to **25 MiB**), enter and confirm the passphrase, and download the resulting `.wwe` document.
3. In WhatsApp, choose **Attach → Document** and select **only the generated `.wwe`**. Do not select the original file or write sensitive information in a caption.
4. The recipient downloads the `.wwe`, opens the same tool in **Decrypt** mode, enters the exact passphrase, and explicitly saves the recovered file. Only open files from people you trust.

The file tool encrypts the original bytes and filename, not a WhatsApp-compressed version. It works with audio recorded separately and saved as a file; **it does not intercept WhatsApp's microphone button, voice notes, ordinary attachments, or captions.** Normal attachments receive WhatsApp's own protection, not this additional layer. You can forward a `.wwe` between devices without decrypting it first.

The file tool runs on an extension page, not inside WhatsApp. It does not store passphrases or make network requests. The v1 binary envelope is `WWEF | 0x01 | 16-byte salt | 12-byte IV | ciphertext and 16-byte tag`. The header is authenticated as AES-GCM additional data. The encrypted body is `2-byte big-endian filename length | UTF-8 filename | file bytes`. It derives a 256-bit AES-GCM key with PBKDF2-HMAC-SHA-256 (600,000 iterations), using a fresh salt and IV per file. Passphrases are encoded as entered (spaces matter); unsafe download names are sanitized. WhatsApp can still see the `.wwe` filename and approximate size, timing, and participants. Decrypted files and the originals already on disk are not protected by this tool.

## Text messages

- In each person's chat, expand **Key** to enter the same private key and click out of the field to save. Turn on **Encrypt** before sending and **Decrypt** to display marked text. A green outline marks encrypted messages. The settings are remembered per chat on that installation; the extension icon opens the separate file tool.
- With **Encrypt** on and the key field blank, the extension uses the same built-in key on every installation. The recipient should also leave the key field blank and turn on **Decrypt**. A configured custom key takes precedence. Anyone who gets a copy of the extension can read the built-in key; do not rely on it for privacy. This does not change `WWE1` compatibility or the file tool's separate passphrase requirement.
- **The text tool is weaker than the file tool:** it puts the key and plaintext in the WhatsApp Web page, uses page-local storage, and matches chat titles. Page scripts can read the key and plaintext, duplicate titles may share settings, and WhatsApp updates can break send detection. Test with non-sensitive text after updates. If WhatsApp Web itself is in your threat model, don't use the text tool for sensitive messages.
- Neither feature verifies who sent a message independently of the shared secret. There is no forward secrecy: someone who later gets the secret can decrypt retained ciphertext. Keep it out of WhatsApp messages, repository files, and screenshots.

## Windows and Android

The existing WebView companions load WhatsApp Web and reuse the text content script. **They do not currently include the extension's file-tool page.** They do not modify the native WhatsApp apps.

**Windows:** Install the .NET 8 SDK and Microsoft Edge WebView2 Runtime, then run:

```powershell
dotnet run --project .\windows_companion\WhatsAppWebEncrypt.Desktop.csproj
```

To distribute the wrapper, use `dotnet publish .\windows_companion\WhatsAppWebEncrypt.Desktop.csproj -c Release -r win-x64 --self-contained false`. Keep the copied `content.js` beside the executable.

**Android (experimental text wrapper):** With JDK 17 and Android SDK 35, build the APK using:

```powershell
Set-Location android_companion
.\gradlew.bat assembleDebug
```

The debug APK is under `android_companion/app/build/outputs/apk/debug/`. Set the local SDK path via `android_companion/local.properties` if needed. WhatsApp Web may reject the WebView, and device linking may be awkward. Chrome for Android cannot load the desktop unpacked extension. For Android file support, the recommended next step is a signed companion that uses the Android share sheet and system file picker (`.wwe` in, authenticated file out), while leaving WhatsApp untouched. For now you can transfer `.wwe` documents via Android WhatsApp and encrypt/decrypt on desktop.

## Development

```powershell
node --test tests/*.test.mjs
.\package-extension.ps1
```

Use Node.js 24 for the tests. The ZIP is written to `dist/`. Before relying on the extension, do a two-account smoke test with disposable photos, videos, and audio: send each as a `.wwe` document and compare the recovered bytes with the original. Check that wrong passphrases yield no download and that a blank-key text chat with **Encrypt** on sends a `WWE1` payload, not plaintext.

### Priorities

1. Move text encryption and key entry out of the WhatsApp page. Replace title-based settings with explicit conversation/key selection before adding automatic routing.
2. Make sharing and rotation easier: generate random secrets, support in-person QR exchange, and design key changes so both sides can recognize which secret to use without sharing it in the chat.
3. Build the Android share-sheet companion with the same file format. Add cross-device test fixtures and explore larger-file support only after reviewing a vetted streaming format.

// Starts the picker in the active tab and crops screenshots for it; also copies the tab URL.

async function startCapture(tab) {
  if (!tab?.id) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
  } catch (err) {
    // chrome://, the Web Store, and other protected pages can't be scripted.
    console.warn("DivPic: cannot run on this page", err);
    flashBadge(tab.id, "✕", "#d33");
  }
}

function flashBadge(tabId, text, color) {
  chrome.action.setBadgeBackgroundColor({ color, tabId });
  chrome.action.setBadgeText({ text, tabId });
  setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }), 1500);
}

chrome.action.onClicked.addListener(startCapture);

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (command === "start-capture") startCapture(tab);
  if (command === "copy-url") copyUrl(tab);
});

// ---- copy URL ----

let offscreenReady; // promise for the offscreen document, so concurrent copies create it once

async function copyText(text) {
  offscreenReady ??= chrome.offscreen
    .hasDocument()
    .then((exists) => exists || chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["CLIPBOARD"],
      justification: "Copy the tab URL to the clipboard",
    }))
    .catch((err) => {
      offscreenReady = undefined;
      throw err;
    });
  await offscreenReady;
  const res = await chrome.runtime.sendMessage({ type: "offscreen-copy", text });
  if (!res?.ok) throw new Error("Clipboard copy failed");
}

async function copyUrl(tab) {
  if (!tab?.id) return;
  try {
    if (!tab.url) throw new Error("Tab URL is not available");
    await copyText(tab.url);
  } catch (err) {
    console.warn("DivPic: could not copy URL", err);
    flashBadge(tab.id, "✕", "#d33");
    return;
  }
  // Show the toast in the page when Chrome allows scripting there; otherwise confirm on the icon.
  chrome.scripting
    .executeScript({ target: { tabId: tab.id }, func: showToast, args: ["Copied URL"] })
    .catch(() => flashBadge(tab.id, "✓", "#2a7"));
}

// Injected into the page, so it must be self-contained. Matches the capture toast in content.js.
function showToast(message) {
  document.querySelectorAll("divpic-toast").forEach((el) => el.remove());
  const host = document.createElement("divpic-toast");
  host.style.cssText = "all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; display: block !important;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .toast {
        position: fixed; left: 50%; bottom: 24px; transform: translate(-50%, 8px); opacity: 0;
        font: 500 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #fff;
        background: rgba(20, 20, 20, 0.9); padding: 10px 16px; border-radius: 999px; white-space: nowrap;
        transition: opacity 180ms ease-out, transform 180ms ease-out;
      }
      .toast.in { opacity: 1; transform: translate(-50%, 0); }
    </style>
    <div class="toast"></div>
  `;
  const toast = root.querySelector(".toast");
  toast.textContent = message;
  document.documentElement.appendChild(host);
  requestAnimationFrame(() => toast.classList.add("in"));
  setTimeout(() => toast.classList.remove("in"), 1400);
  setTimeout(() => host.remove(), 1700);
}

let shutterSound; // base64 of sounds/shutter.wav, loaded once

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "shutter-sound") {
    // Content scripts can't fetch extension files without exposing them to every page, so relay it.
    shutterSound ??= fetch(chrome.runtime.getURL("sounds/shutter.wav"))
      .then((r) => r.arrayBuffer())
      .then(toBase64)
      .catch((err) => {
        shutterSound = undefined;
        throw err;
      });
    shutterSound.then((base64) => sendResponse({ ok: true, base64 }), () => sendResponse({ ok: false }));
    return true;
  }
  if (msg?.type !== "capture") return;
  captureRect(sender.tab.windowId, msg.rect, msg.viewportWidth)
    .then((base64) => sendResponse({ ok: true, base64 }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // async response
});

async function captureRect(windowId, rect, viewportWidth) {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
  const shot = await createImageBitmap(await (await fetch(dataUrl)).blob());

  // Screenshot pixels per CSS pixel (accounts for devicePixelRatio and page zoom).
  const scale = shot.width / viewportWidth;
  const sx = Math.max(0, Math.round(rect.x * scale));
  const sy = Math.max(0, Math.round(rect.y * scale));
  const sw = Math.min(shot.width - sx, Math.round(rect.width * scale));
  const sh = Math.min(shot.height - sy, Math.round(rect.height * scale));
  if (sw <= 0 || sh <= 0) throw new Error("Selection is outside the visible area");

  const canvas = new OffscreenCanvas(sw, sh);
  canvas.getContext("2d").drawImage(shot, sx, sy, sw, sh, 0, 0, sw, sh);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return toBase64(await blob.arrayBuffer());
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

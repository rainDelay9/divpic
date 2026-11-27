// Injected on demand. Dims the page, highlights the element under the cursor,
// and copies a screenshot of the clicked element (or dragged region) to the clipboard.
(() => {
  // Pressing the shortcut again while active cancels.
  if (window.__divpic) {
    window.__divpic.cancel();
    return;
  }

  // A toast from a previous capture could still be fading out; keep it out of the next shot.
  document.querySelectorAll("divpic-toast").forEach((el) => el.remove());

  // Start audio as soon as the picker opens. An audio device that is just waking up (Bluetooth
  // especially) swallows the first few hundred ms, which is longer than the whole shutter click.
  // resume() only succeeds once the page has had a user gesture, so it is retried on pointerdown/keydown.
  const audio = new AudioContext();
  const wakeAudio = () => audio.resume().catch(() => {});
  wakeAudio();
  const shutterBuffer = chrome.runtime
    .sendMessage({ type: "shutter-sound" })
    .then((res) => (res?.ok ? audio.decodeAudioData(base64ToBytes(res.base64).buffer) : null))
    .catch(() => null);

  const DIM = "rgba(0, 0, 0, 0.45)";
  const DRAG_THRESHOLD = 4;
  const REPLACED = new Set(["IMG", "SVG", "VIDEO", "CANVAS", "PICTURE", "IFRAME", "EMBED", "OBJECT", "INPUT", "TEXTAREA", "SELECT", "BUTTON"]);

  const host = document.createElement("divpic-overlay");
  host.style.cssText = "all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; display: block !important;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .catcher { position: fixed; inset: 0; cursor: crosshair; }
      .dim { position: fixed; inset: 0; background: ${DIM}; pointer-events: none; }
      .hl {
        position: fixed; pointer-events: none; display: none; border-radius: 4px;
        box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.95), 0 0 0 200vmax ${DIM};
        transition: top 80ms ease-out, left 80ms ease-out, width 80ms ease-out, height 80ms ease-out;
      }
      .hl.dragging { transition: none; border-radius: 0; }
      .label {
        position: absolute; left: 0; top: -26px; white-space: nowrap;
        font: 500 11px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #fff; background: rgba(20, 20, 20, 0.85); padding: 5px 7px; border-radius: 5px;
      }
      .label.inside { top: 6px; left: 6px; }
      .hint {
        position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); pointer-events: none;
        font: 500 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #fff;
        background: rgba(20, 20, 20, 0.85); padding: 9px 14px; border-radius: 999px; white-space: nowrap;
      }
      .hint b { font-weight: 600; opacity: 0.75; }
    </style>
    <div class="dim"></div>
    <div class="hl"><span class="label"></span></div>
    <div class="catcher"></div>
    <div class="hint">Click to copy <b>·</b> Drag for a region <b>·</b> ↑ ↓ parent/child <b>·</b> Esc to cancel</div>
  `;
  const catcher = root.querySelector(".catcher");
  const dim = root.querySelector(".dim");
  const hl = root.querySelector(".hl");
  const label = root.querySelector(".label");

  let target = null; // element currently highlighted
  let base = null; // element picked directly from the cursor position
  let childStack = []; // elements we walked up from with ArrowUp
  let pointer = null; // last pointer position
  let dragStart = null;
  let dragging = false;

  // ---- element picking ----

  function elementAt(x, y) {
    return document.elementsFromPoint(x, y).find((el) => el !== host) || null;
  }

  // Walk up from tiny or inline elements to something worth capturing.
  function meaningful(el) {
    while (el && el.parentElement && el !== document.body && el !== document.documentElement) {
      const r = el.getBoundingClientRect();
      const display = getComputedStyle(el).display;
      const inline = (display === "inline" || display === "contents") && !REPLACED.has(el.tagName.toUpperCase());
      if (r.width < 24 || r.height < 16 || inline) el = el.parentElement;
      else break;
    }
    return el;
  }

  function sameRect(a, b) {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return Math.abs(ra.left - rb.left) < 1 && Math.abs(ra.top - rb.top) < 1 &&
      Math.abs(ra.width - rb.width) < 1 && Math.abs(ra.height - rb.height) < 1;
  }

  function pickAt(x, y) {
    const el = elementAt(x, y);
    if (!el || el === base) return;
    base = el;
    childStack = [];
    target = meaningful(el);
    render();
  }

  function goParent() {
    if (!target) return;
    let parent = target.parentElement;
    // Skip wrappers that look identical to the current selection.
    while (parent && parent !== document.documentElement && sameRect(parent, target)) parent = parent.parentElement;
    if (!parent) return;
    childStack.push(target);
    target = parent;
    render();
  }

  function goChild() {
    if (!childStack.length) return;
    target = childStack.pop();
    render();
  }

  // ---- rendering ----

  function visibleRect(r) {
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const left = Math.max(0, r.left);
    const top = Math.max(0, r.top);
    const right = Math.min(vw, r.right ?? r.left + r.width);
    const bottom = Math.min(vh, r.bottom ?? r.top + r.height);
    return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }

  function showBox(rect) {
    hl.style.display = "block";
    dim.style.display = "none";
    hl.style.left = `${rect.x}px`;
    hl.style.top = `${rect.y}px`;
    hl.style.width = `${rect.width}px`;
    hl.style.height = `${rect.height}px`;
    label.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
    label.classList.toggle("inside", rect.y < 30);
  }

  function render() {
    if (!target) return;
    showBox(visibleRect(target.getBoundingClientRect()));
  }

  function dragRect(a, b) {
    return visibleRect({
      left: Math.min(a.x, b.x),
      top: Math.min(a.y, b.y),
      right: Math.max(a.x, b.x),
      bottom: Math.max(a.y, b.y),
    });
  }

  // ---- events ----

  function onPointerDown(e) {
    wakeAudio();
    if (e.button !== 0) return;
    e.preventDefault();
    catcher.setPointerCapture(e.pointerId);
    dragStart = { x: e.clientX, y: e.clientY };
    dragging = false;
  }

  function onPointerMove(e) {
    pointer = { x: e.clientX, y: e.clientY };
    if (dragStart) {
      if (!dragging && Math.hypot(pointer.x - dragStart.x, pointer.y - dragStart.y) > DRAG_THRESHOLD) {
        dragging = true;
        hl.classList.add("dragging");
      }
      if (dragging) showBox(dragRect(dragStart, pointer));
      return;
    }
    pickAt(pointer.x, pointer.y);
  }

  function onPointerUp(e) {
    if (e.button !== 0 || !dragStart) return;
    e.preventDefault();
    const start = dragStart;
    dragStart = null;
    if (dragging) {
      capture(dragRect(start, { x: e.clientX, y: e.clientY }));
    } else {
      if (!target) pickAt(e.clientX, e.clientY);
      if (target) capture(visibleRect(target.getBoundingClientRect()));
    }
  }

  function onKeyDown(e) {
    wakeAudio();
    const handled = {
      Escape: cancel,
      ArrowUp: goParent,
      ArrowDown: goChild,
      Enter: () => target && capture(visibleRect(target.getBoundingClientRect())),
    }[e.key];
    if (!handled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    handled();
  }

  function onViewportChange() {
    if (dragStart) return;
    // Content moved under the cursor; re-pick so the highlight follows it.
    if (pointer) {
      base = null;
      pickAt(pointer.x, pointer.y);
    } else {
      render();
    }
  }

  const swallow = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };

  catcher.addEventListener("pointerdown", onPointerDown);
  catcher.addEventListener("pointermove", onPointerMove);
  catcher.addEventListener("pointerup", onPointerUp);
  catcher.addEventListener("click", swallow);
  catcher.addEventListener("contextmenu", (e) => { swallow(e); cancel(); });
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("scroll", onViewportChange, true);
  window.addEventListener("resize", onViewportChange, true);

  function teardown() {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange, true);
    host.remove();
    delete window.__divpic;
  }

  function cancel() {
    teardown();
    audio.close();
  }

  // ---- capture ----

  function capture(rect) {
    if (rect.width < 2 || rect.height < 2) return;
    teardown();

    const pngBlob = (async () => {
      // Let the browser paint a frame without the overlay before screenshotting.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 30));
      const res = await chrome.runtime.sendMessage({ type: "capture", rect, viewportWidth: window.innerWidth });
      if (!res?.ok) throw new Error(res?.error || "Capture failed");
      return base64ToBlob(res.base64, "image/png");
    })();

    // Handing ClipboardItem a promise keeps the click's user activation for the write.
    navigator.clipboard
      .write([new ClipboardItem({ "image/png": pngBlob })])
      .then(() => {
        playShutter();
        feedback("Copied to clipboard", rect);
      })
      .catch((err) => {
        console.error("DivPic:", err);
        audio.close();
        feedback(`Copy failed: ${err?.message || err}`, null, true);
      });
  }

  // Recorded camera shutter (sounds/shutter.wav). Web Audio is used because page CSPs can block <audio> sources.
  async function playShutter() {
    try {
      const buffer = await shutterBuffer;
      if (!buffer) return audio.close();
      await audio.resume();
      const src = audio.createBufferSource();
      src.buffer = buffer;
      src.connect(audio.destination);
      src.onended = () => audio.close();
      src.start();
    } catch (err) {
      console.warn("DivPic: shutter sound failed", err);
      audio.close();
    }
  }

  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function base64ToBlob(base64, type) {
    return new Blob([base64ToBytes(base64)], { type });
  }

  // Flash over the captured area plus a toast. Shown only after the screenshot is taken.
  function feedback(message, rect, isError = false) {
    const fbHost = document.createElement("divpic-toast");
    fbHost.style.cssText = "all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; display: block !important;";
    const fbRoot = fbHost.attachShadow({ mode: "closed" });
    fbRoot.innerHTML = `
      <style>
        .flash { position: fixed; background: #fff; opacity: 0.6; border-radius: 4px; transition: opacity 300ms ease-out; }
        .toast {
          position: fixed; left: 50%; bottom: 24px; transform: translate(-50%, 8px); opacity: 0;
          font: 500 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #fff;
          background: ${isError ? "rgba(190, 40, 40, 0.95)" : "rgba(20, 20, 20, 0.9)"};
          padding: 10px 16px; border-radius: 999px; white-space: nowrap;
          transition: opacity 180ms ease-out, transform 180ms ease-out;
        }
        .toast.in { opacity: 1; transform: translate(-50%, 0); }
      </style>
      ${rect ? `<div class="flash" style="left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px"></div>` : ""}
      <div class="toast"></div>
    `;
    fbRoot.querySelector(".toast").textContent = message;
    document.documentElement.appendChild(fbHost);
    requestAnimationFrame(() => {
      const flash = fbRoot.querySelector(".flash");
      if (flash) flash.style.opacity = "0";
      fbRoot.querySelector(".toast").classList.add("in");
    });
    setTimeout(() => fbRoot.querySelector(".toast").classList.remove("in"), isError ? 3500 : 1400);
    setTimeout(() => fbHost.remove(), isError ? 3800 : 1700);
  }

  window.__divpic = { cancel };
  document.documentElement.appendChild(host);
})();

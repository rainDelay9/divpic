// Service workers have no clipboard, so text copies go through this hidden document.
// execCommand is used because navigator.clipboard needs a focused document, which this never is.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "offscreen-copy") return;
  const field = document.getElementById("text");
  field.value = msg.text;
  field.select();
  sendResponse({ ok: document.execCommand("copy") });
});

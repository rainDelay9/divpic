# DivPic

Arc-style element screenshots for Chrome. Press **⌘⇧2** (Ctrl+Shift+2 on Windows/Linux) or click the toolbar icon, hover an element, and click. The screenshot is copied to the clipboard as a PNG.

- **Click**: copy the highlighted element
- **Drag**: copy a freeform region
- **↑ / ↓**: select the parent element / go back to the child
- **Enter**: copy the highlighted element
- **Esc**, right-click, or pressing the shortcut again: cancel

**⌘⌃C** copies the current tab's URL and shows a "Copied URL" toast (or a ✓ on the icon on pages where Chrome blocks extensions). See Install step 3; Chrome needs this shortcut set by hand.

A camera shutter sound plays when the copy succeeds. It's a CC0 recording; see `sounds/CREDITS.md`. The icon is based on Lucide's camera icon (ISC); see `icons/LICENSE.md`.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Open `chrome://extensions/shortcuts`, click the pencil next to DivPic's **Copy the current tab's URL**, and press ⌘⌃C. Chrome refuses to assign ⌘⌃C automatically but accepts it when you set it here.
4. If ⌘⇧2 doesn't work, set it on the same page. Chrome won't assign a shortcut that another extension already uses.

## License

MIT for the code (see `LICENSE`). The shutter sound is CC0 and the icon is based on Lucide (ISC); see `sounds/CREDITS.md` and `icons/LICENSE.md`.

## Limitations

- Only the visible part of an element is captured. An element taller than the window is cropped to the viewport.
- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and the PDF viewer.

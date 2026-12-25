# Browser support

## Tested

On macOS 27.2, Apple M2 Max:

| Browser | Version | How | Result |
| --- | --- | --- | --- |
| Google Chrome | 159.0.8154.113 | Installed app, driven by Playwright | Pass |
| Microsoft Edge | 159.0.4402.72 | Installed app, driven by Playwright | Pass |
| Chromium | 159.0.8154.6 | Playwright build | Pass, whole suite |
| Firefox | 159.0 | Playwright build | Pass, without the desktop-position tests |
| WebKit | 27.2 | Playwright build | Pass, without the desktop-position tests |

These were headless browsers with real windows on a virtual screen. Two monitors were tested as two *virtual* screens in Chromium.

**Not tested:** the Safari app, the installed Firefox app, Windows, Linux desktops, Wayland, real phones or tablets (only emulated ones), physical multi-monitor setups, and dragging windows by hand with the operating system.

## What browsers do not allow, and what happens instead

| Limit | What Knothole does |
| --- | --- |
| Tabs have no position of their own; background tabs do not run | Only the front tab of a window counts. The menu says how many others are asleep. |
| Hidden, minimised and (in Chromium) fully covered windows get no animation frames | They stop being holes and give up hosting. They rejoin when seen again. |
| Pages can only be told the window's position, not the page's | Estimated, then corrected from the first mouse movement |
| Page zoom is not reported | Worked out from window sizes. With zoom *and* a docked sidebar or developer tools it cannot be told, so the picture can be off. |
| Firefox with `privacy.resistFingerprinting`, Tor Browser, and Wayland hide window positions | When two windows claim the same spot, an offer to arrange them by hand on a map |
| Pop-ups need a click and can be blocked | Windows open only from your click or key press. If blocked: copy the link, or use paper windows. |
| Pages can only move windows they opened | *Tidy them up* and the chasing window only touch those |
| The [Window Management API](https://developer.mozilla.org/docs/Web/API/Window_Management_API) is Chromium only and asks for permission | Optional. It is offered when there is more than one screen, and nothing depends on it. |
| Sound needs a click first | Sound starts with your first click. One window plays for all, so it is never doubled. |
| Browser storage is separate for each browser, profile and private window | So are the universes. A Chrome window cannot see a Firefox window. |
| Phones have one window | Paper windows |

Uses when present, and works without: Web Locks, BroadcastChannel, WebGL2, storage, Fullscreen, Clipboard, Web Share.

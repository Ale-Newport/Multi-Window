# Research

What came before, read in December 2026. Star counts are from then. **No code was reused from any of these projects.**

| Project | What is interesting | How windows sync | Coordinates | Licence |
| --- | --- | --- | --- | --- |
| [bgstaal/multipleWindow3dScene](https://github.com/bgstaal/multipleWindow3dScene) (18.9k★) | The demo that made the idea famous: one cube per window, moving together | A `windows` array in `localStorage` that every window reads, changes and writes back | Polls `screenLeft`/`screenTop`, assumes the page fills the window | MIT |
| [BrowserRift](https://github.com/rohan-27p/BrowserRift) (3★) | Builds a Pong game on the same window manager | `localStorage` and BroadcastChannel | As above | MIT |
| [crosswindow.js](https://github.com/yantra-core/crosswindow.js) (12★) | Sends objects to the "best" window and raises events when windows intersect | Messages, last write wins | Window rectangles | GPL-3.0 |
| [three-keyboard](https://github.com/cullenwebber/three-keyboard) (9★) | Moving the window drives a physics engine | One window only | Window movement | None given |
| [pubkey/broadcast-channel](https://github.com/pubkey/broadcast-channel) | Careful fallbacks and leader election; documents that two leaders can happen | BroadcastChannel, IndexedDB, `localStorage` | None | MIT |
| [tabcoord](https://github.com/ihssmaheel-dev/tabcoord) (2★) | Shared state, locks and leaders with a logical clock | BroadcastChannel with a `localStorage` fallback | None | MIT |
| [across-tabs](https://github.com/wingify/across-tabs) (1.7k★) | Parent and child tabs on different origins | `postMessage` | None | MIT |
| [TabJS](https://github.com/DevBash1/TabJS) (5★) | Small tab messaging library | Browser storage and messages | None | MIT |
| [Multi-Tab-Action-Sync](https://github.com/tatakaeeren/Multi-Tab-Action-Sync) (0★) | A browser extension that repeats actions in other tabs | Extension messaging | None | None given |

Projects without a licence, and the GPL one, could not have been reused under MIT in any case.

## What they leave open

1. **No shared simulation.** Windows share *positions of windows*; each then draws its own thing. Nothing lives in the space between. → One authoritative world, everything else is a view.
2. **Races.** Read, change, write on `localStorage` loses updates when two windows act together, and leftovers stay after a crash. → Locks that the browser itself releases.
3. **Position is approximate.** Toolbars, zoom and sidebars are ignored, so pictures do not quite meet. → Calibration from mouse events.
4. **Moving the window is the whole trick.** Size, overlap, adjacency and closing mean nothing. → All of them are game mechanics here.
5. **One window is a dead end.** → Paper windows, with the same engine.

## Mechanics invented for this project

- **Overprint**: windows as sheets of multiplying ink; the overlap is the puzzle.
- **Don't Blink**: a target that only exists while observed, chased with the windows themselves.
- **Mirror edges**: closed window edges reflect light and touching ones let it through, so arranging windows is building an optical path.
- **Desktop as score**: size, height and distance of windows compose the music.
- **Paper windows**: the page turns into the wall and gets holes of its own.
- **The chasing window**: a window that moves itself to keep a creature in view.
- **Windows with weight**: window area is mass, and the contour lines show it.
- One more, behind the wall.

Tried on paper and dropped: WebRTC play between computers (needs a signalling server), hosting the world in a SharedWorker (no animation frames there, and Web Locks already give safe handover), and React, Three.js, PixiJS and GSAP (nothing here needs them; the renderer is one instanced shader).

## Browser behaviour

Sources:

- [Window Management API](https://developer.mozilla.org/docs/Web/API/Window_Management_API) and [getScreenDetails](https://developer.mozilla.org/docs/Web/API/Window/getScreenDetails), MDN
- [Managing several displays with the Window Management API](https://developer.chrome.com/articles/window-management), Chrome for Developers
- [How to use multiple screens](https://web.dev/articles/web-apps/multiple-screens), web.dev
- [Background tabs in Chrome 57](https://developer.chrome.com/blog/background_tabs) and [Heavy throttling of chained JS timers in Chrome 88](https://developer.chrome.com/blog/timer-throttling-in-chrome-88), Chrome for Developers
- [Web Locks API](https://developer.mozilla.org/docs/Web/API/Web_Locks_API) and [BroadcastChannel](https://developer.mozilla.org/docs/Web/API/BroadcastChannel), MDN

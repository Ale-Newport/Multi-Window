# Development

Node 22 or newer.

| Command | |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve `dist/` |
| `npm test` | Unit tests, about a second |
| `npm run test:e2e` | Browser tests against the production build under `/Multi-Window/` |
| `npm run bench` | Measure the production build with five windows (build first) |

The first time, get the browsers:

```bash
npx playwright install
```

## Useful addresses

| | |
| --- | --- |
| `?exp=shoal` | Start in one experience, skipping the front door |
| `?flat` | Canvas 2D instead of WebGL2 |
| `?test` | Expose the engine as `window.knothole` |

## Tests

**Unit** (`tests/unit`, 84 tests). Everything below the interface runs without a browser: room geometry, zoom detection, replication with lost messages, registry timeouts, elections, portals, collisions. The games are *played*: every Loop cup is filled using only drags, and dozens of generated Overprint and Long Light levels are checked against their solutions.

**Browser** (`tests/e2e`). Real windows, opened with the real button. Among other things: throwing a ball from one window into another, shaking a window, a crashed host, a hung host, a cut message link, a system clock set back or forwards an hour, eight windows at once, four windows reloading together, blocked pop-ups, damaged or missing storage, two monitors, keyboard-only use, six screen sizes, and axe accessibility checks on every screen. Any uncaught error in any window fails the test.

| | |
| --- | --- |
| One browser | `npm run test:e2e -- --project=firefox` |
| One file | `npm run test:e2e -- desktop --project=chromium` |
| Installed Chrome or Edge | `BRANDED=1 npm run test:e2e -- --project=chrome` (or `msedge`) |
| Software rendering, like CI | `SOFTWARE_GL=1 npm run test:e2e -- --project=chromium` |

Firefox on GitHub's machines has no WebGL2, so there it tests the Canvas 2D version.

One thing is simulated: a window "going to sleep" fakes the page's visibility, because automated browsers always report their pages as visible.

## Measured performance

`npm run bench`, five windows on a 1600 × 1000 screen at 2×, Chromium, Apple M2 Max:

| | Frame rate, slowest window | 95th percentile frame | Simulation step | State sent |
| --- | --- | --- | --- | --- |
| Drift | 60 | 16.8 ms | under 0.01 ms | 13 KB/s |
| Tumble | 60 | 16.8 ms | 0.24 ms | 29 KB/s |
| Shoal | 60 | 16.8 ms | 0.11 ms | 72 KB/s |
| Chime | 60 | 16.7 ms | 0.10 ms | 11 KB/s |
| Workbench | 60 | 16.8 ms | 0.12 ms | 11 KB/s |
| Loop | 60 | 16.8 ms | 0.05 ms | 5 KB/s |
| Don't Blink | 60 | 16.8 ms | 0.02 ms | 2 KB/s |
| Overprint | 60 | 16.8 ms | 0.02 ms | under 1 KB/s |
| Long Light | 60 | 16.8 ms | 0.01 ms | 1 KB/s |

Preparing a frame took at most 0.19 ms of script. Memory was 11.1 MB after warming up and 11.2 MB after 45 more world changes. These are one fast machine's numbers; run it on yours.

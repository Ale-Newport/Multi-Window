# Architecture

Strict TypeScript, no UI framework, one runtime library (Planck, a Box2D port). About 107 kB of JavaScript gzipped, most of it needed on the first frame.

```
src/
  core/         maths, shared clock, safe storage
  net/          bus, window registry, host election, message types
  space/        where windows are; which ones are joined; where the walls run
  sim/          the shared world and how it is copied to other windows
  physics/      rigid bodies with moving walls; portals
  render/       inks, instanced WebGL2 renderer, Canvas 2D fallback, effects
  audio/        procedural sound
  experiences/  one file per world or game
  app/          the engine loop, controls, pop-ups, paper windows
```

## One world, one host

Every window runs the same page. Exactly one, the **host**, simulates. The rest draw.

This is why objects are never duplicated: no window ever hands an object to another. A ball that crosses from one window to the next only changes its coordinates. It also means more windows do not mean more simulation.

- **Who hosts.** Whoever holds a [Web Lock](https://developer.mozilla.org/docs/Web/API/Web_Locks_API) called `knothole:host`. The browser guarantees one holder and passes the lock on as soon as a page closes or crashes, so there is no timeout to tune. Only visible windows queue for it, because hidden pages get no animation frames.
- **Frozen hosts.** A page can hang while holding the lock. If followers hear nothing for 2.6 seconds, one steals it. Each new host has a higher *term*, and messages from lower terms are ignored.
- **Without Web Locks**, the oldest visible window hosts.
- **Handover.** Followers already have the whole world, so the new host carries on from what was on its screen. Joints and stacks are rebuilt from the entity list.

## Finding each other

`net/registry.ts`. Windows say hello on a `BroadcastChannel` (or through `localStorage` events where that is missing), beat every 700 ms, and say goodbye.

Each window holds a lock named after its id. That solves two problems. `window.open` and *Duplicate tab* copy `sessionStorage`, so a copied id fails to get its lock and a new one is made. And when a window goes quiet, the lock table says whether it died or is only being throttled, so background windows are not dropped by mistake.

## Where windows are

`space/probe.ts`. Browsers give the position of the window, not of the page inside it, and do not mention zoom. The probe starts by assuming that toolbars are on top, works zoom out from the ratio of outer to inner width, and then corrects itself from mouse events, which report one point in both desktop and page coordinates. World units are desktop CSS pixels.

`space/region.ts` joins the visible rectangles into rooms. Windows whose frames are within 44 px get a passage. The outline of the union gives the walls used by physics, light and creatures.

**Paper windows** are the same thing (an `Aperture`) cut into a page instead of the desktop, so every experience works with them without knowing.

## Keeping windows in step

`sim/replicate.ts`. Followers coast every object along its last velocity. The host does the same sum, and 30 times a second sends only the objects whose coasted position would now be wrong by more than a third of a pixel. Things at rest or in free flight cost nothing. A complete picture every two seconds repairs any loss. Followers blend corrections in over a few frames, except jumps over 90 px, which are portals.

Rows are 15 floats in one `Float32Array`. Every entity has the same shape, so syncing, saving and handover contain no per-game code.

All windows read the same clock (`performance.timeOrigin + performance.now()`), which is why trails and waves line up across them.

## Drawing

A frame is a flat list of instanced shapes (signed distance fields in one shader) over one of a few procedural backgrounds. The halftone screen and contour lines are anchored to the desktop, not the window, so they continue from one window to the next.

A window or pane is a **print**: the same drawing in other inks. Overprint multiplies them, premultiplied, the way ink works.

Resolution adapts to frame time. A lost GPU context is rebuilt. `?flat` forces the Canvas 2D version.

## Physics

A fixed 60 Hz step, whatever the display. Window edges are kinematic bodies that move at the window's own speed, so shaking a window shakes its contents. Objects left outside every window become ghosts and fly to the nearest one.

## Adding an experience

Write one object and add it to `experiences/index.ts`:

```ts
export const pond: Experience = {
  id: 'pond', title: 'Pond', blurb: '…', hint: '…', how: ['…'],
  kind: 'world', needs: 1, tint: 2,
  create: (ctx, fresh) => new PondSim(ctx, fresh), // host only, 60 steps a second
  view: (v) => { /* every window, every frame: v.d.shape(...) */ },
};
```

Keep state in `ctx.w` (entities) and `ctx.w.meta` (JSON). Sync, saving, handover, tools, sliders, score display and paper windows then work without further code. When `fresh` is false the world already has its contents: adopt them. The unit suite runs every listed experience through windows opening, closing and a change of host. It also needs a poster in `app/posters.ts`.

## Safety

Shared links are untrusted: `decodeCreation` checks every value and clamps it. There is no `innerHTML` with outside data. Saved worlds are versioned and damaged rows are skipped. If a simulation keeps throwing, that world restarts and says so.

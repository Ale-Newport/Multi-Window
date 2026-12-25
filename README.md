# Knothole

**There is a universe behind your desktop. Every browser window is a hole in the wall.**

Open a second window and it shows another part of the same world, at exactly the right place. Drag it and the world stays still. Throw a ball out of one window and it lands in the next.

![Three browser windows on a desktop, each in different inks, showing one solar system. A comet's tail starts in one window and its head is in another.](docs/images/drift.jpg)

*Real screenshots of three windows, placed where the browser says each one was. Title bars are drawn in grey.*

Play it at **https://ale-newport.github.io/Multi-Window/** once GitHub Pages is switched on ([how](docs/DEPLOYMENT.md)).

## What is behind the wall

| | Places to play |
| --- | --- |
| **Drift** | A small solar system. Your windows have gravity: bigger ones pull harder. |
| **Tumble** | Your window is a box full of things. Shake it. |
| **Shoal** | Fish that school, feed, breed and hide. An eel that hunts them. They tour your windows. |
| **Chime** | Every window beats like a drum and rings the bells its wave reaches. The layout of your desktop is the score. |
| **Workbench** | Balls, crates, springs, portals, walls and attractors. Share what you build as a link. |

| | Games to win |
| --- | --- |
| **Loop** | Balls pour from one window and the cup is in another. Bend space between them with portals. |
| **Don't Blink** | A comet that only exists while you are looking at it. Chase it with your windows. |
| **Overprint** | Each window is a sheet of ink. Overlap them to mix the colour every mark wants. |
| **Long Light** | Window edges are mirrors. Bounce one beam to every lamp. |

With one window, or on a phone, cut **paper windows** into the page (press <kbd>P</kbd>) and play everything the same way.

There are a few things we have not mentioned. Knocking helps.

## Run it

Needs Node 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Everything is static. There is no server, account, tracking or network traffic: windows talk to each other inside your browser.

## Documentation

- [How to play, controls and keys](docs/PLAYING.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Development, tests and benchmarks](docs/DEVELOPMENT.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Browser support and its limits](docs/BROWSERS.md)
- [Research: what came before](docs/RESEARCH.md)

## Licence

[MIT](LICENSE). Ships [Planck.js](https://github.com/piqnt/planck.js) (MIT), [Bagel Fat One](https://github.com/JAMO-TYPEFACE/BagelFat) and [Instrument Sans](https://github.com/Instrument/instrument-sans) (both SIL OFL 1.1). Full texts are in [licenses.txt](public/licenses.txt).

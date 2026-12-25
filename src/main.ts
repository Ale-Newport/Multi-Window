import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './styles/main.css';
import { Engine } from './app/engine';
import { UI } from './app/ui';

const params = new URLSearchParams(location.search);
const stage = document.getElementById('stage')!;
const root = document.getElementById('ui')!;

async function main() {
  const child = params.has('w');
  const seed = location.hash.startsWith('#make=') ? location.hash.slice(6) : '';
  const engine = await Engine.boot({
    canvas: document.getElementById('world') as HTMLCanvasElement,
    force2d: params.has('flat'),
    start: child || seed ? undefined : (params.get('exp') ?? undefined),
  });
  // A first visit gets the front door. Joining a universe that is already open does not.
  const landing = !child && !seed && !params.has('exp') && engine.reg.peers.size === 1;
  const ui = new UI(engine, stage, root, { child, landing, follow: params.has('follow') });
  if (seed) {
    history.replaceState(null, '', location.pathname + location.search);
    const go = () => (engine.epoch > 0 ? ui.loadCreation(seed) : setTimeout(go, 50));
    go();
  }
  if (params.has('test')) Object.assign(window, { knothole: engine });
}

main().catch((err: unknown) => {
  console.error(err);
  const p = document.createElement('p');
  p.className = 'fatal';
  p.textContent = 'Knothole could not start in this browser. Reloading may help. If it does not, try a current version of Chrome, Edge, Firefox or Safari.';
  root.replaceChildren(p);
});

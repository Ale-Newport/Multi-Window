import { PHYSICS_PARAMS, TOOLS, ToySim, drawToys, pile } from './toys';
import type { Experience } from './types';

export const tumble: Experience = {
  id: 'tumble',
  title: 'Tumble',
  blurb: 'Your window is a box full of things. Shake it.',
  hint: 'Grab something and throw it. Then grab the window itself and give it a shake.',
  how: [
    'Move or resize a window and its walls hit whatever is inside.',
    'Push two windows together and the wall between them opens.',
    'You can carry things from window to window without joining them.',
    'Close a window and its contents fly to the nearest one.',
  ],
  kind: 'world',
  needs: 1,
  tint: 2,
  tools: [TOOLS.hand!, TOOLS.ball!, TOOLS.crate!, TOOLS.critter!, TOOLS.spring!, TOOLS.pull!, TOOLS.push!, TOOLS.erase!],
  params: PHYSICS_PARAMS,
  buttons: [
    { act: 'drop', label: 'Drop ten more' },
    { act: 'flip', label: 'Flip gravity' },
    { act: 'clear', label: 'Empty it' },
  ],
  create(c, fresh) {
    const sim = new ToySim(c);
    if (fresh) pile(sim, c);
    return sim;
  },
  view: drawToys,
};

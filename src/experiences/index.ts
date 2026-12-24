import { blink } from './blink';
import { chime } from './chime';
import { drift } from './drift';
import { longlight } from './longlight';
import { loop } from './loop';
import { overprint } from './overprint';
import { shoal } from './shoal';
import { tumble } from './tumble';
import type { Experience } from './types';
import { workbench } from './workbench';

/** Add an experience here and it appears everywhere: index, shortcuts, sync, saves. */
export const EXPERIENCES: readonly Experience[] = [drift, tumble, shoal, chime, workbench, loop, blink, overprint, longlight];
export const byId = (id: string) => EXPERIENCES.find((e) => e.id === id);

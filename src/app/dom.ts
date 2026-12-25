type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Tiny element builder: on* are listeners, everything else is an attribute. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value' && 'value' in el) (el as HTMLInputElement).value = String(v);
    else if (k === 'checked') (el as HTMLInputElement).checked = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

export function icon(path: string): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.classList.add('icon');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  s.append(p);
  return s;
}

export function svg(markup: string): SVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup; // only ever our own constants
  return t.content.firstElementChild as SVGElement;
}

export const ICONS = {
  sound: 'M4 10v4h3l5 4V6l-5 4H4Zm11.500-1.500a5 5 0 0 1 0 7M18 6a9 9 0 0 1 0 12',
  mute: 'M4 10v4h3l5 4V6l-5 4H4Zm12 0 4 4m0-4-4 4',
  menu: 'M4 7h16M4 12h16M4 17h10',
  close: 'M6 6l12 12M18 6 6 18',
  dials: 'M5 4v9m0 4v3M12 4v3m0 4v9m7-16v7m0 4v5M3 15h4m3-6h4m3 4h4',
  restart: 'M5 12a7 7 0 1 0 2.300-5.200M5 4v4h4',
};

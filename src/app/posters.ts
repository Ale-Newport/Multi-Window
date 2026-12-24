import type { Print } from '../render/prints';

/** One small print per experience, drawn in the same inks as the thing itself. */


const eye = (x: number, y: number, r: number, dx = 0.3, dy = 0.1) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + dx * r}" cy="${y + dy * r}" r="${r * 0.55}" fill="#160f33"/>`;
const star = (x: number, y: number, r: number, n: number, k: number, fill: string) => {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const q = i % 2 ? r * k : r;
    d += `${i ? 'L' : 'M'}${(x + Math.cos(a) * q).toFixed(1)} ${(y + Math.sin(a) * q).toFixed(1)}`;
  }
  return `<path d="${d}Z" fill="${fill}"/>`;
};
const fish = (x: number, y: number, s: number, a: number, f: string) =>
  `<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})" fill="${f}"><ellipse rx="16" ry="8"/><path d="M-12 0l-12-9v18Z"/><circle cx="9" cy="-1.500" r="1.800" fill="#160f33"/></g>`;

const ART: Record<string, (p: Print, dots: string) => string> = {
  drift: (p, dots) => `
    ${[34, 58, 84, 112, 144].map((r) => `<circle cx="205" cy="112" r="${r}" fill="none" stroke="${p.line}" stroke-opacity=".4" stroke-width="1.500"/>`).join('')}
    ${star(205, 112, 38, 14, 0.8, p.a)}<circle cx="205" cy="112" r="28" fill="${p.b}"/>${eye(196, 111, 6)}${eye(214, 111, 6)}
    <ellipse cx="82" cy="150" rx="66" ry="17" fill="none" stroke="${p.line}" stroke-width="7" transform="rotate(-18 82 150)"/>
    <circle cx="82" cy="150" r="36" fill="${p.a}"/><circle cx="82" cy="150" r="36" fill="url(#${dots})"/>
    <path d="M18.500 169.500A66 17 0 0 0 145 130.500" fill="none" stroke="${p.line}" stroke-width="7"/>
    <circle cx="108" cy="52" r="13" fill="${p.line}"/>${star(276, 190, 10, 8, 0.6, p.b)}`,
  tumble: (p, dots) => `
    <rect x="36" y="150" width="70" height="62" rx="6" fill="${p.a}"/><rect x="36" y="150" width="70" height="62" rx="6" fill="url(#${dots})"/>${eye(60, 178, 9)}${eye(84, 178, 9)}
    <circle cx="152" cy="176" r="36" fill="${p.b}"/>${eye(142, 170, 9, -0.2, -0.4)}${eye(163, 170, 9, -0.2, -0.4)}
    <rect x="70" y="92" width="52" height="46" rx="5" fill="${p.line}" transform="rotate(14 96 115)"/>
    <circle cx="238" cy="88" r="30" fill="${p.a}"/>${eye(230, 84, 8, -0.4, 0.4)}${eye(248, 86, 8, -0.4, 0.4)}
    <path d="M168 144l14-10 4 14 14-10 4 14 14-10 2-16" fill="none" stroke="${p.line}" stroke-width="5" stroke-linejoin="round"/>
    <rect x="198" y="178" width="66" height="34" rx="5" fill="${p.b}"/><path d="M12 216h296" stroke="${p.line}" stroke-width="8"/>`,
  shoal: (p, dots) => `
    <path d="M0 60q40-24 80 0t80 0 80 0 80 0M0 128q40-24 80 0t80 0 80 0 80 0M0 196q40-24 80 0t80 0 80 0 80 0" fill="none" stroke="${p.c}" stroke-width="5"/>
    ${fish(80, 62, 1.5, 12, p.a)}${fish(134, 88, 1.2, 18, p.line)}${fish(70, 112, 1.1, 8, p.b)}${fish(128, 138, 1.6, 14, p.a)}${fish(64, 172, 1.2, 6, p.line)}${fish(158, 190, 1.2, 12, p.b)}
    <path d="M196 118a46 46 0 0 1 92 0q-12 10-23 0-12 10-23 0-12 10-23 0-12 10-23 0Z" fill="${p.a}"/><path d="M196 118a46 46 0 0 1 92 0q-12 10-23 0-12 10-23 0-12 10-23 0-12 10-23 0Z" fill="url(#${dots})"/>
    <path d="M212 126q-8 24 2 44t-2 34M242 126q8 28-2 46t4 40M270 126q8 22-2 42t4 30" fill="none" stroke="${p.a}" stroke-width="5" stroke-linecap="round"/>${eye(232, 98, 8, -0.5, 0.2)}${eye(254, 98, 8, -0.5, 0.2)}`,
  chime: (p, dots) => `
    ${[30, 62, 94, 128, 164].map((r, i) => `<circle cx="106" cy="126" r="${r}" fill="none" stroke="${p.line}" stroke-width="${7 - i}" stroke-dasharray="${i > 1 ? '3 6' : 'none'}"/>`).join('')}
    <circle cx="106" cy="126" r="20" fill="${p.c}"/><circle cx="106" cy="126" r="20" fill="url(#${dots})"/>
    ${star(212, 66, 30, 7, 0.55, p.a)}<circle cx="212" cy="66" r="8" fill="#160f33"/>${star(262, 142, 24, 6, 0.55, p.b)}<circle cx="262" cy="142" r="7" fill="#160f33"/>
    ${star(206, 196, 20, 8, 0.6, p.a)}<circle cx="206" cy="196" r="6" fill="#160f33"/>${star(48, 48, 18, 5, 0.55, p.b)}<circle cx="48" cy="48" r="5" fill="#160f33"/>`,
  workbench: (p, dots) => `
    <path d="M22 96c50-10 64 40 112 34" fill="none" stroke="${p.line}" stroke-width="11" stroke-linecap="round"/>
    <circle cx="66" cy="70" r="22" fill="${p.a}"/>${eye(60, 66, 6)}${eye(74, 67, 6)}
    <ellipse cx="184" cy="176" rx="50" ry="13" fill="${p.line}"/><ellipse cx="184" cy="175" rx="36" ry="7" fill="${p.b}"/>
    <ellipse cx="262" cy="64" rx="13" ry="44" fill="${p.line}"/><ellipse cx="262" cy="64" rx="7" ry="32" fill="${p.b}"/>
    <rect x="42" y="158" width="56" height="50" rx="5" fill="${p.c}"/><rect x="42" y="158" width="56" height="50" rx="5" fill="url(#${dots})"/>
    <path d="M174 62l12 6-10 10 14 6-10 10 14 6" fill="none" stroke="${p.line}" stroke-width="5"/>${star(182, 48, 17, 9, 0.6, p.a)}<circle cx="192" cy="116" r="17" fill="${p.a}"/>`,
  loop: (p, dots) => `
    <rect x="52" y="8" width="46" height="34" rx="5" fill="${p.line}"/>${[62, 92, 124].map((y, i) => `<circle cx="75" cy="${y}" r="${12 - i}" fill="${i % 2 ? p.b : p.a}"/>`).join('')}
    <ellipse cx="75" cy="168" rx="52" ry="15" fill="${p.line}"/><ellipse cx="75" cy="167" rx="38" ry="8" fill="${p.a}"/>
    <ellipse cx="226" cy="42" rx="52" ry="15" fill="${p.line}"/><ellipse cx="226" cy="43" rx="38" ry="8" fill="${p.a}"/>
    ${[78, 112].map((y, i) => `<circle cx="226" cy="${y}" r="12" fill="${i ? p.a : p.b}"/>`).join('')}
    <path d="M182 146v64h88v-64" fill="none" stroke="${p.line}" stroke-width="11"/><rect x="188" y="172" width="76" height="33" fill="${p.b}"/><rect x="188" y="172" width="76" height="33" fill="url(#${dots})"/>`,
  blink: (p) => `
    <path d="M30 66Q160-28 290 66 160 160 30 66Z" fill="#fff"/><circle cx="172" cy="64" r="43" fill="${p.a}"/><circle cx="172" cy="64" r="21" fill="#160f33"/><circle cx="160" cy="51" r="8" fill="#fff"/>
    <path d="M24 214L150 172" stroke="${p.b}" stroke-width="12" stroke-linecap="round" stroke-dasharray="1 17"/>${star(174, 164, 23, 8, 0.62, p.b)}<circle cx="174" cy="164" r="14" fill="#fff"/>
    ${eye(169, 163, 4)}${eye(180, 163, 4)}<path d="M206 156l72-26" stroke="${p.line}" stroke-width="5" stroke-dasharray="4 12" stroke-linecap="round"/>`,
  overprint: () => `
    <g style="mix-blend-mode:multiply"><rect x="32" y="34" width="142" height="112" fill="#ff5f8f"/></g><g style="mix-blend-mode:multiply"><rect x="118" y="80" width="150" height="116" fill="#38b0ff"/></g>
    <g style="mix-blend-mode:multiply"><rect x="84" y="118" width="96" height="94" fill="#ffe13a"/></g>
    <circle cx="146" cy="101" r="15" fill="#fff"/><circle cx="146" cy="101" r="15" fill="none" stroke="#1d1740" stroke-width="4"/><circle cx="146" cy="101" r="7" fill="#383f8f"/>
    <circle cx="232" cy="140" r="15" fill="#fff"/><circle cx="232" cy="140" r="15" fill="none" stroke="#1d1740" stroke-width="4"/><circle cx="232" cy="140" r="7" fill="#38b0ff"/>
    <circle cx="66" cy="74" r="15" fill="#fff"/><circle cx="66" cy="74" r="15" fill="none" stroke="#1d1740" stroke-width="4"/><circle cx="66" cy="74" r="7" fill="#ff5f8f"/>`,
  longlight: (p, dots) => `
    <path d="M24 28h150v44h122v140H138v-52H24Z" fill="${p.c}"/><path d="M24 28h150v44h122v140H138v-52H24Z" fill="url(#${dots})"/><path d="M24 28h150v44h122v140H138v-52H24Z" fill="none" stroke="${p.line}" stroke-width="7"/>
    <path d="M56 128L118 32 200 158 238 210 292 134 254 76" fill="none" stroke="${p.b}" stroke-width="9" stroke-linejoin="round"/>
    <circle cx="56" cy="128" r="18" fill="${p.a}"/>${eye(50, 126, 5)}${eye(63, 126, 5)}<circle cx="172" cy="116" r="13" fill="${p.b}" stroke="${p.line}" stroke-width="4"/><circle cx="270" cy="102" r="13" fill="${p.b}" stroke="${p.line}" stroke-width="4"/>`,
};

export function poster(id: string, p: Print): string {
  const dots = `dots-${id}`;
  return `<svg viewBox="0 0 320 228" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><pattern id="${dots}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(24)"><circle cx="3.500" cy="3.500" r="1.700" fill="${p.line}" fill-opacity=".55"/></pattern></defs><rect width="320" height="228" fill="${p.paper}"/>${(ART[id] ?? ART.drift!)(p, dots)}</svg>`;
}

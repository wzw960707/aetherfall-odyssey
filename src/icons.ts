const symbols = {
  jump: 'M4 12 12 4l8 8 M12 4v13 M4 21h16',
  target: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M11 12h2',
  sword: 'M5 19 10 14 M3 17l4 4 M6 11l7 7 M9 13 17 4l5-2-2 5-9 8 M4 4l4 2 2 3 M14 14l5 5 M17 21l4-4',
  map: 'M2 5 9 2 15 5 22 2v17l-7 3-6-3-7 3Z M9 2v17 M15 5v17',
  sun: 'M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2 M12 6l5 6-5 6-5-6Z',
  gem: 'M12 1 21 9 16 19 12 23 8 19 3 9Z M12 1 8 9 12 23 16 9Z M3 9h18',
  book: 'M12 6Q6 2 2 4v15q4-2 10 2 6-4 10-2V4q-4-2-10 2v15 M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1',
  settings:
    'M10 2h4l.7 2.8 2.3 1.3 2.7-.8 2 3.4-2 2.1v2.4l2 2.1-2 3.4-2.7-.8-2.3 1.3L14 22h-4l-.7-2.8L7 17.9l-2.7.8-2-3.4 2-2.1v-2.4l-2-2.1 2-3.4 2.7.8 2.3-1.3Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  speaker: 'M3 9h4l5-5v16l-5-5H3Z M16 8q4 4 0 8 M19 5q7 7 0 14',
  muted: 'M3 9h4l5-5v16l-5-5H3Z M16 9l6 6m-6 0 6-6',
  help: 'M3 5h18q1 0 1 1v12q0 1-1 1H3q-1 0-1-1V6q0-1 1-1Z M5 9h1m3 0h1m3 0h1m3 0h1M5 12h1m3 0h1m3 0h1m3 0h1M8 15.5h8',
  save: 'M4 3h12l4 4v14H4Z M8 3v6h8V3 M8 21v-8h8v8',
  close: 'M5 5l14 14M19 5 5 19',
  lock: 'M5 10h14v11H5Z M8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  feather: 'M2 22 16 8 M7 17v-7L15 2h7v7l-3 3h-4l2 2-4 4H6',
  bolt: 'M14 2 4 14h7l-2 8 11-13h-7Z',
  pause: 'M7 5v14M17 5v14',
};
export function icon(key: keyof typeof symbols) {
  return `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[key]}"/></svg>`;
}
export const crest = `<svg viewBox="0 0 240 70" aria-hidden="true" class="crest" fill="none" stroke="currentColor">
<path d="M0 35h90m60 0h90M51 39h41m56 0h41M69 31h18m66 0h18"/>
<circle cx="120" cy="35" r="25" stroke-dasharray="32 7" stroke-width="1.2"/><circle cx="120" cy="35" r="20" stroke-width=".6"/>
<path d="M120 1 130 35 120 69 110 35Z M90 35 120 28 150 35 120 42Z" />
<path fill="currentColor" stroke="none" d="M120 7 124 31 146 35 124 39 120 63 116 39 94 35 116 31Z M70 35l5-3 5 3-5 3Z M160 35l5-3 5 3-5 3Z"/>
<path d="M103 18 137 52M103 52 137 18" stroke-width=".7"/></svg>`;

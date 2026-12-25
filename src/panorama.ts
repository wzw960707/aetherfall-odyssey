// Layered, deterministic title illustration. Render once, independent of WebGL.
import { randomSequence } from './levels';
export function panorama(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!;
  const rng = randomSequence(118734);
  const R = (a: number, b: number) => a + (b - a) * rng();
  const tau = Math.PI * 2;
  const scale = Math.min(1.6, Math.max(1, (innerWidth * devicePixelRatio) / 1600));
  canvas.width = 1600 * scale;
  canvas.height = 900 * scale;
  c.scale(scale, scale);
  type Ink = string | CanvasGradient;
  function paint(fill: Ink, stroke?: string, w = 1) {
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = w;
      c.stroke();
    }
  }
  function disk(x: number, y: number, r: number, ink: Ink, ry = r) {
    c.beginPath();
    c.ellipse(x, y, r, ry, 0, 0, tau);
    paint(ink);
  }
  function line(x: number, y: number, x2: number, y2: number, ink: Ink, w = 1) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x2, y2);
    c.strokeStyle = ink;
    c.lineWidth = w;
    c.stroke();
  }
  function path(d: string, ink: Ink, stroke?: string, w = 1) {
    const p = new Path2D(d);
    c.fillStyle = ink;
    c.fill(p);
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = w;
      c.stroke(p);
    }
  }
  function poly(points: number[], fill: Ink, stroke?: string, w = 1) {
    c.beginPath();
    c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.closePath();
    paint(fill, stroke, w);
  }
  function grad(g: CanvasGradient, colors: string[]) {
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function vertical(y: number, end: number, ...colors: string[]) {
    return grad(c.createLinearGradient(0, y, 0, end), colors);
  }
  function glow(x: number, y: number, r: number, color: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + '00');
    disk(x, y, r, g);
  }
  function arc(x: number, y: number, r: number, start: number, end: number, ink: Ink, w = 1) {
    c.beginPath();
    c.arc(x, y, r, start, end);
    c.lineWidth = w;
    c.strokeStyle = ink;
    c.stroke();
  }
  function star(x: number, y: number, r: number, ink: string) {
    const a = r * 0.18;
    poly(
      [
        x,
        y - r * 1.6,
        x + a,
        y - a,
        x + r,
        y,
        x + a,
        y + a,
        x,
        y + r * 1.6,
        x - a,
        y + a,
        x - r,
        y,
        x - a,
        y - a,
      ],
      ink,
    );
  }
  c.fillStyle = vertical(
    0,
    815,
    '#071831',
    '#124571',
    '#3888b0',
    '#85ced9',
    '#ffe8bc',
    '#7db8c9',
    '#31628b',
  );
  c.fillRect(0, 0, 1600, 900);
  glow(1025, 474, 560, '#ffeed097');
  glow(970, 458, 265, '#ffe5b5ee');
  // The outer orbit and its broken satellite tracks
  const sx = 1058,
    sy = 294;
  c.save();
  c.translate(sx, sy);
  const sphere = c.createLinearGradient(-125, -164, 95, 182);
  disk(0, 0, 177, grad(sphere, ['#b8efff82', '#7ab3cf20', '#d4edee09']));
  arc(0, 0, 177, 2.95, 5.71, '#dcffff80', 1.4);
  arc(0, 0, 215, -2.92, 0.62, '#efebcc58');
  arc(0, 0, 273, 3.42, 5.86, '#efebcc35');
  c.rotate(-0.39);
  c.scale(1, 0.24);
  arc(0, 0, 366, -1.16, 4.03, '#d2f6ffc4', 2);
  arc(0, 0, 374, -1.12, 4.07, '#d2f6ff60', 2);
  c.restore();
  for (let i = 0; i < 1750; i++) {
    const x = R(0, 1600),
      y = R(0, 510);
    c.globalAlpha = R(0.13, 1) * (1 - y / 560);
    disk(x, y, R(0.15, 1.15), '#edfaff');
    if (i % 60 === 0) {
      glow(x, y, 10, '#f7f3c979');
      star(x, y, R(2, 4), '#ffffe9');
    }
  }
  c.globalAlpha = 1;
  for (const [x, y, len] of [
    [746, 232, 242],
    [978, 118, 110],
    [1348, 166, 205],
    [583, 245, 98],
    [1248, 329, 89],
  ]) {
    const g = grad(c.createLinearGradient(x, y, x + len, y - len * 0.59), [
      '#fffbd5fa',
      '#b7ebff47',
      '#90efff00',
    ]);
    line(x, y, x + len, y - len * 0.59, g, 1.6);
    glow(x, y, 9, '#c5f6ffbd');
    star(x, y, 3, '#fffdea');
  }
  // Wind-stretched bands of vapour with rim-lit edges
  function cloud(x: number, y: number, w: number, h: number, top: string, bottom: string) {
    const ink = vertical(y - h, y + h * 0.37, top, bottom);
    for (let j = 0; j < 58; j++) {
      const dx = R(-1, 1),
        a = R(0.12, 0.68) * (1 - dx * dx);
      const px = x + dx * w * 0.85,
        py = y - h * a * 0.65;
      disk(px, py, R(0.08, 0.42) * w, ink, h * a);
      disk(px, py + h * a * 0.46, w * R(0.1, 0.74), top, R(0.3, 2.8));
    }
  }
  for (let i = 0; i < 32; i++)
    cloud(R(460, 1680), R(260, 550), R(68, 234), R(3, 24), '#fff7de48', '#fff9ec02');
  for (let i = 0; i < 7; i++) cloud(i * 323, 498 + R(-42, 45), 245, R(46, 96), '#fff3d8', '#ffecd008');
  function ridge(y: number, height: number, top: string, bottom: string) {
    const pts = [0, 920];
    let t = 0;
    for (let i = 0; i <= 1610; i += 5) {
      t = t * 0.86 + R(-0.13, 0.13);
      pts.push(i, y - height * (t + Math.sin(i * 0.011) * 0.39 + Math.sin(i * 0.043) * 0.15 + 0.5));
    }
    poly([...pts, 1610, 925], vertical(y - height, y + 105, top, bottom));
  }
  ridge(612, 125, '#6394ad', '#e8ead9');
  for (let i = 0; i < 8; i++) cloud(i * 262, 611 + R(-26, 25), 208, 62, '#fff2ce', '#bed9dc17');
  ridge(716, 120, '#4880a1', '#a3d8dd');
  function tree(x: number, y: number, h: number, ink: string) {
    line(x, y, x, y - h, ink, h * 0.033);
    for (let i = 0; i < 10; i++) {
      const w = h * R(0.048, 0.16) * (1 - i * 0.065),
        b = y - (0.1 + i * 0.076) * h;
      poly([x - w, b, x, b - h * 0.245, x + w * 0.83, b - h * 0.03, x, b - h * 0.07], ink);
    }
  }
  function stone(x: number, y: number, w: number, h: number, dark: string, lit: string, cap: string) {
    const pts = [
      x - w * 0.52,
      y - h * 0.15,
      x - w * 0.14,
      y - h * 0.7,
      x + w * 0.39,
      y - h * 0.35,
      x + w * 0.52,
      y + h * 0.24,
      x + w * 0.14,
      y + h,
      x - w * 0.5,
      y + h * 0.54,
    ];
    poly(pts, dark);
    poly(
      [
        x - w * 0.52,
        y - h * 0.15,
        x - w * 0.14,
        y - h * 0.7,
        x + w * 0.39,
        y - h * 0.35,
        x,
        y - h * 0.16,
        x - w * 0.23,
        y + h * 0.59,
        x - w * 0.5,
        y + h * 0.54,
      ],
      lit,
    );
    poly(
      [
        x - w * 0.52,
        y - h * 0.15,
        x - w * 0.14,
        y - h * 0.7,
        x + w * 0.39,
        y - h * 0.35,
        x + 0.1 * w,
        y - h * 0.29,
      ],
      cap,
    );
  }
  function island(
    x: number,
    y: number,
    w: number,
    h: number,
    deep: string,
    mid: string,
    pale: string,
    trees = true,
  ) {
    poly(
      [x - w, y, x + w, y, x + w * 0.63, y + h * 0.46, x - w * 0.14, y + h, x - w * 0.75, y + h * 0.43],
      mid,
    );
    for (let i = 0; i < 93; i++) {
      const u = R(-1, 1),
        dx = x + u * w,
        len = h * R(0.38, 1.2) * (1 - Math.abs(u) * 0.67);
      const k = w * R(0.016, 0.165),
        plane = R(-0.13, 0.09) * w;
      poly(
        [dx - k, y + plane, dx + k, y + plane * 0.4, dx + k * 0.52, y + len * 0.67, dx - k * 0.36, y + len],
        rng() > 0.48 ? mid : deep,
      );
      poly([dx - k, y + plane, dx, y + plane, dx - k * 0.36, y + len], rng() > 0.5 ? pale : mid);
      if (i % 3 === 0) {
        stone(dx, y + plane, k * 2.1, k * 1.53, deep, mid, pale);
        if (trees) tree(dx, y + plane, w * R(0.09, 0.36), mid);
      }
    }
    for (let i = 0; i < 32; i++) {
      const dx = R(-1.2, 1.2);
      stone(x + dx * w, y + h * R(0.25, 1.3), R(1, 5), R(2, 9), mid, mid, pale);
    }
    for (const u of [-0.61, 0.38, 0.48]) {
      const dx = x + w * u,
        dy = y + w * 0.03;
      for (let j = 0; j < 14; j++) {
        const t = R(-0.045, 0.045) * w;
        const g = vertical(dy, dy + h * R(1.25, 2.85), '#efffffee', '#a1faff8f', '#b3efff00');
        line(dx + t, dy + R(0, 8), dx + t * 0.88 + 4, dy + h * 3, g, R(0.3, 1.7));
      }
    }
  }
  island(641, 390, 69, 102, '#466987', '#628ca4', '#91babc');
  island(1361, 395, 62, 120, '#437290', '#7090a2', '#bbc1b5');
  island(885, 472, 27, 47, '#7291a4', '#8aa6b1', '#d3d6c2', false);
  island(1280, 252, 22, 43, '#5785a6', '#86adc4', '#b0c6be', false);
  for (let i = 0; i < 5; i++) cloud(540 + i * 297, 704 + R(-50, 60), 283, 87, '#f6e8cb', '#74b8ce37');
  // Golden astrolabe around the central spire
  glow(sx, 340, 197, '#fff4bfbd');
  c.save();
  c.translate(sx, sy);
  for (const r of [106, 113, 119, 130, 136]) {
    arc(0, 0, r, -3.36, 0.25, '#fff1be', r === 119 ? 4 : 1.15);
    arc(0, 0, r, 2.14, 2.81, '#ffd683', 2);
    arc(0, 0, r, 0.37, 1, '#ffd683', 2);
  }
  for (let i = 0; i < 72; i++) {
    c.rotate(tau / 72);
    if (i > 21 && i < 51) continue;
    line(0, -120, 0, i % 6 === 0 ? -148 : -126, '#ffecb3', i % 6 === 0 ? 2 : 0.8);
    if (i % 6 === 0) star(0, -136, 6, '#fffbd6');
  }
  c.restore();
  island(sx, 394, 106, 173, '#314762', '#4b647a', '#769497');
  function spire(x: number, base: number, h: number, w: number, shade: string, lit: string) {
    c.fillStyle = shade;
    c.fillRect(x - w / 2, base - h * 0.63, w, h * 0.63);
    c.fillStyle = lit;
    c.fillRect(x - w / 2, base - h * 0.63, w * 0.32, h * 0.63);
    poly(
      [
        x - w * 0.64,
        base - h * 0.62,
        x - w * 0.2,
        base - h * 0.82,
        x,
        base - h,
        x + w * 0.28,
        base - h * 0.8,
        x + w * 0.6,
        base - h * 0.62,
      ],
      shade,
    );
    poly([x - w * 0.64, base - h * 0.62, x, base - h, x - w * 0.13, base - h * 0.62], '#efcf99');
    for (const f of [0.62, 0.46, 0.28, 0.15]) {
      line(x - w * 0.62, base - h * f, x + w * 0.62, base - h * f, shade, w * 0.18);
      line(x - w * 0.62, base - h * f - 1, x + w * 0.16, base - h * f - 1, '#ffe3a4', 1);
      line(x, base - h * f + 3, x, base - h * f + h * 0.068, '#ffe99e', 1.4);
    }
    line(x, base - h, x, base - h - 10, '#fff7d3');
    disk(x, base - h - 10, 1.75, '#ffefb1');
  }
  for (let i = 0; i < 21; i++) {
    const dx = R(-85, 83);
    spire(sx + dx, 392 - R(0, 14), R(32, 121) * (1 - Math.abs(dx) * 0.006), R(7, 18), '#5e7286', '#ecdbaf');
  }
  for (const side of [-1, 1]) {
    spire(sx + side * 42, 388, 124, 14, '#385578', '#f1d497');
    spire(sx + side * 61, 394, 86, 11, '#304660', '#d6c494');
    spire(sx + side * 19, 394, 154, 18, '#455e78', '#edddad');
  }
  spire(sx, 396, 218, 29, '#2a435d', '#dfc491');
  line(sx, 275, sx, 16, vertical(16, 243, '#ffefc700', '#fff9d6', '#fff3bd'), 1.6);
  star(sx, 161, 15, '#fffad2');
  glow(sx, 161, 35, '#ffeda4bc');
  glow(sx - 45, 379, 93, '#ffdf9b7a');
  for (let i = 0; i < 13; i++) {
    const x = R(722, 950),
      y = R(324, 430),
      w = R(3, 12);
    poly(
      [
        x - w,
        y - w * 0.26,
        x - 2,
        y - 1,
        x,
        y,
        x + w * 0.5,
        y - w * 0.55,
        x + w,
        y - w * 0.55,
        x + w * 0.46,
        y - w * 0.39,
        x,
        y + 2,
      ],
      '#345069',
    );
  }

  // Foreground ruins, broken columns, cypresses
  for (const [x, y, h, w] of [
    [1484, 436, 194, 40],
    [1555, 421, 335, 65],
    [1616, 348, 322, 66],
    [504, 587, 338, 66],
    [590, 590, 151, 38],
  ]) {
    const top = y - h;
    poly(
      [
        x - w * 0.48,
        y,
        x - w * 0.48,
        top + 18,
        x - w * 0.31,
        top + 5,
        x + w * 0.08,
        top + 12,
        x + w * 0.45,
        top,
        x + w * 0.5,
        y,
      ],
      '#1b3855',
    );
    c.fillStyle = '#335675';
    c.fillRect(x - w * 0.49, top + 16, w * 0.18, h - 16);
    for (const u of [0.15, 0.35, 0.9]) {
      line(x - w * 0.65, top + h * u, x + w * 0.63, top + h * u, '#0e2a45', w * 0.21);
      line(x - w * 0.65, top + h * u, x - w * 0.18, top + h * u, '#6b8c99', w * 0.12);
    }
    for (let i = 0; i < 10; i++)
      line(x + R(-0.38, 0.39) * w, top + R(24, 40), x + R(-0.42, 0.44) * w, y, '#030f2524', R(1, 3));
  }
  island(1610, 405, 178, 362, '#102740', '#23445b', '#477586');
  island(495, 579, 168, 317, '#0e263f', '#183954', '#507588');
  for (let i = 0; i < 11; i++) {
    const x = R(1380, 1655);
    tree(x, 730, R(76, 197), '#17334e');
  }
  ridge(894, 148, '#2e5677', '#173451');
  path(
    'M610 945L806 834 865 806 921 812 1006 773 1048 728 1120 720 1166 696 1196 697 1231 670 1328 666 1416 626 1475 650 1600 586 1610 930Z',
    '#09152b',
  );
  for (let i = 0; i < 225; i++) {
    const x = R(825, 1660),
      y = 797 - (x - 820) * 0.295 + R(0, 165);
    const w = R(17, 112);
    stone(x, y, w, w * 0.43, '#0a172d', '#11223b', '#213c52');
  }
  for (let i = 0; i < 2250; i++) {
    const x = R(835, 1645),
      y = 806 - (x - 820) * 0.295 + R(-19, 86) + Math.sin(x * 0.03) * 12;
    const h = R(2, 32);
    const ink = ['#101e34', '#18324a', '#2a505d', '#203f54', '#0a192d'][i % 5];
    poly([x, y, x + R(-8, 19), y - h, x + R(2, 7), y + 3], ink);
    if (i % 9 === 0) disk(x, y - h, R(0.7, 2.8), i % 3 === 1 ? '#a2ceea' : '#ecbb71', 1.2);
  }
  stone(1168, 768, 267, 71, '#0c192d', '#16263a', '#506167');
  path('M1026 737L1096 708 1241 704 1291 739 1162 725Z', '#283d4d');
  line(1027, 737, 1097, 708, '#f6cb92', 2.2);
  // Warden, seen from the back. Local origin at the feet.
  c.save();
  c.translate(1167, 718);
  c.scale(1.04, 1.04);
  const dark = '#070f23',
    gold = '#dfa65e',
    rim = '#ffe7af',
    blue = '#20314c';
  path('M-23 -108L-4 -106 -12 -52 -22 -10 -23 -1 -50 -1 -48 -7 -37 -13 -34 -42Z', dark, rim, 1.4);
  path('M1 -108L21 -100 25 -65 33 -48 36 -11 45 -5 45 0 21 0 19 -12 9 -54 -5 -86Z', dark, gold);
  path('M-34 -56L-26 -69 -14 -57 -21 -25 -31 -14Z M14 -59 L24 -66 31 -51 32 -22 24 -31Z', blue, gold);
  path('M-37 -48L-28 -39 -16 -52 M16 -50L27 -44 34 -51', dark, gold);
  path('M-26 -202L-49 -190 -45 -166 -56 -138 -49 -124 -39 -129 -24 -165Z', blue, rim, 1.2);
  path('M-50 -166L-34 -164 -44 -138 -52 -134Z', dark, gold);
  path(
    'M-14 -211L-41 -196 -33 -170 -24 -143 -46 -62 -14 -87 -2 -116 21 -75 57 -85 26 -143 32 -188 13 -206Z',
    blue,
    rim,
    1.2,
  );
  path('M-34 -191 L-25 -144 -39 -75 -19 -94 0 -128 13 -119 49 -86 21 -139 27 -189Z', dark, gold);
  path('M-28 -193 L-22 -161 -1 -140 22 -161 24 -191 0 -165Z', '#294964', gold);
  path('M-15 -171L-1 -194 13 -171 -1 -150Z', dark, gold, 1.6);
  star(-1, -172, 7, '#91edff');
  glow(-1, -172, 18, '#5cd5ff94');
  path('M-27 -145 L22 -140 26 -133 -29 -138Z', '#82513b', gold);
  path(
    'M-45 -198L-25 -209 -18 -196 -34 -181 -54 -187Z M16 -202L37 -195 46 -176 26 -179 17 -192Z',
    blue,
    rim,
  );
  path(
    'M18 -198 Q72 -209 125 -165 T264 -162 L245 -150 Q272 -151 309 -181 Q261 -114 206 -126 Q150 -122 109 -142 Q172 -98 234 -102 Q192 -68 123 -95 Q190 -51 257 -86 Q211 -24 133 -55 Q65 -75 29 -60 Q49 -94 20 -147Z',
    vertical(-204, -48, '#ff9960', '#e34c3a', '#ab2a35', '#580f29'),
    '#ff9b56',
  );
  path(
    'M38 -186Q89 -160 90 -135 Q122 -87 192 -86 Q127 -78 104 -100 Q48 -128 38 -186 M43 -164Q81 -75 153 -62 Q77 -65 71 -66 L47 -74Z',
    '#791b32',
  );
  path('M81 -185 Q173 -92 268 -148 Q208 -92 81 -185 M32 -157Q71 -75 104 -64 Q45 -83 32 -157', '#ff9553');
  path('M27 -179L40 -179 49 -146 52 -128 42 -121 32 -142Z', blue, gold);
  path('M36 -156L51 -164 54 -136 44 -127Z', dark, gold);
  path('M36 -144 L116 -16 121 -2 108 -14 30 -141Z', '#a9ffff', '#e0ffff');
  line(48, -125, 120, -3, '#3bd9ff77', 8);
  line(49, -125, 119, -5, '#fffaf1', 1.6);
  line(38, -101, 72, -123, gold, 4);
  disk(48, -125, 7, dark);
  disk(48, -124, 3, '#79f1ff');
  path('M-23 -209L-22 -224 -16 -234 5 -234 13 -224 11 -205 -11 -195Z', dark);
  path(
    'M-25 -217L-32 -227 -27 -226 -31 -239 -24 -236 -24 -248 -14 -243 -9 -252 0 -249 15 -253 12 -247 31 -242 20 -240 34 -228 19 -231 26 -217 17 -222 19 -206 9 -214 4 -203 -1 -211 -7 -201 -14 -218 -20 -209Z',
    vertical(-253, -202, '#fff5dc', '#cfdfeb', '#7792b6'),
    rim,
    1.15,
  );
  path(
    'M-16 -233L-9 -216 -9 -226 4 -208 0 -226 15 -214 8 -236 22 -232 6 -246 9 -235 -7 -242 -3 -229Z',
    '#93a7c7',
  );
  path('M-25 -211Q1 -198 19 -214 L27 -201 4 -189 -28 -200Z', '#b92327', '#ffc078', 1.1);
  path(
    'M-19 -207Q21 -201 43 -219 Q88 -253 135 -235 Q95 -244 65 -218 Q112 -247 193 -207 Q134 -227 87 -201 Q52 -183 -19 -207Z',
    '#fd5d36',
    '#ffbf63',
  );
  c.restore();
  for (let i = 0; i < 280; i++) {
    const x = R(70, 1595),
      y = R(235, 900),
      r = R(0.4, 2.3);
    glow(x, y, r * 5, '#ffb35266');
    disk(x, y, r, '#ffdd99', r * 0.72);
  }
  c.fillStyle = grad(c.createLinearGradient(0, 0, 938, 0), [
    '#050e20ff',
    '#06162bee',
    '#061229c7',
    '#05132566',
    '#07132900',
  ]);
  c.fillRect(0, 0, 1600, 900);
  c.fillStyle = vertical(713, 900, '#040c1b00', '#040b19de');
  c.fillRect(0, 713, 1600, 187);
}

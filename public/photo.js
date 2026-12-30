// Photo -> vêtement détouré, centré sur fond transparent.
import { COLORS } from './logic.js';
let worker, seq = 0; const wait = new Map();
function cut(img, kind, note) {
  if (!worker) {
    worker = new Worker(new URL('./cut.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = wait.get(data.id); if (!w) return; if (data.load != null) return w.note(data.load); wait.delete(data.id); data.error ? w.no(new Error(data.error)) : w.ok(data.alpha); };
    worker.onerror = e => { e.preventDefault?.(); for (const w of wait.values()) w.no(new Error('worker')); wait.clear(); worker = null; };
  }
  return new Promise((ok, no) => { const id = ++seq; wait.set(id, { ok, no, note }); worker.postMessage({ id, px: img.data, w: img.width, h: img.height, kind }); });
}
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ctx = c => c.getContext('2d', { willReadFrequently: true });

// crop : zone à garder, en fractions de la photo.
export async function open(file, [x0, y0, x1, y1] = [0, 0, 1, 1]) {
  const im = new Image(), u = URL.createObjectURL(file);
  try { im.src = u; await im.decode(); const w = (x1 - x0) * im.naturalWidth, h = (y1 - y0) * im.naturalHeight, k = Math.min(1, 1000 / Math.max(w, h)), c = canvas(Math.round(w * k), Math.round(h * k)); ctx(c).drawImage(im, x0 * im.naturalWidth, y0 * im.naturalHeight, w, h, 0, 0, c.width, c.height);
    return { img: ctx(c).getImageData(0, 0, c.width, c.height), scale: k, alpha: null, whole: false, fix: null, auto: true, rot: 0, light: 0, warm: 0, undo: [] };
  } finally { URL.revokeObjectURL(u); }
}
export async function autoCut(p, kind = 'rapide', note = () => {}) {
  const { data } = p.img, n = data.length / 4; let clear = 0;
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 250) clear++;
  // Image déjà détourée (par exemple « Copier le sujet » sur iPhone) : on garde sa transparence.
  p.alpha = clear > n * .02 && kind === 'rapide' ? Uint8ClampedArray.from({ length: n }, (_, i) => data[i * 4 + 3]) : await cut(p.img, kind, note);
  p.undo = [];
}
// Part du masque qui hésite entre vêtement et fond ; 1 si presque rien n'est reconnu.
function doubt(a) { let on = 0, soft = 0; for (const v of a) if (v > 30) { on++; if (v < 225) soft++; } return on < a.length * .01 ? 1 : soft / on; }
const area = a => { let n = 0; for (const v of a) if (v > 128) n++; return n; };
// De la photo brute au vêtement présentable. Ne refuse que les fichiers illisibles : si le fond résiste, la photo entière est gardée (whole).
export async function prepare(file, note) {
  let p = await open(file), kind = 'rapide';
  const attempt = async (q, k) => { try { await autoCut(q, k, note); return true; } catch (e) { console.warn(e); return false; } };
  if (!await attempt(p, kind) || doubt(p.alpha) > UNSURE) { const quick = p.alpha; if (await attempt(p, 'precis') && doubt(p.alpha) < 1) kind = 'precis'; else p.alpha = quick; }
  if (!p.alpha || doubt(p.alpha) === 1) { p.alpha = new Uint8ClampedArray(p.img.width * p.img.height).fill(255); p.whole = true; return p; }
  // Vêtement petit dans la photo : on repart de l'original, cadré dessus, pour retrouver du détail.
  const { width: w, height: h } = p.img, [x0, y0, x1, y1] = bounds(p.alpha, w, h), m = Math.max(x1 - x0, y1 - y0);
  if (m < 600 && p.scale < 1) {
    const b = [Math.max(0, (x0 - m * .15) / w), Math.max(0, (y0 - m * .15) / h), Math.min(1, (x1 + m * .15) / w), Math.min(1, (y1 + m * .15) / h)], q = await open(file, b);
    if (await attempt(q, kind)) { const r = area(q.alpha) / area(p.alpha) * (p.scale / q.scale) ** 2; if (r > .7 && r < 1.4) p = q; }
  }
  balance(p); p.rot = tilt(p); return p;
}
const UNSURE = .2;
// Lumière et couleurs : un fond clair et presque gris sert de repère pour le blanc ; une photo sombre est éclaircie.
export function balance(p) {
  const { data } = p.img, bg = [[], [], []], lum = []; p.fix = null;
  for (let i = 0; i < p.alpha.length; i += 7) { const k = i * 4; if (data[k + 3] < 250) return; lum.push(data[k] * .3 + data[k + 1] * .59 + data[k + 2] * .11); if (p.alpha[i] < 8) for (let j = 0; j < 3; j++) bg[j].push(data[k + j]); }
  const at = (l, q) => l.sort((a, b) => a - b)[l.length * q | 0], m = bg.map(l => at(l, .5)), mean = (m[0] + m[1] + m[2]) / 3;
  const plain = bg[0].length > lum.length * .05 && mean > 70 && (Math.max(...m) - Math.min(...m)) / Math.max(...m) < .45;
  const white = m.map(v => plain ? 1 + (Math.max(.75, Math.min(1.5, mean / v)) - 1) * .95 : 1), gain = Math.max(1, Math.min(2.4, 232 / Math.max(1, at(lum, .98)))) ** (plain ? 1 : .6); // sans repère, prudence : un pull gris doit rester gris
  if (gain > 1.08 || white.some(v => Math.abs(v - 1) > .03)) p.fix = { white, gain };
}
// Angle qui remet le vêtement droit, d'après la symétrie de sa forme. 0 s'il n'est pas assez symétrique (chaussure de profil, sac de biais).
export function tilt(p) {
  const { width: w, height: h } = p.img, s = Math.max(w, h) / 120, W = Math.ceil(w / s), H = Math.ceil(h / s), on = new Uint8Array(W * H), pts = []; let cx = 0, cy = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p.alpha[Math.min(h - 1, y * s | 0) * w + Math.min(w - 1, x * s | 0)] > 128) { on[y * W + x] = 1; pts.push([x, y]); cx += x; cy += y; }
  if (!pts.length) return 0; cx /= pts.length; cy /= pts.length;
  const mirror = deg => { const a = deg * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a); let n = 0; for (const [x, y] of pts) { const u = x - cx, v = y - cy, d = 2 * (u * dx + v * dy), X = Math.round(cx + d * dx - u), Y = Math.round(cy + d * dy - v); if (X >= 0 && X < W && Y >= 0 && Y < H && on[Y * W + X]) n++; } return n / pts.length; };
  let best = 0, top = mirror(0); const flat = top; for (let a = -35; a <= 35; a++) { const v = mirror(a); if (v > top) { top = v; best = a; } }
  return Math.abs(best) >= 3 && top > .86 && top - flat > .03 ? -best : 0;
}
// Table de correction par canal : réglage automatique, puis luminosité et chaleur choisies à la main.
function tables(p) {
  const f = p.auto && p.fix, e = 2 ** (-p.light / 60), m = [1 + p.warm / 250, 1, 1 - p.warm / 250]; if (!f && !p.light && !p.warm) return null;
  // Au-delà de 85 %, la courbe s'arrondit pour ne pas brûler les clairs.
  const soft = v => v < .85 ? v : 1 - .15 * Math.exp((.85 - v) / .15);
  return m.map((k, j) => Uint8ClampedArray.from({ length: 256 }, (_, i) => 255 * (f ? soft(i / 255 * f.white[j] * f.gain) : i / 255) ** e * k));
}
export function bounds(a, w, h, t = 40) { let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] > t) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; } return x1 > x0 ? [x0, y0, x1, y1] : [0, 0, w, h]; }

// Remplace la couleur des pixels de bord par celle du tissu voisin, pour éviter un liseré du fond.
function clean(p) {
  const { width: w, height: h, data } = p.img, out = new ImageData(new Uint8ClampedArray(data), w, h), o = out.data, a = p.alpha, good = Uint8Array.from(a, v => v > 235 ? 1 : 0); let edge = [];
  for (let i = 0; i < a.length; i++) if (a[i] > 4 && !good[i]) edge.push(i);
  for (let pass = 0; pass < 8 && edge.length; pass++) {
    const rest = [], done = [];
    for (const i of edge) { const x = i % w; let r = 0, g = 0, b = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * w + dx; if (x + dx < 0 || x + dx >= w || j < 0 || j >= a.length || !good[j]) continue; r += o[j * 4]; g += o[j * 4 + 1]; b += o[j * 4 + 2]; c++; }
      if (c) { o[i * 4] = r / c; o[i * 4 + 1] = g / c; o[i * 4 + 2] = b / c; done.push(i); } else rest.push(i); }
    for (const i of done) good[i] = 1; edge = rest;
  }
  for (let i = 0; i < a.length; i++) o[i * 4 + 3] = a[i];
  return out;
}
export function compose(p, size = 640, bg) {
  const { width: w, height: h } = p.img, c = canvas(w, h); ctx(c).putImageData(clean(p), 0, 0);
  const D = Math.ceil(Math.hypot(w, h)), t = canvas(D, D), q = ctx(t); q.translate(D / 2, D / 2); q.rotate(p.rot * Math.PI / 180); q.drawImage(c, -w / 2, -h / 2);
  const td = q.getImageData(0, 0, D, D).data, al = new Uint8Array(D * D); for (let i = 0; i < al.length; i++) al[i] = td[i * 4 + 3];
  const [x0, y0, x1, y1] = bounds(al, D, D), bw = x1 - x0, bh = y1 - y0, k = size * .93 / Math.max(bw, bh), o = canvas(size, size), g = ctx(o);
  g.imageSmoothingQuality = 'high'; g.drawImage(t, x0, y0, bw, bh, (size - bw * k) / 2, (size - bh * k) / 2, bw * k, bh * k);
  const lut = tables(p); if (lut) { const d = g.getImageData(0, 0, size, size), v = d.data;
    for (let i = 0; i < v.length; i += 4) for (let j = 0; j < 3; j++) v[i + j] = lut[j][v[i + j]]; g.putImageData(d, 0, 0); }
  if (bg) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = bg; g.fillRect(0, 0, size, size); }
  return o;
}
const blob = (c, t, q) => new Promise(r => c.toBlob(r, t, q));
export async function finish(p) { const c = compose(p), b = await blob(c, 'image/webp', .88); return b?.type === 'image/webp' ? b : blob(c, 'image/png'); }
export const forClaude = p => compose(p, 384, '#f6f6f6').toDataURL('image/jpeg', .8).split(',')[1];
// Ce que reçoit l'IA de boutique : la photo d'origine, plus parlante que le détourage, sauf si tu as retouché le contour toi-même.
export function forShop(p) {
  if (p.undo.length) return compose(p, 1000, '#fff').toDataURL('image/jpeg', .92).split(',')[1];
  const { width: w, height: h, data } = p.img, c = canvas(w, h), im = new ImageData(new Uint8ClampedArray(data), w, h), v = im.data, t = tables(p), g = ctx(c);
  if (t) for (let i = 0; i < v.length; i += 4) for (let j = 0; j < 3; j++) v[i + j] = t[j][v[i + j]];
  g.putImageData(im, 0, 0); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  return c.toDataURL('image/jpeg', .92).split(',')[1];
}
export async function fromShop(png) { const p = await open(await (await fetch('data:image/png;base64,' + png)).blob()); await autoCut(p); return p; }
export function mainColor(p) {
  const hex = Object.entries(COLORS).filter(([, v]) => v[0] === '#').map(([k, v]) => [k, [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16))]), n = {}, d = p.img.data, t = tables(p), v = (i, j) => t ? t[j][d[i * 4 + j]] : d[i * 4 + j]; let best = 'noir';
  for (let i = 0; i < p.alpha.length; i += 37) if (p.alpha[i] > 200) { let m = 1e9, k; for (const [name, c] of hex) { const e = (c[0] - v(i, 0)) ** 2 + (c[1] - v(i, 1)) ** 2 + (c[2] - v(i, 2)) ** 2; if (e < m) { m = e; k = name; } } n[k] = (n[k] ?? 0) + 1; if (n[k] > (n[best] ?? 0)) best = k; }
  return best;
}

// Retouche au doigt : gomme ou restaure le masque.
export function brush(cv, p, opt) {
  const { width: w, height: h, data } = p.img, [bx0, by0, bx1, by1] = bounds(p.alpha, w, h), mx = (bx1 - bx0) * .12 + 10, my = (by1 - by0) * .12 + 10;
  const X = Math.max(0, bx0 - mx | 0), Y = Math.max(0, by0 - my | 0), W = Math.min(w, Math.ceil(bx1 + mx)) - X, H = Math.min(h, Math.ceil(by1 + my)) - Y;
  cv.width = W; cv.height = H; const g = ctx(cv);
  const draw = (x0 = 0, y0 = 0, x1 = W, y1 = H) => { x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1)); if (x1 <= x0 || y1 <= y0) return;
    const im = g.createImageData(x1 - x0, y1 - y0); let k = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, k += 4) { const i = (y + Y) * w + x + X, a = Math.max(.2, p.alpha[i] / 255); for (let j = 0; j < 3; j++) im.data[k + j] = data[i * 4 + j] * a + 246 * (1 - a); im.data[k + 3] = 255; }
    g.putImageData(im, x0, y0); };
  draw(); let last;
  const at = e => { const r = cv.getBoundingClientRect(), s = Math.min(r.width / W, r.height / H); return [(e.clientX - r.left - (r.width - W * s) / 2) / s, (e.clientY - r.top - (r.height - H * s) / 2) / s]; };
  const dab = (x, y) => { const R = opt.size * Math.max(W, H) / 400; for (let j = Math.max(0, y - R | 0); j < Math.min(H, y + R); j++) for (let i = Math.max(0, x - R | 0); i < Math.min(W, x + R); i++) { const q = Math.hypot(i - x, j - y) / R; if (q > 1) continue; const f = Math.min(1, (1 - q) * 4) * 255, k = (j + Y) * w + i + X; p.alpha[k] = opt.mode === 'gomme' ? Math.min(p.alpha[k], 255 - f) : Math.max(p.alpha[k], f); } draw(x - R, y - R, x + R, y + R); };
  cv.onpointerdown = e => { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch {} p.undo.push(p.alpha.slice()); if (p.undo.length > 12) p.undo.shift(); last = at(e); dab(...last); };
  cv.onpointermove = e => { if (!last) return; const q = at(e), n = Math.ceil(Math.hypot(q[0] - last[0], q[1] - last[1]) / Math.max(2, opt.size * Math.max(W, H) / 1200)); for (let i = 1; i <= n; i++) dab(last[0] + (q[0] - last[0]) * i / n, last[1] + (q[1] - last[1]) * i / n); last = q; };
  cv.onpointerup = cv.onpointercancel = () => { last = null; };
  return { undo() { const a = p.undo.pop(); if (a) { p.alpha = a; draw(); } } };
}

// Détourage, exécuté dans un worker sur l'appareil : la photo n'est envoyée nulle part pour cette étape.
import * as ort from './m/ort.wasm.min.mjs';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./m/', import.meta.url).href;
const S = 320, MEAN = [.485, .456, .406], STD = [.229, .224, .225];
const PARTS = { rapide: ['u2netp.onnx'], precis: ['silueta-aa', 'silueta-ab'] }, SIZE = { rapide: 4574861, precis: 44173029 };
const sessions = {};

async function load(kind, note) {
  return sessions[kind] ??= (async () => {
    const out = new Uint8Array(SIZE[kind]); let at = 0;
    for (const p of PARTS[kind]) {
      const r = await fetch(new URL('./m/' + p, import.meta.url));
      if (!r.ok) throw new Error('modèle introuvable');
      const rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; out.set(value, at); at += value.length; note(at / SIZE[kind]); }
    }
    return ort.InferenceSession.create(out);
  })().catch(e => { delete sessions[kind]; throw e; });
}
// Réduit une zone de l'image en 320x320 (moyenne de surface), normalise, puis renvoie le masque 0..1.
async function run(ses, px, w, [x0, y0, x1, y1]) {
  const n = S * S, rgb = new Float32Array(3 * n), bw = x1 - x0, bh = y1 - y0; let max = 1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const ax = x0 + (x * bw / S | 0), bx = Math.max(ax + 1, x0 + ((x + 1) * bw / S | 0));
    const ay = y0 + (y * bh / S | 0), by = Math.max(ay + 1, y0 + ((y + 1) * bh / S | 0));
    let r = 0, g = 0, b = 0, c = 0;
    for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) { const k = (j * w + i) * 4; r += px[k]; g += px[k + 1]; b += px[k + 2]; c++; }
    const p = y * S + x; rgb[p] = r / c; rgb[n + p] = g / c; rgb[2 * n + p] = b / c; max = Math.max(max, r / c, g / c, b / c);
  }
  for (let c = 0; c < 3; c++) for (let p = 0; p < n; p++) rgb[c * n + p] = (rgb[c * n + p] / max - MEAN[c]) / STD[c];
  const out = (await ses.run({ [ses.inputNames[0]]: new ort.Tensor('float32', rgb, [1, 3, S, S]) }))[ses.outputNames[0]].data;
  let lo = 1, hi = 0; for (let i = 0; i < n; i++) { lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]); }
  return Float32Array.from(out.subarray(0, n), v => (v - lo) / (hi - lo || 1));
}
// Garde les grands morceaux (une paire de chaussures en fait deux), retire les miettes.
function keepLarge(m) {
  const lab = new Int32Array(m.length), size = [0], st = []; let id = 0;
  for (let i = 0; i < m.length; i++) if (m[i] > .4 && !lab[i]) {
    size[++id] = 0; st.push(i); lab[i] = id;
    while (st.length) { const p = st.pop(); size[id]++; const x = p % S;
      for (const q of [x > 0 && p - 1, x < S - 1 && p + 1, p - S, p + S]) if (q !== false && q >= 0 && q < m.length && m[q] > .4 && !lab[q]) { lab[q] = id; st.push(q); } }
  }
  const big = Math.max(...size);
  for (let i = 0; i < m.length; i++) if (lab[i] && size[lab[i]] < big * .06) m[i] = 0;
  return m;
}
function paste(m, w, h, [x0, y0, x1, y1]) {
  const a = new Float32Array(w * h), bw = x1 - x0, bh = y1 - y0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const u = Math.min(S - 1.001, Math.max(0, (x - x0 + .5) * S / bw - .5)), v = Math.min(S - 1.001, Math.max(0, (y - y0 + .5) * S / bh - .5));
    const i = u | 0, j = v | 0, fx = u - i, fy = v - j, k = j * S + i;
    a[y * w + x] = (m[k] * (1 - fx) + m[k + 1] * fx) * (1 - fy) + (m[k + S] * (1 - fx) + m[k + S + 1] * fx) * fy;
  }
  return a;
}
function box(src, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, c = 0; const b = y * w;
    for (let x = 0; x < Math.min(r, w); x++) { s += src[b + x]; c++; }
    for (let x = 0; x < w; x++) { if (x + r < w) { s += src[b + x + r]; c++; } if (x - r - 1 >= 0) { s -= src[b + x - r - 1]; c--; } t[b + x] = s / c; } }
  for (let x = 0; x < w; x++) { let s = 0, c = 0;
    for (let y = 0; y < Math.min(r, h); y++) { s += t[y * w + x]; c++; }
    for (let y = 0; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; c++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; c--; } o[y * w + x] = s / c; } }
  return o;
}
// Filtre guidé : recale le bord du masque sur le vrai bord du tissu.
function refine(a, px, w, h) {
  const n = w * h, g = new Float32Array(n), gg = new Float32Array(n), ga = new Float32Array(n), r = Math.max(3, Math.round(Math.max(w, h) / 200));
  for (let i = 0; i < n; i++) { g[i] = (px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11) / 255; gg[i] = g[i] * g[i]; ga[i] = g[i] * a[i]; }
  const mg = box(g, w, h, r), ma = box(a, w, h, r), mgg = box(gg, w, h, r), mga = box(ga, w, h, r), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) { A[i] = (mga[i] - mg[i] * ma[i]) / (mgg[i] - mg[i] * mg[i] + .0008); B[i] = ma[i] - A[i] * mg[i]; }
  const mA = box(A, w, h, r), mB = box(B, w, h, r), out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) { const v = Math.min(1, Math.max(0, (mA[i] * g[i] + mB[i] - .38) / .4)); out[i] = v * v * (3 - 2 * v) * 255; }
  return out;
}
const bounds = (m, w, h, t) => { let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x] > t) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); } return [x0, y0, x1, y1]; };
const sum = a => { let s = 0; for (const v of a) s += v; return s; };

let chain = Promise.resolve();
onmessage = ({ data: { id, px, w, h, kind } }) => { chain = chain.then(async () => {
  try {
    const ses = await load(kind, p => postMessage({ id, load: p }));
    const full = [0, 0, w, h], first = keepLarge(await run(ses, px, w, full)), b = bounds(first, S, S, .4);
    if (b[2] <= b[0]) throw new Error('vide');
    let a = paste(first, w, h, full);
    // Deuxième passage, cadré sur le vêtement : les bords sont plus fins.
    const mx = (b[2] - b[0]) * .1 + 3, my = (b[3] - b[1]) * .1 + 3;
    const z = [Math.max(0, (b[0] - mx) * w / S | 0), Math.max(0, (b[1] - my) * h / S | 0), Math.min(w, Math.ceil((b[2] + mx) * w / S)), Math.min(h, Math.ceil((b[3] + my) * h / S))];
    if ((z[2] - z[0]) * (z[3] - z[1]) < w * h * .85) {
      const a2 = paste(keepLarge(await run(ses, px, w, z)), w, h, z), q = sum(a2) / sum(a);
      if (q > .75 && q < 1.35) a = a2;
    }
    const alpha = refine(a, px, w, h);
    postMessage({ id, alpha }, [alpha.buffer]);
  } catch (e) { postMessage({ id, error: String(e?.message ?? e).slice(0, 200) }); }
}); };

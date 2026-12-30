// Règles sans interface : dates, choix de tenues, valise. Testé par tests/logic.test.mjs.
export const CATS = { haut: 'Hauts', pull: 'Pulls et sweats', veste: 'Vestes', bas: 'Pantalons', short: 'Shorts et jupes', robe: 'Robes', chaussure: 'Chaussures', sac: 'Sacs', accessoire: 'Accessoires' };
export const COLORS = { noir: '#1b1b1d', blanc: '#ffffff', gris: '#8f9094', beige: '#d9c6a5', camel: '#b98650', marron: '#6f4527', bleu: '#6ea0d8', marine: '#1f2a4d', vert: '#2f7d55', kaki: '#6f7048', jaune: '#f0c92f', orange: '#ea7a2c', rouge: '#d6252b', bordeaux: '#6d1a32', rose: '#f0a3b4', violet: '#7d55a8', multicolore: 'conic-gradient(#d6252b,#f0c92f,#2f7d55,#6ea0d8,#d6252b)' };
export const WARM = ['Toute saison', 'Été', 'Mi-saison', 'Hiver'];
export const STYLES = { casual: 'Décontracté', chic: 'Chic', sport: 'Sport', 'soirée': 'Soirée' };
export const ACTS = { ville: 'Ville', plage: 'Plage', rando: 'Randonnée', sport: 'Sport', soiree: 'Soirée', travail: 'Travail', neige: 'Neige' };
const ORDER = ['veste', 'pull', 'haut', 'robe', 'bas', 'short', 'sac', 'chaussure', 'accessoire'];

export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
export function range(a, b) { const o = []; for (let d = a; d <= b && o.length < 60; d = addDays(d, 1)) o.push(d); return o; }
export const sortLook = (ids, items) => [...ids].sort((a, b) => ORDER.indexOf(items[a].cat) - ORDER.indexOf(items[b].cat));

const NEUTRAL = new Set(['noir', 'blanc', 'gris', 'beige', 'camel', 'marine', 'marron', 'bleu']);
function score(it, look, { temp, styles, used = {} }, rnd) {
  let s = rnd() * 2;
  const want = temp >= 23 ? 1 : temp >= 12 ? 2 : 3;
  if (it.warm) s -= Math.abs(it.warm - want) * (it.cat === 'haut' || it.cat === 'sac' ? .7 : 2.2);
  if (styles?.length) s += styles.includes(it.style) ? 2.5 : -1.5;
  const bold = look.filter(x => !NEUTRAL.has(x.color));
  if (!NEUTRAL.has(it.color) && bold.length && !bold.some(x => x.color === it.color)) s -= 3;
  return s + (used[it.id] ?? 0);
}
// Compose une tenue : robe, ou haut + bas, puis couches et chaussures selon la température.
export function makeLook(items, opt = {}, rnd = Math.random) {
  const o = { temp: 18, ...opt }, list = Object.entries(items).map(([id, x]) => ({ ...x, id })), look = [];
  const pick = (cats, ok = () => true) => {
    const best = list.filter(x => cats.includes(x.cat) && !look.includes(x) && ok(x)).map(x => [score(x, look, o, rnd), x]).sort((a, b) => b[0] - a[0])[0];
    if (best) look.push(best[1]); return best?.[1];
  };
  const dress = list.some(x => x.cat === 'robe'), sep = list.some(x => x.cat === 'haut') && list.some(x => ['bas', 'short'].includes(x.cat));
  if (dress && (!sep || (o.temp >= 15 && rnd() < (o.styles?.includes('chic') ? .5 : .2)))) pick(['robe']);
  else { pick(o.temp >= 23 ? ['short', 'bas'] : o.temp >= 17 ? ['bas', 'short'] : ['bas']) || pick(['short']); pick(['haut']); }
  if (o.temp < 19) pick(['pull']);
  if (o.temp < 15 || o.rain || o.styles?.includes('chic') && o.temp < 21) pick(['veste']);
  pick(['chaussure']);
  if (o.temp < 6) pick(['accessoire'], x => x.warm === 3);
  if (o.styles?.[0] !== 'sport') pick(['sac']);
  return sortLook(look.map(x => x.id), items);
}
export const complete = (ids, items) => { const c = ids.map(i => items[i].cat); return c.includes('chaussure') && (c.includes('robe') || c.includes('haut') && (c.includes('bas') || c.includes('short'))); };

// Ce qui se lave après avoir été porté, et combien on évite de le remettre à quelques jours d'écart.
const TIRED = { haut: 6, robe: 6, pull: 2.5, bas: 2.5, short: 2.5 };
export const washable = x => x.cat in TIRED;
const wornOn = p => new Set([...(p?.items ?? []), ...(p?.soir?.items ?? [])]);
// Nombre de jours où chaque pièce a été portée, jusqu'à la date donnée comprise.
export function wearCounts(plans, until) { const n = {}; for (const [d, p] of Object.entries(plans)) if (d <= until) for (const id of wornOn(p)) n[id] = (n[id] ?? 0) + 1; return n; }
// Malus des pièces prévues dans la semaine avant ou après la date, plus fort quand c'est proche. À passer à makeLook dans used.
export function recentWear(plans, date, items) {
  const used = {};
  range(addDays(date, -7), addDays(date, 7)).forEach((d, i) => { for (const id of wornOn(plans[d])) { const w = TIRED[items[id]?.cat]; if (w) used[id] = Math.min(used[id] ?? 0, -w * (1 - Math.abs(i - 7) / 8)); } });
  return used;
}
const ACT_STYLE = { plage: ['casual'], rando: ['sport', 'casual'], sport: ['sport'], soiree: ['chic', 'soirée'], travail: ['chic'], neige: ['casual', 'sport'], ville: ['casual'] };
export function packLocally(items, trip, rnd = Math.random) {
  const dates = range(trip.start, trip.end), acts = trip.acts?.length ? trip.acts : ['ville'], used = {}, shoes = new Set(), maxShoes = trip.bag === 'cabine' ? 2 : 3;
  const days = dates.map((date, i) => {
    const act = acts[i % acts.length], temp = Math.round((trip.tmin + trip.tmax * 2) / 3), pool = {};
    for (const [id, x] of Object.entries(items)) if (x.cat !== 'chaussure' || shoes.size < maxShoes || shoes.has(id)) pool[id] = x;
    const look = makeLook(pool, { temp: ['soiree', 'travail'].includes(act) ? Math.min(temp, 22) : temp, rain: trip.rain, styles: ACT_STYLE[act], used }, rnd);
    for (const id of look) { const c = items[id].cat; if (c === 'chaussure') shoes.add(id); used[id] = c === 'haut' || c === 'robe' ? -9 : c === 'pull' ? 3 : c === 'sac' ? 12 : 4; }
    return { date, label: ACTS[act], items: look };
  });
  return { days, extras: basics(trip, dates.length), missing: [], note: '' };
}
export function basics(trip, n) {
  const a = trip.acts ?? [], e = [['Sous-vêtements', Math.min(n + 1, 10)], ['Paires de chaussettes', Math.min(n + 1, 8)], ['Pyjama', n > 8 ? 2 : 1], ['Trousse de toilette', 1], ['Chargeur de téléphone', 1], ["Papiers d'identité", 1]];
  if (trip.rain) e.push(['Parapluie', 1]);
  if (a.includes('plage')) e.push(['Maillot de bain', 2], ['Serviette de plage', 1], ['Crème solaire', 1], ['Lunettes de soleil', 1]);
  if (a.includes('rando')) e.push(['Gourde', 1], ['Chaussettes de marche', 2]);
  if (a.includes('sport')) e.push(['Tenue de sport', 1]);
  if (a.includes('neige')) e.push(['Sous-couche thermique', 2], ['Pantalon de ski', 1]);
  return e.map(([name, qty]) => ({ name, qty }));
}
// Les tenues du soir d'un voyage sont rangées par date dans trip.soirs : refaire la valise ne les efface pas.
export const packed = trip => { const m = new Map(); for (const d of trip.days ?? []) for (const id of [...d.items, ...(trip.soirs?.[d.date] ?? [])]) m.set(id, (m.get(id) ?? 0) + 1); return m; };

// Un jour planifié : { items, note } pour la journée, et soir: { items, note } s'il y a une tenue du soir.
export const slotOf = (plan, soir) => (soir ? plan?.soir : plan) ?? { items: [] };
export function withSlot(plan, soir, look) {
  const { soir: s, ...jour } = plan ?? { items: [] }, p = soir ? { ...jour, soir: look } : { ...(look ?? { items: [] }), soir: s };
  if (!p.soir?.items?.length) delete p.soir;
  return p.items.length || p.soir ? p : null;
}

// Claude reçoit des numéros courts ; on revient aux identifiants en écartant ce qui n'existe pas.
export function catalog(items) {
  const ids = Object.keys(items);
  return { text: ids.map((id, i) => { const x = items[id]; return [i + 1, x.name.replace(/[|\n]/g, ' '), x.cat, x.color, x.warm, x.style].join('|'); }).join('\n'),
    nums: some => some.map(id => ids.indexOf(id) + 1).filter(Boolean),
    back: ns => [...new Set((ns ?? []).map(n => ids[n - 1]).filter(Boolean))] };
}
export function cleanPack(ans, trip, back, items) {
  const by = new Map((ans.days ?? []).map(d => [d.date, d]));
  const days = range(trip.start, trip.end).map((date, i) => { const d = by.get(date) ?? ans.days?.[i]; return { date, label: String(d?.label ?? '').slice(0, 120), items: sortLook(back(d?.items), items) }; });
  return { days, extras: (ans.extras ?? []).slice(0, 40).map(e => ({ name: String(e.name).slice(0, 80), qty: Math.max(1, Math.min(30, e.qty | 0)) })), missing: (ans.missing ?? []).slice(0, 12).map(x => String(x).slice(0, 120)), note: String(ans.note ?? '').slice(0, 500) };
}

// Météo Open-Meteo : prévision si le départ est proche, sinon mêmes dates de l'année précédente.
export async function weather(dest, start, end, today = iso(new Date())) {
  const g = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=' + encodeURIComponent(dest))).json(), p = g.results?.[0];
  if (!p) throw new Error('lieu');
  const live = start >= today && end <= addDays(today, 15), back = s => { let y = +s.slice(0, 4), r; do r = --y + s.slice(4); while (r > addDays(today, -7)); return r.endsWith('02-29') ? r.slice(0, 8) + '28' : r; };
  let a = start, b = end; if (!live) { const n = range(start, end).length; a = back(end); b = a; a = addDays(b, 1 - n); }
  const u = live ? 'https://api.open-meteo.com/v1/forecast' : 'https://archive-api.open-meteo.com/v1/archive';
  const r = await (await fetch(`${u}?latitude=${p.latitude}&longitude=${p.longitude}&start_date=${a}&end_date=${b}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`)).json();
  const d = r.daily, av = v => { const x = v.filter(Number.isFinite); return Math.round(x.reduce((s, y) => s + y, 0) / x.length); };
  if (!d?.temperature_2m_max?.some(Number.isFinite)) throw new Error('meteo');
  const wet = d.precipitation_sum.filter(x => x > 1).length;
  return { place: [p.name, p.country].filter(Boolean).join(', '), tmin: av(d.temperature_2m_min), tmax: av(d.temperature_2m_max), rain: wet >= Math.max(1, d.precipitation_sum.length * .3), live };
}

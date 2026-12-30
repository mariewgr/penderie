import test from 'node:test'; import assert from 'node:assert/strict'; import * as L from '../public/logic.js';
// Garde-robe inventée : chaque catégorie dans chaque style et chaque saison.
const items = {}; let k = 0;
for (const cat of Object.keys(L.CATS)) for (const style of Object.keys(L.STYLES)) for (const warm of [1, 2, 3]) { const id = 'v' + String(++k).padStart(3, '0'); items[id] = { id, name: `${cat} ${style} ${warm}`, cat, style, warm, color: Object.keys(L.COLORS)[k % 17] }; }
const complete = ids => L.complete(ids, items);
test('tenues complètes à toute température', () => { for (let t = -5; t <= 35; t += 2) for (let i = 0; i < 30; i++) for (const s of ['casual', 'chic', 'sport', 'soirée']) { const l = L.makeLook(items, { temp: t, styles: [s] }); assert(complete(l), `${t} ${s} ${l.map(x => items[x].name)}`); assert.equal(new Set(l).size, l.length); } });
test('une veste quand il fait froid', () => { for (let i = 0; i < 50; i++) { const l = L.makeLook(items, { temp: 2 }); assert(l.some(x => items[x].cat === 'veste')); } });
test('valise : un jour par date, peu de chaussures', () => { for (const bag of ['cabine', 'soute']) { const r = L.packLocally(items, { start: '2026-12-29', end: '2027-01-04', tmin: 5, tmax: 12, acts: ['ville', 'soiree'], bag }); assert.equal(r.days.length, 7); assert.equal(r.days[3].date, '2027-01-01'); assert(r.days.every(d => complete(d.items))); const sh = new Set(r.days.flatMap(d => d.items).filter(i => items[i].cat === 'chaussure')); assert(sh.size <= (bag === 'cabine' ? 2 : 3)); } });
test('garde-robe vide ou partielle', () => { assert.deepEqual(L.makeLook({}), []); assert.equal(L.packLocally({}, { start: '2026-01-01', end: '2026-01-02', tmin: 1, tmax: 2 }).days.length, 2); });
test('réponses de Claude filtrées', () => { const c = L.catalog(items), r = L.cleanPack({ days: [{ date: '2026-07-02', label: 'x', items: [1, 1, 999, 0] }], extras: [{ name: 'a', qty: 99 }], missing: [], note: '' }, { start: '2026-07-01', end: '2026-07-02' }, c.back, items); assert.deepEqual(r.days[1].items, ['v001']); assert.equal(r.extras[0].qty, 30); });
test('dates au changement d’heure', () => { assert.equal(L.range('2026-03-27', '2026-03-31').length, 5); assert.equal(L.addDays('2026-10-24', 2), '2026-10-26'); });
test('tenue du soir : indépendante de la journée', () => {
  const j = { items: ['a'], note: 'x' }, s = { items: ['b'] };
  let p = L.withSlot(j, 'soir', s); assert.deepEqual(p, { ...j, soir: s });
  assert.deepEqual(L.withSlot(p, '', { items: ['c'] }), { items: ['c'], soir: s });
  assert.deepEqual(L.withSlot(p, '', null), { items: [], soir: s }); assert.deepEqual(L.withSlot(p, 'soir', null), j);
  assert.equal(L.withSlot(j, '', null), null); assert.deepEqual(L.withSlot(undefined, 'soir', s), { items: [], soir: s }); assert.deepEqual(L.slotOf(undefined, 'soir').items, []);
});
test('un sac dans la tenue, sauf en sport', () => { const sac = s => L.makeLook(items, { styles: [s] }).filter(i => items[i].cat === 'sac').length; for (let i = 0; i < 20; i++) { assert.equal(sac('casual'), 1); assert.equal(sac('sport'), 0); } });
test('valise : un seul sac pour des jours semblables', () => { const r = L.packLocally(items, { start: '2026-05-01', end: '2026-05-06', tmin: 12, tmax: 20, acts: ['ville'] }); assert.equal(new Set(r.days.flatMap(d => d.items).filter(i => items[i].cat === 'sac')).size, 1); });
test('jours portés : une fois par jour, sans le futur', () => { assert.deepEqual(L.wearCounts({ '2026-05-01': { items: ['a'], soir: { items: ['a', 'b'] } }, '2026-05-02': { items: ['a'] }, '2026-05-03': { items: ['a'] } }, '2026-05-02'), { a: 2, b: 1 }); });
test('un haut porté cette semaine ne revient pas', () => {
  const w = { h1: { cat: 'haut' }, h2: { cat: 'haut' }, p: { cat: 'bas' }, c: { cat: 'chaussure' } }; for (const i in w) Object.assign(w[i], { color: 'noir', warm: 0, style: 'casual' });
  const at = d => L.recentWear({ [d]: { items: ['h1', 'p', 'c'] } }, '2026-05-10', w);
  for (const d of ['2026-05-08', '2026-05-12']) for (let i = 0; i < 50; i++) assert.deepEqual(L.makeLook(w, { temp: 20, styles: ['casual'], used: at(d) }), ['h2', 'p', 'c']);
  assert.equal(at('2026-05-09').c, undefined); assert(at('2026-05-09').h1 < at('2026-05-05').h1); assert.deepEqual(at('2026-05-02'), {}); assert.deepEqual(at('2026-05-18'), {});
});
test('valise : les tenues du soir comptent, hors dates non', () => { const m = L.packed({ days: [{ date: '2026-07-01', items: ['a', 'b'] }], soirs: { '2026-07-01': ['b', 'c'], '2026-08-01': ['z'] } }); assert.deepEqual([...m], [['a', 1], ['b', 2], ['c', 1]]); });

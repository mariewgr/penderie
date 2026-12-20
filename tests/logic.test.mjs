import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import * as L from '../public/logic.js';
const items = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('../seed/seed.json', import.meta.url))).map(x => [x.id, x]));
const complete = ids => { const c = ids.map(i => items[i].cat); return c.includes('chaussure') && (c.includes('robe') || c.includes('haut') && (c.includes('bas') || c.includes('short'))); };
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
test('valise : les tenues du soir comptent, hors dates non', () => { const m = L.packed({ days: [{ date: '2026-07-01', items: ['a', 'b'] }], soirs: { '2026-07-01': ['b', 'c'], '2026-08-01': ['z'] } }); assert.deepEqual([...m], [['a', 1], ['b', 2], ['c', 1]]); });

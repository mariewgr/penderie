import { localStore, remoteStore, COLS, photosOf } from './store.js';
import * as L from './logic.js';
import * as P from './photo.js';
const { CATS, COLORS, WARM, STYLES, ACTS, iso, day, addDays } = L;
const $ = s => document.querySelector(s), esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8), today = () => iso(new Date()), cap = s => s[0].toUpperCase() + s.slice(1);
const fmt = (s, o) => new Intl.DateTimeFormat('fr-FR', o).format(day(s)), long = s => cap(fmt(s, { weekday: 'long', day: 'numeric', month: 'long' })), short = s => fmt(s, { day: 'numeric', month: 'short' });
const I = { linge: 'M12 3.500c3 4 6 7 6 10.500a6 6 0 0 1-12 0c0-3.500 3-6.500 6-10.500z', garde: 'M5 3h14v16H5zM12 3v16M10 10v2M14 10v2M7 19v2M17 19v2', tenues: 'M10.5 6.5a1.7 1.7 0 1 1 2.3 1.6c-.6.2-.8.6-.8 1.2v1l8 5.4c.9.6.5 2.3-.8 2.3H4.8c-1.3 0-1.7-1.700-.8-2.300l8-5.400', calendrier: 'M4 6h16v14H4zM4 10.500h16M8 3.500v4M16 3.500v4', voyages: 'M4 8h16v12H4zM9 8V4h6v4M8.500 8v12M15.500 8v12', lune: 'M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', ok: 'M5 12.500l4.500 4.500L19 7.500', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', star: 'M12 3l2 6.500 6.500 2.500-6.500 2.500L12 21l-2-6.500L3.500 12 10 9.500z' };
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
const VIEWS = { garde: 'Garde-robe', tenues: 'Tenues', calendrier: 'Calendrier', voyages: 'Voyages' };

let store, D = Object.fromEntries(COLS.map(c => [c, {}])), queue = [], view = 'garde', sheetFn = null;
const F = { cat: '', q: '', warm: 0, sort: '' }, C = { month: today().slice(0, 7), sel: today() }; let tripId = null, busy = null;

// ---------- Données ----------
const chains = {};
function persist(key, f) { return chains[key] = (chains[key] ?? Promise.resolve()).then(f).catch(e => { console.error(e); toast("Pas enregistré. Vérifie ta connexion, puis recommence."); }); }
// Clés modifiées pendant un chargement : la version à l'écran l'emporte sur celle qui arrive.
const loading = new Set(), touch = (c, id) => loading.forEach(s => s.add(c + '/' + id));
function put(c, id, data) { D[c][id] = data; touch(c, id); const copy = structuredClone(data); return persist(c + id, () => store.put(c, id, copy)); }
// Tenue d'un jour : s vaut 'soir' pour le soir, '' pour la journée.
const setPlan = (d, s, o) => { const p = L.withSlot(D.plans[d], s, o); return p ? put('plans', d, p) : D.plans[d] && del('plans', d); };
const backPlan = (d, old) => { old ? put('plans', d, old) : del('plans', d); render(); };
const longSlot = (d, s) => long(d) + (s ? ', soir' : '');
function del(c, id) { delete D[c][id]; touch(c, id); return persist(c + id, () => store.del(c, id)); }
let toastT; const toastEl = $('#toast');
function toast(msg, undo, done, label = 'Annuler') {
  clearTimeout(toastT); toastEl.flush?.(); toastEl.flush = done;
  ($('#sheet').open ? $('#sheet') : document.body).append(toastEl); toastEl.textContent = msg; toastEl.hidden = false;
  if (undo) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { toastEl.flush = null; toastEl.hidden = true; undo(); }; toastEl.append(b); }
  toastT = setTimeout(() => { toastEl.hidden = true; toastEl.flush?.(); toastEl.flush = null; }, undo ? 6000 : 3800);
}
const claudeMsg = e => ({ offline: 'Claude a besoin d\'une connexion.', rate: 'Claude est très demandé. Réessaie dans un moment.', not_allowed: "Ton adresse n'est pas dans ALLOWED_EMAILS.", missing: "La fonction « claude » n'est pas déployée.", api_key: 'La clé Anthropic est refusée. Vérifie ANTHROPIC_API_KEY.', credit: 'Ton compte Anthropic n\'a plus de crédit.' })[e?.code] ?? "Claude n'a pas répondu.";

// ---------- Morceaux d'interface ----------
const src = id => esc(store.url(D.items[id]?.photo)), alive = ids => (ids ?? []).filter(i => D.items[i]);
// cut : détouré par l'app, donc transparent autour. Les photos importées ont déjà leur fond blanc.
const pic = id => `<img ${D.items[id].cut ? 'class="cutout"' : ''} src="${src(id)}" alt="${esc(D.items[id].name)}" loading="lazy" decoding="async">`;
const look = ids => { const a = L.sortLook(alive(ids), D.items).slice(0, 9); return a.length ? `<span class="look n${a.length > 4 ? 5 : a.length}">${a.map(i => `<span>${pic(i)}</span>`).join('')}</span>` : '<span class="look"></span>'; };
const tile = (id, a, on) => `<button class="tile" data-a="${a}" data-x="${esc(id)}" ${on == null ? '' : `aria-pressed="${on}"`} aria-label="${esc(D.items[id].name)}${D.items[id].dirty ? ', au linge' : ''}">${pic(id)}${D.items[id].dirty ? `<span class="lg">${ic('linge')}</span>` : ''}${on ? `<span class="ok">${ic('ok')}</span>` : ''}</button>`;
const chips = (o, cur, a, wrap) => `<div class="chips ${wrap ? 'wrap' : ''}">${Object.entries(o).map(([k, v]) => `<button class="chip" data-a="${a}" data-x="${esc(k)}" aria-pressed="${Array.isArray(cur) ? cur.includes(k) : String(cur) === k}">${v}</button>`).join('')}</div>`;
const opts = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${esc(k)}" ${String(cur) === k ? 'selected' : ''}>${esc(v)}</option>`).join('');
const mini = ids => { const a = L.sortLook(ids, D.items), s = a.find(i => D.items[i].cat === 'chaussure'); return a.length > 4 && s ? [...a.filter(i => i !== s && !['accessoire', 'sac'].includes(D.items[i].cat)).slice(-3), s] : a.slice(0, 4); };
const strip = ids => `<div class="strip all">${alive(ids).map(i => tile(i, 'item')).join('')}</div>`;
// Linge : une pièce « dirty » sort des propositions de tenues. Rend une fonction qui annule.
const clean = () => Object.fromEntries(Object.entries(D.items).filter(([, x]) => !x.dirty));
const setDirty = (ids, dirty) => { const set = v => { for (const i of ids) if (D.items[i]) put('items', i, { ...D.items[i], dirty: v }); render(); }; set(dirty); return () => set(!dirty); };
const toWash = ids => alive(ids).filter(i => L.washable(D.items[i]) && !D.items[i].dirty), pieces = n => `${n} pièce${n > 1 ? 's' : ''}`;
const inCat = x => !F.cat || (F.cat === 'linge' ? x.dirty : x.cat === F.cat);
const newest = c => Object.entries(D[c]).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0));

// ---------- Vues ----------
const V = {
  garde() {
    const all = newest('items'); if (!all.length && !queue.length) return emptyWardrobe();
    if (!all.some(([, x]) => inCat(x))) F.cat = '';
    const cats = { '': `Tout (${all.length})` }; for (const k in CATS) { const n = all.filter(([, x]) => x.cat === k).length; if (n) cats[k] = `${CATS[k]} (${n})`; }
    const wash = all.filter(([, x]) => x.dirty).length; if (wash) cats.linge = `Au linge (${wash})`;
    return `${queue.length ? `<button class="b" data-a="queue">${queue.length} photo${queue.length > 1 ? 's' : ''} à enregistrer</button>` : ''}
      <input id="q" type="search" placeholder="Chercher" aria-label="Chercher un vêtement" value="${esc(F.q)}"><div class="two"><select id="sort" aria-label="Trier">${opts({ '': 'Plus récents', never: 'Jamais portés', most: 'Les plus portés' }, F.sort)}</select><select id="warm" aria-label="Saison">${opts({ 0: 'Toutes saisons', 1: 'Été', 2: 'Mi-saison', 3: 'Hiver' }, F.warm)}</select></div>
      ${chips(cats, F.cat, 'cat')}${F.cat === 'linge' ? '<button class="b" data-a="propre">Tout est propre</button>' : ''}<div class="grid" id="grid">${gridItems()}</div>`;
  },
  tenues() {
    const all = newest('outfits');
    return `<div class="row"><button class="b go" data-a="compose">${ic('plus')}Composer une tenue</button><button class="b" data-a="ideas">${ic('star')}Proposer une tenue</button></div>
      ${all.length ? `<div class="grid">${all.map(([id, o]) => `<div class="it"><button class="tile" data-a="outfit" data-x="${id}" aria-label="${esc(o.name)}">${look(o.items)}</button><span class="n">${esc(o.name)}</span></div>`).join('')}</div>` : `<div class="empty"><h2>Aucune tenue enregistrée</h2><p>Compose une tenue et garde-la pour la remettre au calendrier en un geste.</p></div>`}`;
  },
  calendrier() {
    const [y, m] = C.month.split('-').map(Number), off = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate(), trips = Object.entries(D.trips);
    const cell = d => { const j = alive(D.plans[d]?.items), s = alive(D.plans[d]?.soir?.items), a = j.length ? j : s, t = trips.some(([, t]) => t.start <= d && d <= t.end); return `<button class="d ${t ? 'away' : ''} ${d === today() ? 'now' : ''}" data-a="day" data-x="${d}" aria-pressed="${d === C.sel}" aria-label="${long(d)}${j.length ? ', tenue prévue' : ''}${s.length ? ', tenue du soir prévue' : ''}${t ? ', en voyage' : ''}"><span class="num">${+d.slice(8)}</span>${s.length ? ic('lune') : ''}${a.length ? look(mini(a)) : ''}</button>`; };
    const slot = s => { const p = L.slotOf(D.plans[C.sel], s), ids = alive(p.items); return `<div class="stack ${s ? 'sec' : ''}"><h3 class="row">${s ? ic('lune') + 'Soir' : 'Journée'}</h3>${ids.length ? `${p.note ? `<p class="mute">${esc(p.note)}</p>` : ''}<div class="grid">${ids.map(i => tile(i, 'item')).join('')}</div><div class="row"><button class="b go" data-a="planEdit" data-x="${s}">Modifier</button><button class="b" data-a="planSave" data-x="${s}">Garder cette tenue</button>${C.sel <= today() && toWash(ids).length ? `<button class="b" data-a="planLinge" data-x="${s}">${ic('linge')}Mettre au linge</button>` : ''}<button class="b bad" data-a="planDel" data-x="${s}">Retirer</button></div>`
      : `<p class="mute">${s ? 'Pas de tenue du soir.' : 'Rien de prévu en journée.'}</p><div class="row"><button class="b ${s ? '' : 'go'}" data-a="planEdit" data-x="${s}">Composer</button><button class="b" data-a="planPick" data-x="${s}">Mes tenues</button><button class="b" data-a="planIdeas" data-x="${s}">${ic('star')}Proposer</button></div>`}</div>`; };
    const trip = trips.find(([, t]) => t.start <= C.sel && C.sel <= t.end);
    return `<div class="cols"><section><div class="row sp"><button class="ic" data-a="month" data-x="-1" aria-label="Mois précédent">${ic('left')}</button><h2>${cap(new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1)))}</h2><button class="ic" data-a="month" data-x="1" aria-label="Mois suivant">${ic('right')}</button></div>
      <div class="cal">${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map(x => `<b>${x}</b>`).join('')}${'<i></i>'.repeat(off)}${Array.from({ length: n }, (_, i) => cell(`${C.month}-${String(i + 1).padStart(2, '0')}`)).join('')}</div></section>
      <section class="stack"><h2>${long(C.sel)}</h2>${trip ? `<button class="b" data-a="trip" data-x="${trip[0]}">${ic('voyages')}${esc(trip[1].dest)}</button>` : ''}
      ${slot('')}${slot('soir')}</section></div>`;
  },
  voyages() {
    if (tripId && D.trips[tripId]) return tripView(tripId, D.trips[tripId]); tripId = null;
    const all = Object.entries(D.trips).sort((a, b) => a[1].start < b[1].start ? -1 : 1), soon = all.filter(([, t]) => t.end >= today()), past = all.filter(([, t]) => t.end < today()).reverse();
    const card = ([id, t]) => { const { done, total } = progress(t); return `<button class="trip" data-a="trip" data-x="${id}"><h3>${esc(t.dest)}</h3><p>Du ${short(t.start)} au ${short(t.end)}${total ? `, ${done} sur ${total} dans la valise` : ''}</p><span class="strip">${[...L.packed(t).keys()].filter(i => D.items[i]).slice(0, 9).map(i => `<span class="tile">${pic(i)}</span>`).join('')}</span></button>`; };
    return `<button class="b go" data-a="tripNew">${ic('plus')}Préparer un voyage</button>${soon.map(card).join('')}${past.length ? `<h2>Voyages passés</h2>${past.map(card).join('')}` : ''}${all.length ? '' : `<div class="empty"><h2>Où pars-tu ?</h2><p>Donne la destination, les dates et ce que tu vas y faire. Tu obtiens une tenue par jour et la liste de ta valise.</p></div>`}`;
  },
};
function emptyWardrobe() { return `<div class="empty"><h2>Ta penderie est vide</h2><p>Photographie un vêtement à plat ou sur un cintre, bien éclairé. Le fond est retiré automatiquement.</p><div class="row"><button class="b go" data-a="add">${ic('plus')}Ajouter des vêtements</button>${seed ? `<button class="b" data-a="seed">Importer mes ${seed.length} vêtements</button>` : ''}</div></div>`; }
function filtered() { const q = F.q.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''); return newest('items').filter(([, x]) => inCat(x) && (!F.warm || x.warm === F.warm || !x.warm) && (!q || `${x.name} ${x.color} ${CATS[x.cat]} ${x.style}`.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').includes(q))); }
function gridItems() {
  let l = filtered(); const n = F.sort ? L.wearCounts(D.plans, today()) : {}, by = id => n[id] ?? 0;
  if (F.sort === 'never') l = l.filter(([id]) => !by(id)); if (F.sort === 'most') l.sort((a, b) => by(b[0]) - by(a[0]));
  return l.map(([id, x]) => `<div class="it">${tile(id, 'item')}<span class="n">${esc(x.name)}${F.sort === 'most' ? `<span class="mute s"> ${by(id)} fois</span>` : ''}</span></div>`).join('') || '<p class="mute">Aucun vêtement ne correspond.</p>';
}

const progress = t => { const keys = [...[...L.packed(t).keys()].filter(i => D.items[i]), ...(t.extras ?? []).map(e => 'x:' + e.name)]; return { total: keys.length, done: keys.filter(k => t.packed?.[k]).length }; };
function tripView(id, t) {
  const p = progress(t), use = [...L.packed(t)].filter(([i]) => D.items[i]), chk = (k, label, sub, img = '') => `<label class="chk"><input type="checkbox" data-c="pack" data-x="${esc(k)}" ${t.packed?.[k] ? 'checked' : ''}>${img}<span class="g">${esc(label)}${sub ? `<span class="mute s"> ${esc(sub)}</span>` : ''}</span>${k.startsWith('x:') ? `<button class="ic" data-a="extraDel" data-x="${esc(k.slice(2))}" aria-label="Enlever ${esc(label)}">${ic('x')}</button>` : ''}</label>`;
  return `<button class="row" data-a="tripBack">${ic('left')}Tous les voyages</button>
    <div class="row sp"><h2>${esc(t.dest)}</h2><button class="b" data-a="tripEdit" ${busy === id ? 'disabled' : ''}>Modifier</button></div>
    <p class="mute">Du ${short(t.start)} au ${short(t.end)}, ${t.tmin} à ${t.tmax} °C${t.rain ? ', pluie probable' : ''}. ${esc((t.acts ?? []).map(a => ACTS[a]).join(', '))}</p>
    ${busy === id ? `<p class="b">Je prépare ta valise… ${store.mode === 'supabase' ? 'Cela peut prendre une minute.' : ''}</p>` : !t.days?.length ? `<button class="b go" data-a="pack">${ic('star')}Préparer ma valise</button>` : `
    ${t.note ? `<p>${esc(t.note)}</p>` : ''}
    <div class="cols"><section class="stack"><h2>Dans la valise</h2><div class="bar" role="img" aria-label="${p.done} sur ${p.total}"><i style="width:${p.total ? p.done / p.total * 100 : 0}%"></i></div><p class="mute">${p.done} sur ${p.total} dans la valise</p>
      ${Object.keys(CATS).map(c => { const l = use.filter(([i]) => D.items[i].cat === c); return l.length ? `<div><h3>${CATS[c]}</h3>${l.map(([i, n]) => chk(i, D.items[i].name, [n > 1 && `porté ${n} fois`, D.items[i].dirty && 'au linge'].filter(Boolean).join(', '), `<span class="tile">${pic(i)}</span>`)).join('')}</div>` : ''; }).join('')}
      <div><h3>À ne pas oublier</h3>${(t.extras ?? []).map(e => chk('x:' + e.name, e.name, e.qty > 1 ? `× ${e.qty}` : '')).join('')}</div>
      <form class="row" data-f="extra"><input id="extra" aria-label="Ajouter à la liste" placeholder="Ajouter à la liste" style="flex:1" required maxlength="80"><button class="b">Ajouter</button></form>
      ${t.missing?.length ? `<div class="sec"><h3>Il te manque peut-être</h3><p>${t.missing.map(esc).join(', ')}</p></div>` : ''}</section>
    <section class="stack"><h2>Tenue par jour</h2>${t.days.map((d, n) => `<div class="stack"><div class="row sp"><div><h3>${long(d.date)}</h3><p class="mute">${esc(d.label)}</p></div><button class="b" data-a="tripDay" data-x="${n}">Changer</button></div>${strip(d.items)}${alive(t.soirs?.[d.date]).length ? `<div class="row sp"><h3 class="row">${ic('lune')}Soir</h3><div class="row"><button class="b" data-a="tripSoir" data-x="${n}">Changer</button><button class="b bad" data-a="tripSoirDel" data-x="${d.date}">Retirer</button></div></div>${strip(t.soirs[d.date])}` : `<button class="b" data-a="tripSoir" data-x="${n}">${ic('lune')}Ajouter une tenue du soir</button>`}</div>`).join('')}
      <div class="row sec"><button class="b go" data-a="tripPlan">${ic('calendrier')}Mettre au calendrier</button><button class="b" data-a="pack">Refaire la valise</button></div></section></div>`}`;
}
function render() {
  if (!store) return; const gate = store.mode === 'supabase' && !store.user;
  $('#title').textContent = gate ? 'Penderie' : VIEWS[view]; $('#account').innerHTML = ic('user'); $('#nav').hidden = gate;
  $('#nav').innerHTML = `<div class="p">${Object.entries(VIEWS).map(([k, v]) => `<button data-a="go" data-x="${k}" ${k === view ? 'aria-current="page"' : ''}>${ic(k)}${v}</button>`).join('')}</div><button class="add" data-a="add" aria-label="Ajouter des vêtements">${ic('plus')}</button>`;
  $('#main').innerHTML = gate ? authView() : V[view](); showSync();
}
function go(v) { view = v; if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v); render(); scrollTo(0, 0); }

// ---------- Panneau ----------
const sheet = $('#sheet');
function show(title, fn) { sheetFn = () => { sheet.innerHTML = `<div class="sh"><div class="top"><h2>${esc(title)}</h2><button class="ic" data-a="close" aria-label="Fermer">${ic('x')}</button></div><div class="stack">${fn()}</div></div>`; if (!toastEl.hidden) sheet.append(toastEl); }; sheetFn(); if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
const again = () => { const y = sheet.scrollTop; sheetFn?.(); sheet.scrollTop = y; };
sheet.addEventListener('close', () => { if (sheet.open) return render(); /* déjà rouvert */ sheetFn = null; document.body.append(toastEl); sheet.innerHTML = ''; newDay(); render(); if (R) A.rdone(); /* fermer la retouche la garde, comme « Terminé » */ });
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });

// ---------- Fiche vêtement ----------
const fields = (x, p) => `<label class="f">Nom<input id="${p}name" data-k="name" value="${esc(x.name)}" maxlength="80"></label><div class="two"><label class="f">Catégorie<select id="${p}cat" data-k="cat">${opts(CATS, x.cat)}</select></label><label class="f">Couleur<select id="${p}color" data-k="color">${opts(Object.fromEntries(Object.keys(COLORS).map(k => [k, cap(k)])), x.color)}</select></label><label class="f">Saison<select id="${p}warm" data-k="warm">${opts(WARM, x.warm)}</select></label><label class="f">Style<select id="${p}style" data-k="style">${opts(STYLES, x.style)}</select></label></div>`;
function itemSheet(id) {
  show('Vêtement', () => { const x = D.items[id], n = L.wearCounts(D.plans, today())[id], outs = newest('outfits').filter(([, o]) => o.items.includes(id)); return `<span class="tile" style="max-width:340px;margin:auto">${pic(id)}</span><p class="mute">${n ? `Porté ${n} fois d'après ton calendrier` : "Pas encore porté d'après ton calendrier"}</p>${x.original ? `<button class="b" data-a="swapPhoto" data-x="${id}">${x.shop ? 'Revenir à ma photo' : 'Mettre la photo de boutique'}</button>` : ''}<div class="stack" data-item="${id}">${fields(x, 'i-')}</div>${shopBlock({ act: 'shopItem', id, wait: shopping.has(id), again: x.original, sent: 'La photo, le nom et la catégorie lui sont envoyés.' })}${outs.length ? `<h3>Dans ces tenues</h3><div class="strip">${outs.map(([o, v]) => `<button class="tile" data-a="outfit" data-x="${o}" aria-label="${esc(v.name)}">${look(v.items)}</button>`).join('')}</div>` : ''}<div class="row"><button class="b go" data-a="with" data-x="${id}">Composer une tenue avec</button><button class="b" data-a="linge" data-x="${id}">${ic('linge')}${x.dirty ? 'C\'est propre' : 'Mettre au linge'}</button><button class="b bad" data-a="itemDel" data-x="${id}">Supprimer</button></div>`; });
}

// ---------- Composer ----------
let K = null;
function composer(o) {
  K = { ids: [], cat: 'haut', name: '', ...o }; K.ids = alive(K.ids);
  show(K.title, () => `${K.ids.length ? `<div class="strip">${K.ids.map(i => tile(i, 'pick')).join('')}</div><p class="mute s">Touche une pièce pour l'enlever.</p>` : '<p class="mute">Choisis les pièces de la tenue.</p>'}${K.kind === 'outfit' ? `<label class="f">Nom de la tenue<input id="k-name" value="${esc(K.name)}" placeholder="Dîner, bureau, week-end…" maxlength="60"></label>` : ''}
    ${chips(Object.fromEntries(Object.entries(CATS).filter(([k]) => Object.values(D.items).some(x => x.cat === k))), K.cat, 'kcat')}<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(96px,1fr))">${newest('items').filter(([, x]) => x.cat === K.cat).map(([id]) => tile(id, 'pick', K.ids.includes(id))).join('')}</div>
    <div class="foot row"><button class="b go" style="flex:1" data-a="keep" ${K.ids.length ? '' : 'disabled'}>Enregistrer</button>${K.id ? `<button class="b bad" data-a="outfitDel" data-x="${K.id}">Supprimer</button>` : ''}</div>`);
}
// ---------- Idées ----------
let G = null;
const CITY = 'penderie-ville', meteos = {};
// Règle la température et la pluie d'après la météo du jour, sauf si le curseur a été déplacé. Met à jour le panneau sur place pour ne pas gêner la saisie.
async function ideaWeather(g) {
  const place = g.place, say = m => { g.met = m; if (G === g && $('#g-met')) $('#g-met').textContent = m; }; g.rain = false; if (!place) return say('');
  const k = [place, g.date, today()].join('|'); say('Recherche de la météo…');
  try {
    const w = await (meteos[k] ??= L.weather(place, g.date, g.date)); if (g.place !== place) return;
    g.rain = w.rain; say(`${w.place} : ${w.tmin} à ${w.tmax} °C${w.rain ? ', pluie probable' : ''} (${w.live ? 'prévision' : "même date l'an dernier"})`);
    if (g.touched) return; g.temp = Math.max(-5, Math.min(35, Math.round(g.slot ? (w.tmin + w.tmax) / 2 : (w.tmin + w.tmax * 2) / 3)));
    const r = G === g && $('#g-temp'); if (r) { r.value = g.temp; r.parentNode.firstChild.textContent = `Température : ${g.temp} °C`; }
  } catch (e) { delete meteos[k]; if (g.place === place) say(e.message === 'lieu' ? 'Ville introuvable. Essaie la ville la plus proche.' : 'Météo indisponible. Règle la température à la main.'); }
}
function ideas(plan, slot = '') {
  const date = plan ? C.sel : today(), trip = Object.values(D.trips).find(t => t.start <= date && date <= t.end);
  G = { plan, slot, date, trip: !!trip, place: trip ? trip.dest : localStorage.getItem(CITY) ?? '', met: '', rain: false, touched: false, temp: 18, style: slot ? 'soirée' : 'casual', text: '', ids: null, why: '', wait: false };
  show(plan ? longSlot(C.sel, slot) : 'Proposer une tenue', () => `${chips(STYLES, G.style, 'gstyle', 1)}<label class="f">Température : ${G.temp} °C<input id="g-temp" type="range" min="-5" max="35" value="${G.temp}"></label>${G.trip ? '' : `<label class="f">Ta ville, pour la météo<input id="g-city" value="${esc(G.place)}" placeholder="Grenoble" maxlength="80"></label>`}<p id="g-met" class="mute s" role="status">${esc(G.met)}</p>${store.mode === 'supabase' ? `<label class="f">Occasion (facultatif)<input id="g-text" value="${esc(G.text)}" placeholder="Entretien, concert, brunch…" maxlength="200"></label>` : ''}
    ${G.ids ? `<div class="grid">${alive(G.ids).map(i => `<div class="it"><span class="tile">${pic(i)}</span><span class="n">${esc(D.items[i].name)}</span></div>`).join('')}</div>${G.why ? `<p>${esc(G.why)}</p>` : ''}` : ''}
    <div class="row">${G.ids?.length ? `<button class="b go" data-a="gkeep">${plan ? (slot ? 'Mettre ce soir-là' : 'Mettre ce jour-là') : 'Garder cette tenue'}</button>` : ''}<button class="b ${G.ids ? '' : 'go'}" data-a="glocal">${G.ids ? 'Une autre' : 'Proposer'}</button>${store.mode === 'supabase' ? `<button class="b" data-a="gclaude" ${G.wait ? 'disabled' : ''}>${ic('star')}${G.wait ? 'Claude réfléchit…' : 'Demander à Claude'}</button>` : ''}</div>`);
  ideaWeather(G);
}

// ---------- Voyage ----------
let T = null;
function tripForm(id) {
  const t = id ? structuredClone(D.trips[id]) : { dest: '', start: addDays(today(), 7), end: addDays(today(), 10), tmin: 10, tmax: 20, rain: false, acts: ['ville'], bag: 'cabine' }; T = { id, t, met: '' };
  show(id ? 'Modifier le voyage' : 'Préparer un voyage', () => `<form class="stack" data-f="trip"><label class="f">Destination<input id="t-dest" data-t="dest" value="${esc(T.t.dest)}" placeholder="Lisbonne" required maxlength="80"></label>
    <div class="two"><label class="f">Départ<input id="t-start" data-t="start" type="date" value="${T.t.start}" required></label><label class="f">Retour<input id="t-end" data-t="end" type="date" value="${T.t.end}" required></label></div>
    <div><button type="button" class="b" data-a="meteo">Remplir avec la météo</button> <span id="t-met" class="mute s">${esc(T.met)}</span></div>
    <div class="two"><label class="f">Minimum (°C)<input id="t-tmin" data-t="tmin" type="number" min="-40" max="50" value="${T.t.tmin}" required></label><label class="f">Maximum (°C)<input id="t-tmax" data-t="tmax" type="number" min="-40" max="50" value="${T.t.tmax}" required></label></div>
    <label class="chk"><input id="t-rain" data-t="rain" type="checkbox" ${T.t.rain ? 'checked' : ''}>Pluie probable</label><h3>Au programme</h3>${chips(ACTS, T.t.acts, 'act', 1)}<h3>Bagage</h3>${chips({ cabine: 'Cabine', soute: 'Soute' }, T.t.bag, 'bag', 1)}
    <div class="foot row"><button class="b go" style="flex:1">${id ? 'Enregistrer' : 'Préparer ma valise'}</button>${id ? `<button type="button" class="b bad" data-a="tripDel" data-x="${id}">Supprimer</button>` : ''}</div></form>`);
}
async function pack(id) {
  const t = D.trips[id]; if (busy || !t) return;
  if (!Object.keys(D.items).length) return toast("Ajoute d'abord des vêtements."); busy = id; render();
  let r, failed;
  if (store.mode === 'supabase') try {
    const c = L.catalog(D.items);
    r = L.cleanPack(await store.ask('pack', `Destination : ${t.dest}\nDates : ${L.range(t.start, t.end).join(', ')}\nTempératures : ${t.tmin} à ${t.tmax} °C, pluie ${t.rain ? 'probable' : 'peu probable'}\nActivités : ${(t.acts ?? []).map(a => ACTS[a]).join(', ') || 'ville'}\nBagage : ${t.bag}\n\nGarde-robe :\n${c.text}`), t, c.back, D.items);
    if (!r.days.some(d => d.items.length)) r = null;
  } catch (e) { failed = claudeMsg(e); }
  r ??= L.packLocally(D.items, t); busy = null; if (!D.trips[id]) return render();
  const mine = (t.extras ?? []).filter(e => e.mine && !r.extras.some(x => x.name === e.name));
  const old = D.trips[id]; put('trips', id, { ...old, ...r, extras: [...r.extras, ...mine] }); render();
  const undo = old.days?.length && (() => { if (D.trips[id]) put('trips', id, old); render(); });
  if (failed || undo) toast(failed ? failed + " J'ai préparé la valise avec les règles de base." : 'Valise refaite', undo);
}

// ---------- Import ----------
function queueCard(q) {
  return `<div class="stack sec" id="q-${q.id}" data-q="${q.id}"><div class="row" style="flex-wrap:nowrap;align-items:flex-start;gap:14px"><span class="tile" style="width:132px;flex:none">${q.url ? `<img ${q.p.whole ? '' : 'class="cutout"'} src="${q.url}" alt="Aperçu">` : ''}${q.state === 'cut' ? '<i class="spin"></i>' : ''}</span><div class="stack" style="flex:1"><p class="mute s">${q.state === 'cut' ? (q.load < 1 ? `Chargement de l'outil : ${Math.round(q.load * 100)} %` : 'Détourage en cours…') : q.state === 'err' ? "Cette photo ne s'ouvre pas. Essaies-en une autre." : q.shopWait ? 'Photo de boutique en cours…' : q.mine ? 'Photo de boutique' : q.tag ? 'Reconnaissance du vêtement…' : q.p.whole ? 'Fond gardé : je n\'ai pas réussi à isoler le vêtement. « Retoucher » permet de l\'effacer.' : q.p.auto && q.p.fix || q.p.rot ? 'Prêt, photo améliorée' : 'Prêt'}</p><div class="row">${q.state === 'ok' ? `<button class="b" data-a="retouch" data-x="${q.id}">Retoucher</button>` : ''}${q.draft ? `<button class="b go" data-a="shopSee" data-x="${q.id}">Voir la photo de boutique</button>` : ''}<button class="b bad" data-a="qdel" data-x="${q.id}">Enlever</button></div></div></div>${q.state === 'ok' ? fields(q.x, `q${q.id}-`) : ''}</div>`;
}
function queueSheet() { show('Nouveaux vêtements', () => `${queue.map(queueCard).join('')}<button class="b" data-a="pickfile">${ic('plus')}Autres photos</button><div class="foot"><button class="b go" style="width:100%" data-a="qsave" id="qsave" ${ready().length ? '' : 'disabled'}>${saveLabel()}</button></div>`); }
const ready = () => queue.filter(q => q.state === 'ok' && !q.shopWait), saveLabel = () => ready().length ? `Enregistrer (${ready().length})` : queue.some(q => q.state === 'cut') ? 'Détourage en cours…' : queue.some(q => q.shopWait) ? 'Photo de boutique en cours…' : 'Aucune photo à enregistrer';
// Reporte ce que Google a reconnu sur la fiche, même déjà enregistrée, sans toucher à ce que tu as rempli ou corrigé.
function applyTags(q) {
  const free = Object.keys(q.x).filter(k => !q.touched.has(k) && q.tags[k] != null), pickTags = l => Object.fromEntries(l.map(k => [k, q.tags[k]]));
  if (!q.saved) return Object.assign(q.x, pickTags(free));
  const x = D.items[q.id], l = x ? free.filter(k => x[k] === q.saved[k] && x[k] !== q.tags[k]) : [];
  if (l.length) { put('items', q.id, { ...x, ...pickTags(l) }); if (!sheet.open) render(); }
}
function refreshQ(q) { const el = $('#q-' + q.id); if (!el) return; if (!el.contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') el.outerHTML = queueCard(q);
  else { // Saisie en cours : tout se met à jour sauf le champ actif.
    const t = document.createElement('template'); t.innerHTML = queueCard(q); el.querySelector('.row').replaceWith(t.content.querySelector('.row'));
    for (const f of el.querySelectorAll('[data-k]')) if (f !== document.activeElement) f.value = q.x[f.dataset.k];
  }
  const b = $('#qsave'); if (b) { b.textContent = saveLabel(); b.disabled = !ready().length; } }
async function preview(q) { const b = await P.finish(q.p); if (q.url) URL.revokeObjectURL(q.url); q.blob = b; q.url = URL.createObjectURL(b); }
async function addFiles(files) {
  const fresh = [...files].map(file => ({ id: uid(), file, state: 'cut', load: 1, x: { name: '', cat: 'haut', color: 'noir', warm: 2, style: 'casual' }, touched: new Set() })); if (!fresh.length) return;
  queue.push(...fresh); queueSheet();
  for (const q of fresh) {
    if (!queue.includes(q)) continue;
    try { q.p = await P.prepare(q.file, v => { q.load = v; refreshQ(q); }); q.load = 1; q.x.color = P.mainColor(q.p); await preview(q); q.state = 'ok'; } catch (e) { console.error(e); q.state = 'err'; }
    q.file = null; refreshQ(q);
  }
  const ok = fresh.filter(q => q.state === 'ok' && (q.saved || queue.includes(q)));
  if (store.mode === 'supabase') for (let i = 0; i < ok.length; i += 6) {
    const part = ok.slice(i, i + 6); part.forEach(q => { q.tag = true; refreshQ(q); });
    try { const r = await store.google({ tag: part.map(q => P.forTag(q.p)) }); part.forEach((q, n) => { q.tags = r.items?.[n]; if (q.tags) applyTags(q); }); } catch (e) { console.error(e); toast(googleMsg(e, "Google n'a pas reconnu les vêtements.") + ' Remplis les fiches à la main.'); i = ok.length; }
    part.forEach(q => { q.tag = false; refreshQ(q); });
  }
}
async function saveQueue() {
  const b = $('#qsave'), list = ready(); b.disabled = true; b.textContent = 'Enregistrement…'; let n = 0;
  for (const q of list) try { const photo = await store.upload(q.blob), x = { ...q.x, name: q.x.name.trim() || `${cap(CATS[q.x.cat].replace(/s$/, ''))} ${q.x.color}`, photo, cut: !q.p.whole, ...(q.mine && { shop: true, original: { photo: await store.upload(q.mine.blob), cut: !q.mine.p.whole } }), at: Date.now() + n }; await store.put('items', q.id, x); D.items[q.id] = x; touch('items', q.id); q.saved = x; if (q.tags) applyTags(q); queue = queue.filter(y => y !== q); URL.revokeObjectURL(q.url); n++; } catch (e) { console.error(e); }
  if (n < list.length) { again(); return toast(`${list.length - n} photo(s) pas enregistrée(s). Réessaie.`); }
  if (queue.length) again(); else sheet.close(); view = 'garde'; render(); toast(n > 1 ? `${n} vêtements ajoutés` : 'Vêtement ajouté');
}
let R = null;
function retouch(q) {
  R = { q, mode: 'gomme', size: 14, tab: 'masque' };
  show('Retoucher', () => `${chips({ masque: 'Contour', reglage: 'Réglages' }, R.tab, 'rtab', 1)}${R.tab === 'masque' ? `<canvas class="cv" id="cv"></canvas>${chips({ gomme: 'Effacer', garde: 'Restaurer' }, R.mode, 'rmode', 1)}<label class="f">Taille du pinceau<input id="r-size" type="range" min="4" max="40" value="${R.size}"></label><div class="row"><button class="b" data-a="rundo">Annuler le trait</button><button class="b" data-a="rfine" ${R.wait ? 'disabled' : ''}>${R.wait ?? 'Détourage plus précis'}</button></div><p class="mute s">La version plus précise charge 44 Mo la première fois.</p>${shopBlock({ act: 'shop', wait: q.shopWait, again: q.mine, sent: 'La photo entière, fond compris, lui est envoyée.', more: q.mine ? '<button class="b" data-a="shopMine">Revenir à ma photo</button>' : '' })}`
    : `<canvas class="cv" id="cv" style="cursor:default"></canvas>${q.p.fix ? `<label class="chk"><input id="r-auto" type="checkbox" ${q.p.auto ? 'checked' : ''}>Lumière et couleurs automatiques</label>` : ''}<label class="f">Rotation<input id="r-rot" type="range" min="-180" max="180" value="${q.p.rot}"></label><label class="f">Luminosité<input id="r-light" type="range" min="-50" max="50" value="${q.p.light}"></label><label class="f">Chaleur<input id="r-warm" type="range" min="-40" max="40" value="${q.p.warm}"></label>`}<div class="foot"><button class="b go" style="width:100%" data-a="rdone">Terminé</button></div>`);
  mountR();
}
// Photo de boutique : l'image redessinée est proposée à côté de la tienne (q.draft) ; si elle est choisie, la tienne reste dans q.mine.
const shopBlock = ({ act, id = '', wait, again, sent, more = '' }) => store.mode !== 'supabase' || !window.PENDERIE.boutique ? '' : `<div class="stack sec"><h3>Photo de boutique</h3><p class="mute s">${wait ? 'Jusqu\'à 2 minutes. Garde l\'app ouverte.' : `Une IA de Google redessine le vêtement défroissé, sans cintre ni personne. ${sent} Environ 3 centimes par essai. ${again ? 'La nouvelle remplace la photo de boutique précédente.' : 'Un détail peut changer : tu compares avant de garder.'}`}</p><div class="row"><button class="b" data-a="${act}" data-x="${id}" ${wait ? 'disabled' : ''}>${ic('star')}${wait ? 'En cours…' : again ? 'Refaire la photo de boutique' : 'Créer la photo de boutique'}</button>${more}</div></div>`;
// a : ta photo, b : celle de boutique, chacune { url, cut }.
const showPair = (id, a, b, mine, keep) => show('Quelle photo garder ?', () => `<div class="two" id="shop-pair">${[['Ta photo', mine, '', a], ['Photo de boutique', keep, 'go', b]].map(([t, act, c, p]) => `<div class="stack"><span class="tile"><img ${p.cut ? 'class="cutout"' : ''} src="${esc(p.url)}" alt="${t}"></span><button class="b ${c}" style="width:100%" data-a="${act}" data-x="${id}">${t}</button></div>`).join('')}</div><p class="mute s">Vérifie la couleur, le logo et les motifs. Ta photo est conservée dans tous les cas.</p>`);
const googleMsg = (e, other) => ({ offline: 'Google a besoin d\'une connexion.', input: 'La fonction « boutique » doit être mise à jour dans Supabase.', missing: "La fonction « boutique » n'est pas déployée.", not_allowed: "Ton adresse n'est pas dans ALLOWED_EMAILS.", api_key: 'La clé Google est refusée. Vérifie GEMINI_API_KEY.', credit: 'Ton projet Google AI n\'a plus de crédit.', billing: 'Active la facturation de ton projet Google AI : ce modèle n\'a pas d\'offre gratuite.', rate: 'Limite Google atteinte. Réessaie dans un moment.', no_image: 'Google n\'a pas rendu d\'image pour cette photo.' })[e?.code] ?? other;
const shopMsg = e => googleMsg(e, "La photo de boutique n'a pas pu être créée.");
async function shop() {
  const r = R, q = r.q, own = q.mine?.p ?? q.p; if (q.shopWait) return; q.shopWait = true; again(); mountR();
  // La catégorie par défaut n'est pas une information : on ne la donne que si toi ou Google l'avez choisie.
  const hint = [q.x.name.trim(), (q.touched.has('cat') || q.tags) && CATS[q.x.cat]].filter(Boolean).join(', ');
  let msg; try { q.draft = await P.fromShop((await store.google({ image: P.forShop(own), hint })).image); } catch (e) { console.error(e); msg = shopMsg(e); }
  q.shopWait = false; if (!queue.includes(q)) return;
  const here = R === r; if (here && !msg) return compare(q);
  if (here) { again(); mountR(); } else refreshQ(q);
  toast(msg ?? 'Photo de boutique prête');
}
async function compare(q) {
  const urls = await Promise.all([q.mine?.blob ?? P.finish(q.p), P.finish(q.draft)].map(async b => URL.createObjectURL(await b)));
  R = null; showPair(q.id, { url: urls[0], cut: !(q.mine?.p ?? q.p).whole }, { url: urls[1], cut: true }, 'shopMine', 'shopKeep');
  sheet.addEventListener('close', () => urls.forEach(u => URL.revokeObjectURL(u)), { once: true });
}
// Vêtement déjà enregistré : photo est la version affichée, original l'autre, shop dit si l'affichée est celle de boutique.
const shopping = new Set(), shown = x => ({ photo: x.photo, cut: !!x.cut }), ownOf = x => x.shop ? x.original : shown(x), shopOf = x => x.shop ? shown(x) : x.original;
const swapped = x => ({ ...x, ...x.original, shop: !x.shop, original: shown(x) });
async function shopItem(id) {
  if (shopping.has(id)) return; shopping.add(id); again();
  let msg; try {
    const x = D.items[id], p = await P.open(await store.photo(ownOf(x).photo)), blob = await P.finish(await P.fromShop((await store.google({ image: P.forShop(p), hint: `${x.name}, ${CATS[x.cat]}` })).image));
    // Enregistrée dès son arrivée, sans changer la version affichée : une image payée ne se perd pas si l'app se ferme.
    if (D.items[id]) { const photo = await store.upload(blob), y = D.items[id]; if (y) { const old = shopOf(y)?.photo, fresh = { photo, cut: true }; put('items', id, y.shop ? { ...y, ...fresh } : { ...y, original: fresh }); if (old) store.removePhoto(old).catch(console.error); } }
  } catch (e) { console.error(e); msg = shopMsg(e); }
  shopping.delete(id); if (!D.items[id]) return;
  const here = $('#sheet [data-item]')?.dataset.item === id; if (here) document.activeElement?.blur(); // valide un champ en cours de saisie
  if (msg) { if (here) again(); return toast(msg); }
  if (here) return compareItem(id);
  if (!sheet.open) render(); toast(`Photo de boutique prête : ${D.items[id].name}`, () => D.items[id] && compareItem(id), null, 'Voir');
}
function compareItem(id) { const x = D.items[id], side = v => ({ url: store.url(v.photo), cut: v.cut }); showPair(id, side(ownOf(x)), side(shopOf(x)), 'itemMine', 'itemShop'); }
function chooseItem(id, keep) { const x = D.items[id]; if (!!x.shop !== keep) put('items', id, swapped(x)); itemSheet(id); }
async function shopChoose(q, keep) {
  if (keep) { q.mine ??= { p: q.p, blob: await P.finish(q.p) }; q.p = q.draft; } else if (q.mine) { q.p = q.mine.p; q.mine = null; }
  q.draft = null; R = null; await preview(q); queueSheet();
}
function mountR() { const cv = $('#cv'); if (!cv) return; if (R.tab === 'masque') R.b = P.brush(cv, R.q.p, R); else drawR(); }
function drawR() { const cv = $('#cv'), c = P.compose(R.q.p, 480, '#fff'); cv.width = cv.height = 480; cv.getContext('2d').drawImage(c, 0, 0); }

// ---------- Compte ----------
let authMode = 'in', authErr = '', seed = null, oldLocal = null;
// Une fois envoyées, les données de l'appareil ne sont plus proposées : les renvoyer ferait revenir ce qui a été supprimé.
const sentKey = () => 'penderie-envoye-' + store.user.id;
const authView = () => `<form class="form stack" data-f="auth"><h2>${{ in: 'Connecte-toi', up: 'Crée ton compte', lost: 'Mot de passe oublié', set: 'Nouveau mot de passe' }[authMode]}</h2>${authMode === 'set' ? '' : '<label class="f">E-mail<input id="a-mail" type="email" autocomplete="username" required></label>'}${authMode === 'lost' ? '' : `<label class="f">Mot de passe<input id="a-pass" type="password" minlength="8" autocomplete="${authMode === 'in' ? 'current-password' : 'new-password'}" required></label>`}<p role="alert">${esc(authErr)}</p><button class="b go" style="width:100%">${{ in: 'Se connecter', up: 'Créer mon compte', lost: 'Recevoir un lien', set: 'Enregistrer' }[authMode]}</button>${authMode === 'in' ? '<div class="row sp"><button type="button" data-a="auth" data-x="up">Créer un compte</button><button type="button" data-a="auth" data-x="lost">Mot de passe oublié</button></div>' : '<button type="button" data-a="auth" data-x="in">Retour à la connexion</button>'}</form>`;
// ---------- Sauvegarde ----------
let saved = null;
const dataUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function backup() {
  const refs = [...new Set(Object.values(D.items).flatMap(photosOf))], photos = {}, data = structuredClone(D); let n = 0, bad = 0;
  for (const r of refs) { try { photos[r] = await dataUrl(await store.photo(r)); } catch (e) { console.error(e); bad++; } if (++n % 10 === 0 && $('#prog')) $('#prog').textContent = `Photos : ${n} sur ${refs.length}`; }
  saved = new File([JSON.stringify({ app: 'penderie', version: 1, date: today(), data, photos })], `penderie-${today()}.json`, { type: 'application/json' });
  if ($('#prog')) again(); toast(bad ? `${bad} photo(s) manquent dans la sauvegarde. Vérifie ta connexion, puis recommence.` : 'Sauvegarde prête');
}
// Ajoute les fiches absentes, avec leur photo. Rend vrai si tout est passé.
function bring(data, photo, label) {
  const list = COLS.flatMap(c => Object.entries(data[c] ?? {}).filter(([id]) => !D[c][id]).map(([id, x]) => [c, id, x]));
  return bulk(list, label, async ([c, id, x]) => { if (c === 'items') { const copy = async ref => { const b = await photo(ref); if (!b) throw new Error('photo'); return store.upload(b); }; x = { ...x, photo: await copy(x.photo), ...(x.original && { original: { ...x.original, photo: await copy(x.original.photo) } }) }; } await store.put(c, id, x); });
}
async function restore(file) {
  let b; try { b = JSON.parse(await file.text()); } catch {}
  if (b?.app !== 'penderie' || b.version !== 1 || !b.data || !b.photos) return toast("Ce fichier n'est pas une sauvegarde de Penderie.");
  await bring(b.data, async r => b.photos[r] && (await fetch(b.photos[r])).blob(), 'Restauration');
}
function account() {
  if (store.mode === 'supabase' && !store.user) return; saved = null;
  show('Compte et données', () => `${store.mode === 'supabase' ? `<p>Connecté avec ${esc(store.user.email)}</p>` : '<p>Mode local : tes vêtements restent dans ce navigateur. Remplis config.js pour les retrouver sur tous tes appareils.</p>'}<p class="mute">${Object.keys(D.items).length} vêtements, ${Object.keys(D.outfits).length} tenues, ${Object.keys(D.plans).length} jours planifiés, ${Object.keys(D.trips).length} voyages</p><div class="row">${seed?.some(x => !D.items[x.id]) ? `<button class="b" data-a="seed">Importer mes ${seed.length} vêtements</button>` : ''}${oldLocal && !localStorage.getItem(sentKey()) ? '<button class="b" data-a="migrate">Envoyer les données de cet appareil</button>' : ''}${store.mode === 'supabase' ? '<button class="b" data-a="signout">Se déconnecter</button>' : ''}</div><h3>Sauvegarde</h3><p class="mute">Un fichier avec tes vêtements, photos, tenues, calendrier et voyages. Restaurer ajoute ce qui manque, sans rien remplacer.</p><div class="row">${saved ? `<button class="b go" data-a="backupSave">Enregistrer le fichier (${(saved.size / 1e6).toFixed(1).replace('.', ',')} Mo)</button>` : '<button class="b" data-a="backup">Préparer une sauvegarde</button>'}<button class="b" data-a="restore">Restaurer</button></div><p id="prog" class="mute" role="status"></p>`);
}
async function bulk(list, label, step) { let n = 0, bad = 0; const queue = [...list], say = m => { const p = $('#prog'); p ? p.textContent = m : toast(m); }; await Promise.all(Array.from({ length: 5 }, async () => { while (queue.length) { const x = queue.shift(); try { await step(x); } catch (e) { console.error(e); bad++; } if (++n % 10 === 0) say(`${label} : ${n} sur ${list.length}`); } })); try { await enter(false); } catch (e) { console.error(e); if (store.cached) D = await store.cached(); render(); } if (sheet.open) again(); toast(bad ? `${bad} élément(s) en échec. Relance pour les reprendre.` : 'Import terminé'); return !bad; }
let loadN = 0;
// Recharge tout. Attend la fermeture du panneau ouvert, sauf si wait vaut false ; seul le dernier chargement lancé compte.
async function enter(wait = true) {
  const n = ++loadN, seen = new Set(); loading.add(seen);
  try {
    const fresh = await store.load();
    while (wait && sheet.open) await new Promise(r => sheet.addEventListener('close', r, { once: true }));
    if (n !== loadN) return;
    for (const k of seen) { const i = k.indexOf('/'), c = k.slice(0, i), id = k.slice(i + 1); if (D[c][id]) fresh[c][id] = D[c][id]; else delete fresh[c][id]; }
    const a = document.activeElement, typing = a.id && a.matches('#main input') ? [a.id, a.value] : null;
    D = fresh; render();
    const b = typing && $('#' + typing[0]); if (b) { b.value = typing[1]; b.focus(); }
  } finally { loading.delete(seen); }
}
let sync = { pending: 0 };
function showSync() { $('#sync').textContent = store?.mode !== 'supabase' || !store.user ? '' : sync.pending ? `${sync.pending} à envoyer` : navigator.onLine ? '' : 'Hors ligne'; }

// ---------- Actions ----------
const A = {
  go: v => { if (v === 'voyages' && view === v) tripId = null; go(v); }, close: () => sheet.close(), account,
  add: () => queue.length ? queueSheet() : $('#file').click(), pickfile: () => $('#file').click(), queue: queueSheet,
  cat: x => { F.cat = x; const s = $('.chips').scrollLeft; render(); $('.chips').scrollLeft = s; },
  item: itemSheet,
  swapPhoto: id => { put('items', id, swapped(D.items[id])); again(); }, shopItem, itemMine: id => chooseItem(id, false), itemShop: id => chooseItem(id, true),
  shop, shopSee: id => compare(queue.find(q => q.id === id)), shopKeep: id => shopChoose(queue.find(q => q.id === id), true), shopMine: id => shopChoose(id ? queue.find(q => q.id === id) : R.q, false),
  linge: id => { setDirty([id], !D.items[id].dirty); again(); },
  propre: () => { const l = Object.keys(D.items).filter(i => D.items[i].dirty); toast(`${pieces(l.length)} de nouveau propre${l.length > 1 ? 's' : ''}`, setDirty(l, false)); },
  planLinge: s => { const l = toWash(L.slotOf(D.plans[C.sel], s).items); toast(`${pieces(l.length)} au linge`, setDirty(l, true)); },
  backup, restore: () => $('#backup').click(),
  // Sur téléphone, la feuille de partage permet « Enregistrer dans Fichiers ».
  backupSave: () => {
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [saved] })) return navigator.share({ files: [saved] }).catch(e => { if (e.name !== 'AbortError') { console.error(e); toast("Le fichier n'a pas pu être enregistré."); } });
    const a = document.createElement('a'), u = URL.createObjectURL(saved); a.href = u; a.download = saved.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  },
  itemDel: id => { const x = D.items[id]; del('items', id); sheet.close(); render(); toast('Vêtement supprimé', () => { put('items', id, x); render(); }, () => photosOf(x).forEach(p => store.removePhoto(p).catch(console.error))); },
  with: id => composer({ kind: 'outfit', title: 'Nouvelle tenue', ids: [id], cat: ['bas', 'short'].includes(D.items[id].cat) ? 'haut' : 'bas' }),
  compose: () => composer({ kind: 'outfit', title: 'Nouvelle tenue' }),
  outfit: id => composer({ kind: 'outfit', id, title: 'Tenue', ...D.outfits[id], ids: D.outfits[id].items }),
  outfitDel: id => { const x = D.outfits[id]; del('outfits', id); sheet.close(); toast('Tenue supprimée', () => { put('outfits', id, x); render(); }); },
  pick: id => { K.ids = K.ids.includes(id) ? K.ids.filter(i => i !== id) : [...K.ids, id]; again(); }, kcat: c => { K.cat = c; again(); },
  keep: () => {
    const items = L.sortLook(K.ids, D.items);
    if (K.kind === 'outfit') put('outfits', K.id ?? uid(), { name: K.name.trim() || 'Tenue du ' + short(today()), items, at: K.at ?? Date.now() });
    if (K.kind === 'plan') setPlan(C.sel, K.slot, { ...(K.slot ? D.plans[C.sel]?.soir : D.plans[C.sel]), items });
    if (K.kind === 'trip') { const t = structuredClone(D.trips[tripId]); if (K.slot) t.soirs = { ...t.soirs, [t.days[K.n].date]: items }; else t.days[K.n].items = items; put('trips', tripId, t); }
    sheet.close(); toast('Enregistré');
  },
  day: d => { C.sel = d; render(); }, month: n => { const d = day(C.month + '-01'); d.setMonth(d.getMonth() + +n); C.month = iso(d).slice(0, 7); C.sel = C.month === today().slice(0, 7) ? today() : C.month + '-01'; render(); },
  planEdit: s => composer({ kind: 'plan', slot: s, title: longSlot(C.sel, s), ids: L.slotOf(D.plans[C.sel], s).items }),
  planDel: s => { const d = C.sel, x = D.plans[d]; setPlan(d, s, null); render(); toast(s ? 'Tenue du soir retirée' : 'Tenue retirée', () => backPlan(d, x)); },
  planSave: s => composer({ kind: 'outfit', title: 'Garder cette tenue', ids: L.slotOf(D.plans[C.sel], s).items }),
  planIdeas: s => Object.keys(D.items).length ? ideas(true, s) : toast("Ajoute d'abord des vêtements."),
  planPick: s => show(s ? 'Mes tenues, pour le soir' : 'Mes tenues', () => newest('outfits').length ? `<div class="grid">${newest('outfits').map(([id, o]) => `<div class="it"><button class="tile" data-a="${s ? 'planSetSoir' : 'planSet'}" data-x="${id}" aria-label="${esc(o.name)}">${look(o.items)}</button><span class="n">${esc(o.name)}</span></div>`).join('')}</div>` : '<p class="mute">Aucune tenue enregistrée pour le moment.</p>'),
  planSet: (id, s = '') => { setPlan(C.sel, s, { items: alive(D.outfits[id].items), note: D.outfits[id].name }); sheet.close(); }, planSetSoir: id => A.planSet(id, 'soir'),
  ideas: () => Object.keys(D.items).length ? ideas(false) : toast("Ajoute d'abord des vêtements."),
  gstyle: s => { G.style = s; again(); }, glocal: () => {
    const items = clean(); G.ids = L.makeLook(items, { temp: G.temp, rain: G.rain, styles: [G.style], used: L.recentWear(D.plans, G.date, items) });
    G.why = !L.complete(G.ids, items) && Object.keys(items).length < Object.keys(D.items).length ? 'Tenue incomplète : il manque des pièces propres.' : ''; again();
  },
  gclaude: async () => { const g = G; g.wait = true; again(); try { const items = clean(), c = L.catalog(items), seen = c.nums(Object.keys(L.recentWear(D.plans, g.date, items))), r = await store.ask('outfit', `Style voulu : ${STYLES[g.style]}\nTempérature : ${g.temp} °C${g.rain ? ', pluie probable' : ''}${seen.length ? `\nPortés cette semaine, à éviter si possible : ${seen.join(', ')}` : ''}${g.slot ? '\nMoment : soir' : ''}\nOccasion : ${g.text || 'non précisée'}\n\nGarde-robe :\n${c.text}`); g.ids = L.sortLook(c.back(r.items), D.items); g.why = String(r.why ?? ''); } catch (e) { toast(claudeMsg(e)); } g.wait = false; if (G === g && sheet.open) again(); },
  gkeep: () => { if (G.plan) { setPlan(C.sel, G.slot, { items: G.ids }); sheet.close(); } else composer({ kind: 'outfit', title: 'Garder cette tenue', ids: G.ids, name: G.text }); },
  trip: id => { tripId = id; go('voyages'); }, tripBack: () => { tripId = null; render(); }, tripNew: () => tripForm(), tripEdit: () => tripForm(tripId),
  tripDel: id => { const x = D.trips[id]; del('trips', id); tripId = null; sheet.close(); toast('Voyage supprimé', () => { put('trips', id, x); render(); }); },
  act: a => { const l = T.t.acts; T.t.acts = l.includes(a) ? l.filter(x => x !== a) : [...l, a]; again(); }, bag: b => { T.t.bag = b; again(); },
  meteo: async () => { const x = T; if (!x.t.dest.trim() || x.t.end < x.t.start) return toast('Indique la destination et des dates valides.'); $('#t-met').textContent = 'Recherche…'; try { const w = await L.weather(x.t.dest.trim(), x.t.start, x.t.end); Object.assign(x.t, { tmin: w.tmin, tmax: w.tmax, rain: w.rain }); x.met = `${w.place}, ${w.live ? 'prévision Open-Meteo' : "mêmes dates l'an dernier, Open-Meteo"}`; } catch (e) { x.met = e.message === 'lieu' ? 'Lieu introuvable. Essaie la ville la plus proche.' : 'Météo indisponible. Remplis les températures à la main.'; } if (T === x && sheet.open) again(); },
  pack: () => pack(tripId), tripDay: n => composer({ kind: 'trip', n: +n, title: long(D.trips[tripId].days[n].date), ids: D.trips[tripId].days[n].items }),
  tripSoir: n => { const t = D.trips[tripId], d = t.days[n].date; composer({ kind: 'trip', slot: 'soir', n: +n, title: longSlot(d, 'soir'), ids: t.soirs?.[d] ?? [] }); },
  tripSoirDel: d => { const id = tripId, set = v => { const t = structuredClone(D.trips[id]); t.soirs = { ...t.soirs, [d]: v }; if (!v) delete t.soirs[d]; put('trips', id, t); render(); }, old = D.trips[id].soirs[d]; set(null); toast('Tenue du soir retirée', () => D.trips[id] && set(old)); },
  tripPlan: () => { const t = D.trips[tripId], old = {}; for (const d of t.days) { old[d.date] = D.plans[d.date]; setPlan(d.date, '', { items: alive(d.items), note: `${t.dest}, ${d.label}` }); const s = alive(t.soirs?.[d.date]); if (s.length) setPlan(d.date, 'soir', { items: s, note: t.dest }); } toast('Tenues ajoutées au calendrier', () => { for (const d in old) old[d] ? put('plans', d, old[d]) : del('plans', d); render(); }); },
  extraDel: n => { const t = structuredClone(D.trips[tripId]); t.extras = t.extras.filter(e => e.name !== n); put('trips', tripId, t); render(); },
  qdel: id => { queue = queue.filter(q => q.id !== id); queue.length ? again() : sheet.close(); }, qsave: saveQueue, retouch: id => retouch(queue.find(q => q.id === id)),
  rtab: t => { R.tab = t; again(); mountR(); }, rmode: m => { R.mode = m; again(); mountR(); }, rundo: () => R.b.undo(),
  rfine: async () => { const r = R, say = m => { r.wait = m; const b = $('[data-a=rfine]'); if (b && R === r) { b.textContent = m; b.disabled = true; } }; say('Chargement…'); try { await P.autoCut(r.q.p, 'precis', v => say(v < 1 ? `Chargement : ${Math.round(v * 100)} %` : 'Détourage…')); r.q.p.whole = false; P.balance(r.q.p); } catch (e) { console.error(e); toast('Le détourage précis a échoué.'); } r.wait = undefined; if (R === r) { again(); mountR(); } else if (queue.includes(r.q)) { await preview(r.q); refreshQ(r.q); } },
  rdone: async () => { const q = R.q; R = null; await preview(q); queueSheet(); },
  auth: m => { authMode = m; authErr = ''; render(); }, signout: async () => { try { await store.signOut(); } catch (e) { console.error(e); return toast(e?.code === 'pending' ? 'Des modifications attendent d\'être envoyées. Reconnecte-toi à Internet avant de te déconnecter.' : 'Déconnexion impossible. Vérifie ta connexion.'); } loadN++; store.user = null; D = Object.fromEntries(COLS.map(c => [c, {}])); sheet.close(); },
  seed: () => bulk(seed.filter(s => !D.items[s.id]), 'Import', async ({ id, file, ...x }) => { const r = await fetch('seed/' + file); if (!r.ok) throw new Error(file); await store.put('items', id, { ...x, photo: await store.upload(await r.blob()) }); }),
  migrate: async () => { if (await bring(oldLocal.data, oldLocal.store.photo, 'Envoi')) { localStorage.setItem(sentKey(), '1'); if (sheet.open) again(); } },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; if (b.closest('label')) e.preventDefault(); A[b.dataset.a]?.(b.dataset.x); });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { F.q = t.value; $('#grid').innerHTML = gridItems(); }
  if (t.id === 'k-name') K.name = t.value; if (t.id === 'g-text') G.text = t.value;
  if (t.id === 'g-temp') { G.temp = +t.value; G.touched = true; t.parentNode.firstChild.textContent = `Température : ${G.temp} °C`; }
  if (t.id === 'r-size') R.size = +t.value;
  const rk = { 'r-rot': 'rot', 'r-light': 'light', 'r-warm': 'warm' }[t.id]; if (rk) { R.q.p[rk] = +t.value; cancelAnimationFrame(R.raf); R.raf = requestAnimationFrame(drawR); }
  if (t.dataset.t) T.t[t.dataset.t] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? +t.value : t.value;
  const q = t.dataset.k && t.closest('[data-q]'); if (q) { const o = queue.find(x => x.id === q.dataset.q); o.x[t.dataset.k] = t.dataset.k === 'warm' ? +t.value : t.value; o.touched.add(t.dataset.k); }
});
document.addEventListener('change', e => {
  const t = e.target; if (t.id === 'file') { const f = [...t.files]; t.value = ''; addFiles(f); }
  if (t.id === 'r-auto') { R.q.p.auto = t.checked; drawR(); }
  if (t.id === 'warm') { F.warm = +t.value; $('#grid').innerHTML = gridItems(); }
  if (t.id === 'sort') { F.sort = t.value; $('#grid').innerHTML = gridItems(); }
  if (t.id === 'g-city') { G.place = t.value.trim(); G.touched = false; localStorage.setItem(CITY, G.place); ideaWeather(G); }
  if (t.id === 'backup') { const f = t.files[0]; t.value = ''; if (f) restore(f); }
  const it = t.dataset.k && t.closest('[data-item]'); if (it) { const id = it.dataset.item, v = t.dataset.k === 'warm' ? +t.value : t.value.trim(); if (v !== '') put('items', id, { ...D.items[id], [t.dataset.k]: v }); }
  if (t.dataset.c === 'pack') { const x = D.trips[tripId]; put('trips', tripId, { ...x, packed: { ...x.packed, [t.dataset.x]: t.checked } }); const y = scrollY; render(); scrollTo(0, y); }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.dataset.f;
  if (f === 'extra') { const n = $('#extra').value.trim(), t = D.trips[tripId]; if (n && !t.extras.some(x => x.name === n)) { put('trips', tripId, { ...t, extras: [...t.extras, { name: n, qty: 1, mine: true }] }); render(); $('#extra').focus(); } }
  if (f === 'trip') { const { id, t } = T; if (t.end < t.start) return toast('Le retour est avant le départ.'); if (L.range(t.start, addDays(t.end, 1)).length > 31) return toast('Choisis un voyage de 30 jours au plus.'); if (t.tmin > t.tmax) [t.tmin, t.tmax] = [t.tmax, t.tmin];
    const old = D.trips[id], key = id ?? uid(), redo = !old || ['start', 'end', 'tmin', 'tmax', 'rain', 'bag'].some(k => old[k] !== t[k]) || String(old.acts) !== String(t.acts);
    if (redo) { delete t.days; delete t.note; } t.dest = t.dest.trim(); put('trips', key, t); tripId = key; view = 'voyages'; sheet.close(); go('voyages'); if (!old) pack(key);
    else if (redo && old.days?.length) toast('Voyage modifié, valise à refaire', () => { if (D.trips[key]) put('trips', key, old); render(); }); }
  if (f === 'auth') {
    const mail = $('#a-mail')?.value.trim(), password = $('#a-pass')?.value, au = store.auth, back = location.origin + location.pathname; authErr = '';
    const r = authMode === 'in' ? await au.signInWithPassword({ email: mail, password }) : authMode === 'up' ? await au.signUp({ email: mail, password, options: { emailRedirectTo: back } }) : authMode === 'lost' ? await au.resetPasswordForEmail(mail, { redirectTo: back }) : await au.updateUser({ password });
    const code = r.error && (r.error.code ?? (/invalid login/i.test(r.error.message) ? 'invalid_credentials' : /already registered/i.test(r.error.message) ? 'user_already_exists' : ''));
    if (r.error) authErr = { invalid_credentials: 'E-mail ou mot de passe incorrect.', email_not_confirmed: "Confirme d'abord ton adresse avec le lien reçu par e-mail.", signup_disabled: 'Les inscriptions sont fermées.', weak_password: 'Choisis un mot de passe plus long.', over_email_send_rate_limit: "Trop d'e-mails envoyés. Réessaie plus tard.", user_already_exists: 'Un compte existe déjà avec cet e-mail. Connecte-toi avec son mot de passe.', email_exists: 'Un compte existe déjà avec cet e-mail. Connecte-toi avec son mot de passe.', email_provider_disabled: 'La connexion par e-mail est désactivée dans Supabase.' }[code] ?? (r.error.status ? `Supabase a refusé la demande (${code || r.error.status}).` : 'La demande a échoué. Vérifie ta connexion et réessaie.');
    else if (authMode === 'lost') authErr = 'Si un compte existe, le lien est parti par e-mail.';
    else if (authMode === 'up' && !r.data.session) { authMode = 'in'; authErr = 'Ouvre le lien reçu par e-mail, puis connecte-toi.'; }
    else { store.user = r.data.user; authMode = 'in'; try { return await enter(); } catch (x) { console.error(x); authErr = 'Connexion réussie, mais la base ne répond pas. La migration SQL est-elle appliquée ?'; store.user = null; } }
    if (['user_already_exists', 'email_exists'].includes(code)) authMode = 'in';
    render(); if ($('#a-mail') && mail) $('#a-mail').value = mail;
  }
});
addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS[v] && v !== view) go(v); });
addEventListener('beforeunload', e => { if (queue.length || shopping.size) e.preventDefault(); });
// Au changement de jour, le calendrier suit s'il montrait aujourd'hui. Pas pendant qu'un panneau est ouvert : il vise le jour choisi.
let now = today();
function newDay() { const t = today(); if (t === now || sheet.open) return false; if (C.sel === now) { C.sel = t; C.month = t.slice(0, 7); } now = t; return true; }
setInterval(() => { if (newDay()) render(); }, 60000);
let hiddenAt = 0; document.addEventListener('visibilitychange', async () => { if (document.hidden) return void (hiddenAt = Date.now()); if (newDay()) render(); if (store?.mode === 'supabase' && store.user && Date.now() - hiddenAt > 60000 && !sheet.open && !busy) try { await Promise.all(Object.values(chains)); await enter(); } catch (e) { console.error(e); } });

// ---------- Tirer vers le bas pour actualiser ----------
const ptr = $('#ptr'), PULL = 70; let pull = null, refreshing = false;
async function refresh() {
  if (refreshing) return; refreshing = true; ptr.hidden = false; ptr.classList.add('on'); ptr.style.setProperty('--y', '56px');
  try { await Promise.all(Object.values(chains)); await enter(); toast('À jour'); } catch (e) { console.error(e); toast('Actualisation impossible. Vérifie ta connexion.'); }
  refreshing = false; ptr.hidden = true; ptr.classList.remove('on');
}
const canPull = () => store && !(store.mode === 'supabase' && !store.user) && !sheet.open && !busy && !refreshing && scrollY <= 0;
document.addEventListener('touchstart', e => { pull = e.touches.length === 1 && canPull() && e.target.type !== 'range' ? { x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0, on: false } : null; }, { passive: true });
document.addEventListener('touchmove', e => {
  if (!pull) return; const dx = e.touches[0].clientX - pull.x, dy = e.touches[0].clientY - pull.y;
  if (!pull.on) { if (!dx && !dy) return; if (e.touches.length > 1 || dy <= Math.abs(dx) || scrollY > 0) return void (pull = null); pull.on = true; }
  if (e.cancelable) e.preventDefault();
  pull.d = Math.min(110, Math.max(0, dy) * .5); ptr.hidden = !pull.d; ptr.style.setProperty('--y', pull.d + 'px'); ptr.style.setProperty('--p', Math.min(1, pull.d / PULL));
}, { passive: false });
const endPull = go => { const p = pull; pull = null; if (!p?.on) return; if (go && p.d >= PULL) refresh(); else ptr.hidden = true; };
document.addEventListener('touchend', () => endPull(true)); document.addEventListener('touchcancel', () => endPull(false));

// ---------- Démarrage ----------
try {
  if (VIEWS[location.hash.slice(1)]) view = location.hash.slice(1);
  const cfg = window.PENDERIE ?? {}, dev = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (dev) seed = await fetch('seed/seed.json').then(r => r.ok ? r.json() : null).catch(() => null);
  if ('serviceWorker' in navigator && !dev) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Mode hors ligne indisponible', e));
  navigator.storage?.persist?.();
  if (cfg.url && cfg.key) {
    // Lu avant supabase-js, qui efface l'adresse et peut annoncer la récupération avant qu'on l'écoute.
    const recovery = location.hash.includes('type=recovery');
    store = await remoteStore(cfg);
    store.onsync = s => { sync = s; showSync(); if (s.refused) toast(`${s.refused} modification(s) refusée(s) par Supabase. Actualise, puis recommence.`); };
    addEventListener('online', showSync); addEventListener('offline', showSync);
    if (recovery && store.user) { store.user = null; authMode = 'set'; }
    store.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') { store.user = null; render(); } });
    const loc = await localStore().catch(() => null), data = await loc?.load(); if (data && Object.values(data).some(x => Object.keys(x).length)) oldLocal = { store: loc, data };
    if (store.user && authMode !== 'set') {
      // La copie de l'appareil s'affiche tout de suite, puis Supabase la met à jour.
      const copy = await store.cached(), any = COLS.some(c => Object.keys(copy[c]).length); if (any) { D = copy; render(); }
      try { await enter(); } catch (e) { if (store.user && !any) throw e; console.warn(e); }
    } else render();
  } else { store = await localStore(); await enter(); }
} catch (e) { console.error(e); $('#main').innerHTML = '<div class="empty"><h2>Ta penderie ne s\'ouvre pas</h2><p>Vérifie ta connexion, puis recharge la page.</p></div>'; }

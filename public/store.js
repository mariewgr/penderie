// Accès aux données : Supabase si config.js est rempli, sinon ce navigateur (IndexedDB).
export const COLS = ['items', 'outfits', 'plans', 'trips'];
const uid = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
// Photos d'un vêtement : celle affichée, et l'autre version s'il a une photo de boutique.
export const photosOf = x => [x.photo, x.original?.photo].filter(Boolean);
const blank = () => Object.fromEntries(COLS.map(c => [c, {}]));

// Ouvre une base et renvoie tx(magasins, mode, f) : f reçoit les magasins, la promesse attend la fin de la transaction.
async function openDb(name, stores) {
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { for (const s of stores) r.result.createObjectStore(s); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  return (s, mode, f) => new Promise((ok, no) => { const t = db.transaction(s, mode), q = f(...[s].flat().map(n => t.objectStore(n))); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); });
}

export async function localStore() {
  const tx = await openDb('penderie', ['docs', 'photos']), urls = {};
  return {
    mode: 'local',
    async load() {
      const [k, v] = await Promise.all([tx('docs', 'readonly', s => s.getAllKeys()), tx('docs', 'readonly', s => s.getAll())]), out = blank();
      k.forEach((key, i) => { const n = key.indexOf('/'); if (out[key.slice(0, n)]) out[key.slice(0, n)][key.slice(n + 1)] = v[i]; });
      await this.sign(Object.values(out.items).flatMap(photosOf)); return out;
    },
    put: (c, id, d) => tx('docs', 'readwrite', s => s.put(d, c + '/' + id)),
    del: (c, id) => tx('docs', 'readwrite', s => s.delete(c + '/' + id)),
    async upload(blob) { const ref = uid(); await tx('photos', 'readwrite', s => s.put(blob, ref)); urls[ref] = URL.createObjectURL(blob); return ref; },
    photo: ref => tx('photos', 'readonly', s => s.get(ref)),
    async sign(refs) { for (const r of refs) if (r && !urls[r]) { const b = await this.photo(r); if (b) urls[r] = URL.createObjectURL(b); } },
    url: ref => urls[ref] ?? '',
    removePhoto: ref => tx('photos', 'readwrite', s => s.delete(ref)),
    ask: async () => { throw { code: 'local' }; },
  };
}

// Mode Supabase, utilisable hors ligne. L'appareil garde une copie des fiches (docs) et des photos.
// Chaque écriture va d'abord dans cette copie et dans la file d'envoi (outbox), puis part vers Supabase dès que possible.
// Clés : « compte/collection/id » pour une fiche, « compte/fichier » pour une photo.
export async function remoteStore({ url, key }) {
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('./supabase.js', import.meta.url).href; s.onload = ok; s.onerror = () => no(new Error('supabase.js introuvable')); document.head.append(s); });
  // La session est lue sur l'appareil : hors ligne, getSession() ne rend rien une fois le jeton expiré.
  const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`, fromLink = location.hash.includes('access_token=');
  let user = null; try { user = JSON.parse(localStorage.getItem(storageKey))?.user ?? null; } catch {}
  const sb = window.supabase.createClient(url, key, { auth: { storageKey } }), B = sb.storage.from('clothes'), WEEK = 604800;
  if (fromLink) user = (await sb.auth.getSession()).data.session?.user ?? user;
  const must = ({ data, error }) => { if (error) throw error; return data; };
  const tx = await openDb('penderie-cache', ['docs', 'photos', 'outbox']), of = who => IDBKeyRange.bound(who + '/', who + '0'), urls = {};
  let signed = {}; try { signed = JSON.parse(localStorage.getItem('penderie-urls')) ?? {}; } catch {}

  // ---------- File d'envoi ----------
  const loads = new Set(); let running = null, more = false, timer, slow, filling = false;
  async function send(e) {
    try {
      if (e.op === 'put') return await sb.from(e.c).upsert({ id: e.id, data: e.data, updated_at: new Date().toISOString() }, { onConflict: 'user_id,id' });
      if (e.op === 'del') return await sb.from(e.c).delete().eq('id', e.id);
      const blob = e.op === 'up' && await tx('photos', 'readonly', p => p.get(e.key));
      const { error } = blob ? await B.upload(e.key, blob, { contentType: blob.type, cacheControl: '31536000', upsert: true }) : await B.remove([e.key]);
      return { error, status: error?.status };
    } catch (error) { return { error }; }
  }
  // Refus définitif du serveur. Tout le reste (réseau, session expirée, surcharge) sera retenté.
  const refusedBy = s => s >= 400 && s < 500 && ![401, 408, 429].includes(s);
  const count = who => tx('outbox', 'readonly', o => o.count(of(who)));
  async function pass() {
    const who = user?.id; if (!who) return;
    const list = await tx('outbox', 'readonly', o => o.getAll(of(who))); let refused = 0;
    // Sans réseau, supabase-js peut retenter 30 s avant de répondre : on affiche l'attente sans tarder.
    clearTimeout(slow); slow = setTimeout(async () => api.onsync?.({ pending: await count(who), refused: 0 }), 1000);
    if (list.length && navigator.onLine) {
      let stop = (await sb.auth.getSession()).data.session?.user.id !== who;
      // Les photos avant les fiches qui les montrent, les suppressions de photos à la fin.
      for (const ops of [['up'], ['put', 'del'], ['rm']]) {
        const q = list.filter(e => ops.includes(e.op));
        await Promise.all(Array.from({ length: 5 }, async () => {
          while (!stop && q.length) {
            const e = q.shift(), { error, status } = await send(e);
            if (error) { console.error(error); if (!refusedBy(status)) { stop = true; return; } refused++; }
            for (const s of loads) s.add(e.key);
            await tx('outbox', 'readwrite', o => { const r = o.get(e.key); r.onsuccess = () => { if (r.result?.n === e.n) o.delete(e.key); }; });
          }
        }));
      }
    }
    const pending = await count(who); clearTimeout(slow);
    clearTimeout(timer); if (pending) timer = setTimeout(flush, 30000);
    api.onsync?.({ pending, refused });
  }
  function flush() { more = true; return running ??= (async () => { try { while (more) { more = false; await pass(); } } catch (e) { console.error(e); } finally { running = null; } })(); }
  async function write(key, e, local) { await tx(['docs', 'photos', 'outbox'], 'readwrite', (d, p, o) => { local(d, p); o.put({ ...e, key, n: uid() }, key); }); flush(); }
  addEventListener('online', flush);

  // ---------- Photos ----------
  const refsOf = out => [...new Set(Object.values(out.items).flatMap(photosOf))];
  const show = (ref, blob) => { urls[ref] ??= URL.createObjectURL(blob); };
  async function sign(refs) {
    const now = Date.now() / 1000, need = refs.filter(r => !urls[r] && !(signed[r]?.[1] > now + 86400));
    for (let i = 0; i < need.length; i += 200) for (const r of must(await B.createSignedUrls(need.slice(i, i + 200), WEEK))) if (r.signedUrl) signed[r.path] = [r.signedUrl, now + WEEK];
    if (need.length) try { localStorage.setItem('penderie-urls', JSON.stringify(signed)); } catch {}
  }
  // Copie en arrière-plan les photos qui ne sont pas encore sur l'appareil.
  async function fill(refs, who) {
    if (filling) return; filling = true;
    try { for (const r of refs) if (!urls[r]) { const { data } = await B.download(r); if (user?.id !== who) break; if (data) { await tx('photos', 'readwrite', p => p.put(data, r)); show(r, data); } } }
    catch (e) { console.warn(e); } finally { filling = false; }
  }

  // Erreur d'une fonction Supabase : le code qu'elle renvoie, ou « missing » si elle n'est pas déployée.
  const failure = async ({ context: r }) => ({ code: (await r?.json?.().catch(() => null))?.error ?? (r?.status === 404 ? 'missing' : 'unknown') });
  const api = {
    mode: 'supabase', auth: sb.auth, onsync: null,
    get user() { return user; }, set user(u) { user = u; },
    // Ce que l'appareil a déjà, sans réseau.
    async cached() {
      const out = blank(), who = user.id; let k, v;
      await tx('docs', 'readonly', d => { k = d.getAllKeys(of(who)); v = d.getAll(of(who)); });
      k.result.forEach((key, i) => { const [, c, ...id] = key.split('/'); out[c][id.join('/')] = v.result[i]; });
      await tx('photos', 'readonly', p => { for (const r of refsOf(out)) if (!urls[r]) { const q = p.get(r); q.onsuccess = () => { if (q.result) show(r, q.result); }; } });
      return out;
    },
    // Met la copie à jour depuis Supabase, sans toucher à ce qui attend d'être envoyé ou l'a été pendant la lecture.
    async load() {
      const who = user.id, sent = new Set(); loads.add(sent);
      try {
        await flush(); if (!navigator.onLine) throw new Error('hors ligne');
        const server = new Map();
        await Promise.all(COLS.map(async c => {
          for (let at = 0; ; at += 500) {
            const rows = must(await sb.from(c).select('id,data').order('id').range(at, at + 499));
            for (const r of rows) server.set(`${who}/${c}/${r.id}`, r.data);
            if (rows.length < 500) break;
          }
        }));
        if (user?.id !== who) throw new Error('compte changé');
        await tx(['docs', 'photos', 'outbox'], 'readwrite', (d, p, o) => {
          const wait = o.getAll(of(who)), docs = d.getAllKeys(of(who)), photos = p.getAllKeys(of(who));
          photos.onsuccess = () => {
            const skip = new Set([...sent, ...wait.result.map(e => e.key)]), used = new Set([...server.values(), ...wait.result.map(e => e.data)].flatMap(x => x ? photosOf(x) : []));
            for (const k of docs.result) if (!server.has(k) && !skip.has(k)) d.delete(k);
            for (const [k, x] of server) if (!skip.has(k)) d.put(x, k);
            for (const k of photos.result) if (!used.has(k) && !skip.has(k)) p.delete(k);
          };
        });
        const out = await this.cached(), refs = refsOf(out); await sign(refs); fill(refs, who); return out;
      } finally { loads.delete(sent); }
    },
    put: (c, id, data) => { const k = `${user.id}/${c}/${id}`; return write(k, { op: 'put', c, id, data }, d => d.put(data, k)); },
    del: (c, id) => { const k = `${user.id}/${c}/${id}`; return write(k, { op: 'del', c, id }, d => d.delete(k)); },
    async upload(blob) { const ref = `${user.id}/${uid()}.${blob.type.split('/')[1]}`; await write(ref, { op: 'up' }, (d, p) => p.put(blob, ref)); show(ref, blob); return ref; },
    photo: async ref => await tx('photos', 'readonly', p => p.get(ref)) ?? must(await B.download(ref)),
    url: ref => urls[ref] ?? signed[ref]?.[0] ?? '',
    removePhoto: ref => write(ref, { op: 'rm' }, (d, p) => p.delete(ref)),
    async ask(task, text) {
      if (!navigator.onLine) throw { code: 'offline' };
      const { data, error } = await sb.functions.invoke('claude', { body: { task, text } });
      if (error) throw await failure(error);
      return data;
    },
    // Fonction « boutique » : { tag: [photos] } rend { items }, { image, hint } rend { image }.
    async google(body) {
      if (!navigator.onLine) throw { code: 'offline' };
      const { data, error } = await sb.functions.invoke('boutique', { body });
      if (error) throw await failure(error);
      return data;
    },
    // Refuse tant que des modifications attendent : la copie de l'appareil est effacée ensuite.
    async signOut() {
      const who = user.id; await Promise.race([flush(), new Promise(r => setTimeout(r, 5000))]); if (await count(who)) throw { code: 'pending' };
      must(await sb.auth.signOut({ scope: 'local' }));
      await tx(['docs', 'photos'], 'readwrite', (d, p) => { d.delete(of(who)); p.delete(of(who)); });
      for (const r in urls) { URL.revokeObjectURL(urls[r]); delete urls[r]; }
      signed = {}; try { localStorage.removeItem('penderie-urls'); } catch {}
    },
  };
  return api;
}

// Accès aux données : Supabase si config.js est rempli, sinon ce navigateur (IndexedDB).
export const COLS = ['items', 'outfits', 'plans', 'trips'];
const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
const uid = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export async function localStore() {
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open('penderie', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('photos'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const tx = (s, mode, f) => new Promise((ok, no) => { const t = db.transaction(s, mode), q = f(t.objectStore(s)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); });
  const urls = {};
  return {
    mode: 'local',
    async load() {
      const [k, v] = await Promise.all([tx('docs', 'readonly', s => s.getAllKeys()), tx('docs', 'readonly', s => s.getAll())]);
      const out = Object.fromEntries(COLS.map(c => [c, {}]));
      k.forEach((key, i) => { const n = key.indexOf('/'); if (out[key.slice(0, n)]) out[key.slice(0, n)][key.slice(n + 1)] = v[i]; });
      await this.sign(Object.values(out.items).map(x => x.photo)); return out;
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

export async function remoteStore({ url, key }) {
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = CDN; s.onload = ok; s.onerror = () => no(new Error('Connexion impossible au service.')); document.head.append(s); });
  const sb = window.supabase.createClient(url, key), B = sb.storage.from('clothes'), WEEK = 604800;
  const must = ({ data, error }) => { if (error) throw error; return data; };
  let user = (await sb.auth.getSession()).data.session?.user ?? null, signed = {};
  try { signed = JSON.parse(localStorage.getItem('penderie-urls')) ?? {}; } catch {}
  return {
    mode: 'supabase', auth: sb.auth,
    get user() { return user; }, set user(u) { user = u; },
    async load() {
      const out = {};
      await Promise.all(COLS.map(async c => {
        out[c] = {};
        for (let at = 0; ; at += 500) {
          const rows = must(await sb.from(c).select('id,data').order('id').range(at, at + 499));
          for (const r of rows) out[c][r.id] = r.data;
          if (rows.length < 500) break;
        }
      }));
      await this.sign(Object.values(out.items).map(x => x.photo)); return out;
    },
    put: async (c, id, data) => must(await sb.from(c).upsert({ id, data, updated_at: new Date().toISOString() }, { onConflict: 'user_id,id' })),
    del: async (c, id) => must(await sb.from(c).delete().eq('id', id)),
    async upload(blob) {
      const ref = `${user.id}/${uid()}.${blob.type.split('/')[1]}`;
      must(await B.upload(ref, blob, { contentType: blob.type, cacheControl: '31536000' }));
      await this.sign([ref]); return ref;
    },
    async sign(refs) {
      const now = Date.now() / 1000, need = [...new Set(refs)].filter(r => r && !(signed[r]?.[1] > now + 86400));
      for (let i = 0; i < need.length; i += 200) for (const r of must(await B.createSignedUrls(need.slice(i, i + 200), WEEK))) if (r.signedUrl) signed[r.path] = [r.signedUrl, now + WEEK];
      if (need.length) try { localStorage.setItem('penderie-urls', JSON.stringify(signed)); } catch {}
    },
    url: ref => signed[ref]?.[0] ?? '',
    removePhoto: async ref => must(await B.remove([ref])),
    async ask(task, text, images) {
      const { data, error } = await sb.functions.invoke('claude', { body: { task, text, images } });
      if (error) { const s = error.context?.status; throw { code: s === 429 ? 'rate' : s === 403 ? 'not_allowed' : s === 404 ? 'missing' : 'claude' }; }
      return data;
    },
    async signOut() { await sb.auth.signOut({ scope: 'local' }); try { localStorage.removeItem('penderie-urls'); } catch {} },
  };
}

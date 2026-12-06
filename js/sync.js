/* Sinkronisasi ke Supabase (offline-first).
 *
 * Data selalu disimpan dulu di perangkat (IndexedDB). Perubahan diberi tanda `_dirty`,
 * lalu dikirim ke Supabase saat ada internet. Perubahan dari perangkat lain diambil
 * berdasarkan kolom `server_updated_at`. Bentrok diselesaikan per pesanan: yang terakhir
 * diubah (updatedAt) yang dipakai.
 *
 * Memakai REST API Supabase langsung (tanpa library), jadi tidak perlu file dari internet.
 */
const Sync = (() => {
  'use strict';
  const BUCKET = 'seserahan-photos';
  const PAGE = 500;
  const OVERLAP_MS = 2 * 60 * 1000;

  let cfg = { key: 'sync' };
  let running = false;
  let again = false;
  let timer = null;
  const state = { status: 'off', message: '', pending: 0, lastSync: null };
  const listeners = new Set();
  const hooks = { onRemoteChange: null, getSettings: null, applySettings: null };

  /* ---------- Konfigurasi ---------- */
  async function load() {
    cfg = (await DB.get('settings', 'sync')) || { key: 'sync' };
    state.lastSync = cfg.lastSyncAt || null;
    if (!configured()) state.status = 'off';
    else if (!signedIn()) state.status = 'auth';
    else state.status = navigator.onLine ? 'idle' : 'offline';
    await updatePending();
  }
  async function saveCfg(patch) {
    Object.assign(cfg, patch);
    await DB.put('settings', cfg);
  }
  const configured = () => !!(cfg.url && cfg.anonKey);
  const signedIn = () => configured() && !!cfg.session?.refresh_token;

  function setState(patch) {
    Object.assign(state, patch);
    listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } });
  }

  /* ---------- HTTP ---------- */
  const base = () => cfg.url.replace(/\/+$/, '');

  async function authCall(path, body) {
    const res = await fetch(`${base()}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(j.error_description || j.msg || j.message || j.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return j;
  }

  function storeSession(j) {
    return saveCfg({
      session: {
        access_token: j.access_token,
        refresh_token: j.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
        email: j.user?.email || cfg.session?.email || '',
      },
    });
  }

  async function refresh() {
    try {
      await storeSession(await authCall('token?grant_type=refresh_token', { refresh_token: cfg.session.refresh_token }));
    } catch (e) {
      if (e.status && e.status >= 400 && e.status < 500) {
        await saveCfg({ session: null });
        setState({ status: 'auth', message: 'Sesi login berakhir. Silakan login ulang.' });
      }
      throw e;
    }
  }

  async function token() {
    if (!cfg.session) throw new Error('Belum login');
    if (cfg.session.expires_at - 60 < Date.now() / 1000) await refresh();
    return cfg.session.access_token;
  }

  async function api(path, opts = {}, retry = true) {
    const t = await token();
    const res = await fetch(base() + path, {
      ...opts,
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${t}`, ...(opts.headers || {}) },
    });
    if (res.status === 401 && retry) {
      await refresh();
      return api(path, opts, false);
    }
    if (!res.ok) {
      const txt = await res.text();
      let msg = txt;
      try { const j = JSON.parse(txt); msg = j.message || j.error || txt; } catch (e) { /* teks biasa */ }
      const err = new Error(`${res.status}: ${msg}`);
      err.status = res.status;
      throw err;
    }
    return res;
  }

  const rest = (path, opts) => api(`/rest/v1/${path}`, opts);

  async function upsert(table, rows) {
    for (let i = 0; i < rows.length; i += 50) {
      await rest(table, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows.slice(i, i + 50)),
      });
    }
  }

  async function selectSince(table, since) {
    const out = [];
    let cursor = since;
    for (;;) {
      const filter = cursor ? `&server_updated_at=gt.${encodeURIComponent(cursor)}` : '';
      const rows = await (await rest(`${table}?select=*&order=server_updated_at.asc&limit=${PAGE}${filter}`)).json();
      out.push(...rows);
      if (rows.length < PAGE) break;
      cursor = rows[rows.length - 1].server_updated_at;
    }
    return out;
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  const photoPath = (p) => `${p.orderId}/${p.id}.${String(p.data || '').startsWith('data:image/png') ? 'png' : 'jpg'}`;
  const strip = (o) => { const c = { ...o }; delete c._dirty; return c; };

  /* ---------- Kirim ---------- */
  async function push() {
    // 1. Penghapusan
    const tombs = await DB.getAll('tombstones');
    const tPhotos = tombs.filter((t) => t.table === 'photos');
    const tOrders = tombs.filter((t) => t.table === 'orders');
    for (const t of tPhotos) {
      if (t.path) await api(`/storage/v1/object/${BUCKET}/${t.path}`, { method: 'DELETE' }).catch(() => {});
    }
    await upsert('photos', tPhotos.map((t) => ({ id: t.id, order_id: t.orderId || null, deleted: true, updated_at: t.at })));
    await upsert('orders', tOrders.map((t) => ({ id: t.id, data: null, deleted: true, updated_at: t.at })));
    for (const t of tombs) await DB.del('tombstones', t.key);

    // 2. Foto baru (file ke Storage, data ke tabel)
    const photos = (await DB.getAll('photos')).filter((p) => p._dirty);
    for (const p of photos) {
      const path = photoPath(p);
      const blob = await (await fetch(p.data)).blob();
      await api(`/storage/v1/object/${BUCKET}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'true' },
        body: blob,
      });
      await upsert('photos', [{
        id: p.id, order_id: p.orderId, kind: p.kind, path,
        thumb: p.thumb === p.data ? null : p.thumb,
        created_at: p.createdAt || Date.now(), updated_at: p.createdAt || Date.now(), deleted: false,
      }]);
      const cur = await DB.get('photos', p.id);
      if (cur) { cur._dirty = false; await DB.put('photos', cur); }
    }

    // 3. Pesanan
    const orders = (await DB.getAll('orders')).filter((o) => o._dirty);
    await upsert('orders', orders.map((o) => ({ id: o.id, data: strip(o), updated_at: o.updatedAt || Date.now(), deleted: false })));
    for (const o of orders) {
      const cur = await DB.get('orders', o.id);
      // Jangan hapus tanda jika pesanan diubah lagi selama proses kirim.
      if (cur && cur.updatedAt === o.updatedAt) { cur._dirty = false; await DB.put('orders', cur); }
    }

    // 4. Profil usaha
    if (cfg.settingsDirty && hooks.getSettings) {
      const s = hooks.getSettings();
      await upsert('app_settings', [{ id: 'main', data: s, updated_at: s.updatedAt || Date.now() }]);
      await saveCfg({ settingsDirty: false });
    }
  }

  /* ---------- Ambil ---------- */
  async function pull() {
    const since = cfg.lastPull ? new Date(new Date(cfg.lastPull).getTime() - OVERLAP_MS).toISOString() : null;
    const [rOrders, rPhotos, rSettings] = await Promise.all([
      selectSince('orders', since), selectSince('photos', since), selectSince('app_settings', since),
    ]);
    let changed = false;
    let maxTs = cfg.lastPull || null;
    const seen = (r) => { if (!maxTs || r.server_updated_at > maxTs) maxTs = r.server_updated_at; };

    for (const r of rPhotos) {
      const local = await DB.get('photos', r.id);
      if (r.deleted) {
        if (local) { await DB.del('photos', r.id); changed = true; }
      } else if (!local && r.path) {
        let data = null;
        try {
          data = await blobToDataURL(await (await api(`/storage/v1/object/authenticated/${BUCKET}/${r.path}`)).blob());
        } catch (e) {
          if (!e.status) throw e; // gangguan jaringan: coba lagi nanti
          data = r.thumb || null; // file hilang di server: pakai thumbnail saja
        }
        if (data) {
          await DB.put('photos', {
            id: r.id, orderId: r.order_id, kind: r.kind, data, thumb: r.thumb || data, createdAt: r.created_at, _dirty: false,
          });
          changed = true;
        }
      }
      seen(r);
    }

    for (const r of rOrders) {
      const local = await DB.get('orders', r.id);
      const localNewer = local && local._dirty && (local.updatedAt || 0) >= (r.updated_at || 0);
      if (r.deleted) {
        if (local && !localNewer) {
          await DB.del('orders', r.id);
          await DB.deleteByIndex('photos', 'orderId', r.id);
          changed = true;
        }
      } else if (r.data && !localNewer && !(local && !local._dirty && local.updatedAt === r.updated_at)) {
        await DB.put('orders', { ...r.data, _dirty: false });
        changed = true;
      }
      seen(r);
    }

    for (const r of rSettings) {
      if (r.id === 'main' && r.data && !cfg.settingsDirty && hooks.applySettings) {
        if (await hooks.applySettings(r.data, r.updated_at)) changed = true;
      }
      seen(r);
    }

    await saveCfg({ lastPull: maxTs });
    return changed;
  }

  /* ---------- Siklus ---------- */
  async function updatePending() {
    const [orders, photos, tombs] = await Promise.all([DB.getAll('orders'), DB.getAll('photos'), DB.getAll('tombstones')]);
    const n = orders.filter((o) => o._dirty).length + photos.filter((p) => p._dirty).length + tombs.length;
    setState({ pending: configured() ? n : 0 });
  }

  async function sync() {
    if (!configured()) { setState({ status: 'off' }); return; }
    if (!signedIn()) { setState({ status: 'auth' }); return; }
    if (!navigator.onLine) { await updatePending(); setState({ status: 'offline' }); return; }
    if (running) { again = true; return; }
    running = true;
    setState({ status: 'syncing', message: '' });
    try {
      await push();
      const changed = await pull();
      const now = Date.now();
      await saveCfg({ lastSyncAt: now });
      setState({ status: 'ok', lastSync: now, message: '' });
      if (changed && hooks.onRemoteChange) hooks.onRemoteChange();
    } catch (e) {
      console.error('Sinkronisasi gagal:', e);
      if (state.status !== 'auth') {
        setState({ status: navigator.onLine ? 'error' : 'offline', message: friendly(e) });
      }
    } finally {
      running = false;
      await updatePending();
      if (again) { again = false; schedule(1000); }
    }
  }

  function friendly(e) {
    const m = String(e.message || e);
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Tidak bisa terhubung ke server Supabase.';
    if (/relation .* does not exist|Could not find the table/i.test(m)) return 'Tabel belum dibuat. Jalankan skrip SQL setup di Supabase.';
    if (/row-level security|permission denied|42501/i.test(m)) return 'Akses ditolak. Pastikan email Anda terdaftar di tabel allowed_emails.';
    if (/Bucket not found/i.test(m)) return 'Bucket foto belum dibuat. Jalankan skrip SQL setup di Supabase.';
    return m;
  }

  function schedule(ms = 3000) {
    if (!signedIn()) { updatePending(); return; }
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
  }

  function start() {
    window.addEventListener('online', () => schedule(500));
    window.addEventListener('offline', () => setState({ status: signedIn() ? 'offline' : state.status }));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(500); });
    setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 60 * 1000);
    schedule(800);
  }

  /* ---------- API publik ---------- */
  async function signIn(url, anonKey, email, password) {
    url = url.trim().replace(/\/+$/, '');
    if (!/^https:\/\/.+/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) throw new Error('Project URL harus diawali https://');
    const prev = { url: cfg.url, anonKey: cfg.anonKey };
    cfg.url = url;
    cfg.anonKey = anonKey.trim();
    try {
      const j = await authCall('token?grant_type=password', { email: email.trim(), password });
      const sameProject = prev.url === cfg.url;
      await saveCfg({ url: cfg.url, anonKey: cfg.anonKey, lastPull: sameProject ? cfg.lastPull : null });
      await storeSession(j);
      setState({ status: 'idle', message: '' });
    } catch (e) {
      Object.assign(cfg, prev);
      if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) throw new Error('Tidak bisa terhubung. Periksa Project URL dan koneksi internet.');
      if (/Invalid login credentials/i.test(e.message)) throw new Error('Email atau password salah.');
      if (/Invalid API key/i.test(e.message)) throw new Error('Anon key salah.');
      throw e;
    }
  }

  async function signOut() {
    await saveCfg({ session: null });
    setState({ status: 'auth', message: '' });
  }

  async function disconnect() {
    await saveCfg({ url: '', anonKey: '', session: null, lastPull: null, settingsDirty: false });
    await DB.clear('tombstones');
    setState({ status: 'off', message: '', pending: 0 });
  }

  async function markAllDirty() {
    const orders = await DB.getAll('orders');
    orders.forEach((o) => { o._dirty = true; });
    await DB.putMany('orders', orders);
    const photos = await DB.getAll('photos');
    photos.forEach((p) => { p._dirty = true; });
    for (let i = 0; i < photos.length; i += 50) await DB.putMany('photos', photos.slice(i, i + 50));
    await saveCfg({ settingsDirty: true });
    await updatePending();
  }

  async function tombstone(table, id, extra = {}) {
    if (!configured()) return;
    await DB.put('tombstones', { key: `${table}:${id}`, table, id, at: Date.now(), ...extra });
  }

  return {
    load, start, sync, schedule, signIn, signOut, disconnect, markAllDirty, tombstone, photoPath,
    configured, signedIn, hooks, state,
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    email: () => cfg.session?.email || '',
    url: () => cfg.url || '',
    deviceCode: () => cfg.deviceCode || '',
    setDeviceCode: (c) => saveCfg({ deviceCode: c }),
    markSettingsDirty: async () => { if (configured()) { await saveCfg({ settingsDirty: true }); schedule(); } },
    resetCursor: () => saveCfg({ lastPull: null }),
  };
})();

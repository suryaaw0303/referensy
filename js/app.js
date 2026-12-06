/* Ayu Wedding Decoration — Aplikasi Manajemen Seserahan (offline) */
(() => {
  'use strict';
  const { $, $$, esc, nl2br, h, uid, fmt, toast, modal, confirmDialog } = UI;
  const view = $('#view');

  /* =========================================================
   * Konstanta
   * ======================================================= */
  const STATUS = {
    draft: { label: 'Menunggu Serah Terima', short: 'Menunggu', cls: 'st-draft' },
    received: { label: 'Barang Diterima', short: 'Diterima', cls: 'st-received' },
    process: { label: 'Proses Hias', short: 'Proses', cls: 'st-process' },
    done: { label: 'Siap Diambil', short: 'Siap', cls: 'st-done' },
    picked: { label: 'Sudah Diambil', short: 'Diambil', cls: 'st-picked' },
  };
  const STATUS_ORDER = ['draft', 'received', 'process', 'done', 'picked'];
  const CATEGORIES = [
    'Perlengkapan Sholat', 'Al-Qur\'an', 'Pakaian / Kain', 'Pakaian Dalam', 'Sepatu / Sandal',
    'Tas / Dompet', 'Kosmetik & Skincare', 'Parfum', 'Perhiasan / Aksesoris', 'Jam Tangan',
    'Perlengkapan Mandi', 'Makanan / Kue', 'Buah', 'Uang / Mahar', 'Lainnya',
  ];
  const PRESETS = [
    ['Mukena', 'Perlengkapan Sholat'], ['Sajadah', 'Perlengkapan Sholat'], ['Al-Qur\'an', 'Al-Qur\'an'],
    ['Kebaya', 'Pakaian / Kain'], ['Kain Batik', 'Pakaian / Kain'], ['Gamis', 'Pakaian / Kain'],
    ['Pakaian Dalam', 'Pakaian Dalam'], ['Sepatu', 'Sepatu / Sandal'], ['Sandal', 'Sepatu / Sandal'],
    ['Tas', 'Tas / Dompet'], ['Dompet', 'Tas / Dompet'], ['Make Up Set', 'Kosmetik & Skincare'],
    ['Skincare Set', 'Kosmetik & Skincare'], ['Parfum', 'Parfum'], ['Perhiasan', 'Perhiasan / Aksesoris'],
    ['Jam Tangan', 'Jam Tangan'], ['Handuk', 'Perlengkapan Mandi'], ['Alat Mandi', 'Perlengkapan Mandi'],
    ['Kue', 'Makanan / Kue'], ['Buah-buahan', 'Buah'], ['Mahar', 'Uang / Mahar'],
  ];
  const CONDITIONS = ['Baik', 'Kemasan Rusak', 'Lecet / Cacat', 'Tanpa Kemasan', 'Kurang Lengkap'];
  const EVENT_TYPES = ['Lamaran', 'Akad Nikah', 'Resepsi', 'Tunangan', 'Siraman', 'Lainnya'];
  const PAY_METHODS = ['Tunai', 'Transfer', 'QRIS', 'Lainnya'];

  const DEFAULT_SETTINGS = {
    key: 'main',
    bizName: 'Ayu Wedding Decoration',
    bizTagline: 'Seserahan · Hantaran · Dekorasi Pernikahan',
    bizAddress: '',
    bizPhone: '',
    bizInstagram: '',
    staff: 'Admin',
    codePrefix: 'AYU',
    terms: [
      'Barang seserahan telah diperiksa bersama dan diterima dalam kondisi sesuai catatan di atas.',
      'Harap menunjukkan tanda terima ini saat pengambilan barang.',
      'Kerusakan/kekurangan yang tidak tercatat saat serah terima di luar tanggung jawab kami.',
      'Barang yang tidak diambil lebih dari 30 hari setelah jadwal pengambilan di luar tanggung jawab kami.',
    ].join('\n'),
    lastBackup: null,
  };

  let SETTINGS = { ...DEFAULT_SETTINGS };
  let installPrompt = null;

  /* =========================================================
   * Data
   * ======================================================= */
  async function loadSettings() {
    SETTINGS = { ...DEFAULT_SETTINGS, ...((await DB.get('settings', 'main')) || {}) };
    $('#brand-name').textContent = SETTINGS.bizName;
  }
  const SHARED_SETTING_KEYS = ['bizName', 'bizTagline', 'bizAddress', 'bizPhone', 'bizInstagram', 'staff', 'codePrefix', 'terms'];
  async function saveSettings(patch, { shared = false } = {}) {
    Object.assign(SETTINGS, patch);
    if (shared) SETTINGS.updatedAt = Date.now();
    await DB.put('settings', SETTINGS);
    $('#brand-name').textContent = SETTINGS.bizName;
    if (shared) Sync.markSettingsDirty();
  }
  Sync.hooks.getSettings = () => {
    if (!SETTINGS.updatedAt) { SETTINGS.updatedAt = Date.now(); DB.put('settings', SETTINGS); }
    const out = { updatedAt: SETTINGS.updatedAt };
    SHARED_SETTING_KEYS.forEach((k) => { out[k] = SETTINGS[k]; });
    return out;
  };
  Sync.hooks.applySettings = async (data, updatedAt) => {
    if ((updatedAt || 0) <= (SETTINGS.updatedAt || 0)) return false;
    SHARED_SETTING_KEYS.forEach((k) => { if (data[k] !== undefined) SETTINGS[k] = data[k]; });
    SETTINGS.updatedAt = updatedAt;
    await DB.put('settings', SETTINGS);
    $('#brand-name').textContent = SETTINGS.bizName;
    return true;
  };
  const staffList = () => SETTINGS.staff.split(',').map((s) => s.trim()).filter(Boolean);

  const getOrders = () => DB.getAll('orders');
  const getOrder = (id) => DB.get('orders', id);

  async function saveOrder(o, logText) {
    o.updatedAt = Date.now();
    o._dirty = true;
    if (logText) {
      o.history = o.history || [];
      o.history.unshift({ at: Date.now(), text: logText });
    }
    await DB.put('orders', o);
    Sync.schedule();
    return o;
  }

  async function removePhoto(id) {
    const p = await DB.get('photos', id);
    if (!p) return;
    await DB.del('photos', id);
    await Sync.tombstone('photos', id, { path: Sync.photoPath(p), orderId: p.orderId });
  }

  async function removeOrder(o) {
    for (const p of await DB.byIndex('photos', 'orderId', o.id)) await removePhoto(p.id);
    await DB.del('orders', o.id);
    await Sync.tombstone('orders', o.id);
    Sync.schedule();
  }

  async function genCode() {
    const d = new Date();
    const prefix = `${(SETTINGS.codePrefix || 'AYU').toUpperCase()}-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${Sync.deviceCode()}`;
    let max = 0;
    (await getOrders()).forEach((o) => {
      if (o.code && o.code.startsWith(prefix)) max = Math.max(max, parseInt(o.code.slice(prefix.length), 10) || 0);
    });
    return prefix + String(max + 1).padStart(3, '0');
  }

  async function addPhoto(orderId, kind, src, { raw = false } = {}) {
    const data = raw ? src : await UI.compressImage(src, 1280, 0.8);
    const thumb = raw ? src : await UI.compressImage(src, 360, 0.72);
    const p = { id: uid(), orderId, kind, data, thumb, createdAt: Date.now(), _dirty: true };
    await DB.put('photos', p);
    return p;
  }
  async function getPhotoMap(orderId) {
    const map = {};
    (await DB.byIndex('photos', 'orderId', orderId)).forEach((p) => { map[p.id] = p; });
    return map;
  }

  function payInfo(o) {
    const total = Number(o.price) || 0;
    const paid = (o.payments || []).reduce((a, p) => a + (Number(p.amount) || 0), 0);
    return { total, paid, rest: Math.max(0, total - paid), lunas: total > 0 && paid >= total };
  }
  const itemCount = (o) => (o.items || []).reduce((a, i) => a + (Number(i.qty) || 0), 0);
  const coupleName = (o) => [o.groom, o.bride].filter(Boolean).join(' & ') || o.client?.name || '-';
  const statusBadge = (s) => `<span class="badge ${STATUS[s]?.cls || ''}">${esc(STATUS[s]?.label || s)}</span>`;

  function waNumber(phone) {
    let p = String(phone || '').replace(/[^\d+]/g, '');
    if (p.startsWith('+')) p = p.slice(1);
    if (p.startsWith('0')) p = '62' + p.slice(1);
    return p;
  }

  function dueClass(o) {
    if (o.status === 'picked') return '';
    const n = fmt.daysUntil(o.dueDate);
    if (n === null) return '';
    if (n < 0) return 'due-late';
    if (n <= 2) return 'due-soon';
    return '';
  }

  /* =========================================================
   * Router
   * ======================================================= */
  const routes = [
    [/^\/?$/, viewDashboard, 'home'],
    [/^\/orders$/, viewOrders, 'orders'],
    [/^\/new$/, () => viewOrderForm(null), 'new'],
    [/^\/order\/([\w-]+)$/, (id, q) => viewOrder(id, q), 'orders'],
    [/^\/order\/([\w-]+)\/edit$/, (id) => viewOrderForm(id), 'orders'],
    [/^\/schedule$/, viewSchedule, 'schedule'],
    [/^\/settings$/, viewSettings, 'settings'],
  ];

  async function render() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, qs] = raw.split('?');
    const query = new URLSearchParams(qs || '');
    for (const [re, fn, nav] of routes) {
      const m = path.match(re);
      if (m) {
        $$('.bottomnav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === nav));
        try {
          await fn(...m.slice(1), query);
        } catch (err) {
          console.error(err);
          view.innerHTML = `<div class="empty"><div class="empty-ico">⚠️</div><p>Terjadi kesalahan: ${esc(err.message)}</p><a class="btn primary" href="#/">Kembali ke Beranda</a></div>`;
        }
        return;
      }
    }
    location.hash = '#/';
  }
  const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

  /* =========================================================
   * Beranda
   * ======================================================= */
  async function viewDashboard() {
    const orders = await getOrders();
    const active = orders.filter((o) => o.status !== 'picked');
    const count = (s) => orders.filter((o) => o.status === s).length;
    const soon = active
      .filter((o) => o.dueDate && fmt.daysUntil(o.dueDate) <= 3)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const recent = [...orders].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
    const unpaid = active.filter((o) => payInfo(o).rest > 0).reduce((a, o) => a + payInfo(o).rest, 0);
    const daysSinceBackup = SETTINGS.lastBackup ? Math.floor((Date.now() - SETTINGS.lastBackup) / 86400000) : null;
    const needBackup = !Sync.signedIn() && orders.length > 0 && (daysSinceBackup === null || daysSinceBackup >= 7);
    const hour = new Date().getHours();
    const greet = hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam';

    view.innerHTML = `
      <section class="hero">
        <div>
          <p class="muted">${greet} 👋</p>
          <h1>${esc(SETTINGS.bizName)}</h1>
          <p class="muted">${esc(fmt.date(fmt.today()))}</p>
        </div>
        <a href="#/new" class="btn primary lg">＋ Terima Seserahan</a>
      </section>

      ${installPrompt ? `<div class="banner info"><span>📲 Pasang aplikasi ini di HP agar bisa dibuka seperti aplikasi biasa, tanpa internet.</span><button class="btn sm primary" data-act="install">Pasang</button></div>` : ''}
      ${needBackup ? `<div class="banner warn"><span>💾 ${daysSinceBackup === null ? 'Data belum pernah di-backup.' : `Backup terakhir ${daysSinceBackup} hari lalu.`} Data hanya tersimpan di perangkat ini — rutin backup agar aman.</span><a class="btn sm" href="#/settings">Backup</a></div>` : ''}

      <section class="stats">
        <a class="stat" href="#/orders?status=draft"><b>${count('draft')}</b><span>Menunggu Serah Terima</span></a>
        <a class="stat" href="#/orders?status=received"><b>${count('received')}</b><span>Barang Diterima</span></a>
        <a class="stat" href="#/orders?status=process"><b>${count('process')}</b><span>Proses Hias</span></a>
        <a class="stat accent" href="#/orders?status=done"><b>${count('done')}</b><span>Siap Diambil</span></a>
      </section>

      <section class="mini-stats">
        <div><span>Pesanan aktif</span><b>${active.length}</b></div>
        <div><span>Barang di gudang</span><b>${active.filter((o) => o.status !== 'draft').reduce((a, o) => a + itemCount(o), 0)}</b></div>
        <div><span>Sisa tagihan</span><b>${fmt.money(unpaid)}</b></div>
      </section>

      <section class="card">
        <div class="card-head"><h2>⏰ Jatuh Tempo (≤ 3 hari)</h2><a href="#/schedule" class="link">Lihat jadwal</a></div>
        ${soon.length ? `<div class="list">${soon.map(orderRow).join('')}</div>` : '<p class="muted pad">Tidak ada pesanan yang jatuh tempo dalam 3 hari. 🎉</p>'}
      </section>

      <section class="card">
        <div class="card-head"><h2>🕘 Terakhir Diperbarui</h2><a href="#/orders" class="link">Semua pesanan</a></div>
        ${recent.length ? `<div class="list">${recent.map(orderRow).join('')}</div>` : emptyState('Belum ada data seserahan.', 'Mulai dengan menekan tombol "Terima Seserahan".')}
      </section>`;

    view.querySelector('[data-act="install"]')?.addEventListener('click', doInstall);
  }

  function orderRow(o) {
    const pi = payInfo(o);
    return `
      <a class="order-row ${dueClass(o)}" href="#/order/${esc(o.id)}">
        <div class="avatar">${o.coverThumb ? `<img src="${esc(o.coverThumb)}" alt="">` : esc((o.client?.name || '?').slice(0, 1).toUpperCase())}</div>
        <div class="order-main">
          <div class="order-top"><strong>${esc(coupleName(o))}</strong>${statusBadge(o.status)}</div>
          <div class="order-sub">
            <span>${esc(o.code)}</span>
            <span>👤 ${esc(o.client?.name || '-')}</span>
            <span>🎁 ${itemCount(o)} barang</span>
          </div>
          <div class="order-sub">
            <span class="due">📅 Ambil: ${esc(fmt.dateShort(o.dueDate))}${o.status !== 'picked' && o.dueDate ? ` · <em>${esc(fmt.relDays(o.dueDate))}</em>` : ''}</span>
            ${pi.total ? `<span class="${pi.lunas ? 'ok' : 'warn'}">${pi.lunas ? '✔ Lunas' : 'Sisa ' + fmt.money(pi.rest)}</span>` : ''}
          </div>
        </div>
      </a>`;
  }

  function emptyState(title, sub = '', action = '') {
    return `<div class="empty"><div class="empty-ico">🎁</div><p><strong>${esc(title)}</strong></p>${sub ? `<p class="muted">${esc(sub)}</p>` : ''}${action}</div>`;
  }

  /* =========================================================
   * Daftar pesanan
   * ======================================================= */
  async function viewOrders(query) {
    const orders = await getOrders();
    let status = query.get('status') || 'active';
    let q = query.get('q') || '';
    let sort = 'due';

    view.innerHTML = `
      <div class="page-head">
        <h1>Daftar Seserahan</h1>
        <a href="#/new" class="btn primary">＋ Baru</a>
      </div>
      <div class="search">
        <input type="search" id="q" placeholder="Cari nama, kode, no HP, pengantin…" value="${esc(q)}" autocomplete="off">
        <select id="sort" aria-label="Urutkan">
          <option value="due">Urut: Tgl ambil</option>
          <option value="event">Urut: Tgl acara</option>
          <option value="new">Urut: Terbaru</option>
          <option value="name">Urut: Nama</option>
        </select>
      </div>
      <div class="chips" id="filters">
        ${[['active', 'Aktif'], ['all', 'Semua'], ...STATUS_ORDER.map((s) => [s, STATUS[s].short]), ['unpaid', 'Belum Lunas']]
    .map(([k, l]) => `<button class="chip" data-status="${k}">${esc(l)} <small data-count="${k}"></small></button>`).join('')}
      </div>
      <div id="order-list" class="list"></div>`;

    const matchStatus = (o, s) => (
      s === 'all' ? true
        : s === 'active' ? o.status !== 'picked'
          : s === 'unpaid' ? payInfo(o).rest > 0
            : o.status === s
    );

    function draw() {
      const term = q.trim().toLowerCase();
      const searched = orders.filter((o) => !term || [
        o.code, o.client?.name, o.client?.phone, o.groom, o.bride, o.theme, o.eventType,
        ...(o.items || []).map((i) => i.name),
      ].join(' ').toLowerCase().includes(term));

      $$('[data-count]', view).forEach((el) => { el.textContent = searched.filter((o) => matchStatus(o, el.dataset.count)).length; });
      $$('.chip', view).forEach((c) => c.classList.toggle('active', c.dataset.status === status));

      const list = searched.filter((o) => matchStatus(o, status));
      const cmp = {
        due: (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'),
        event: (a, b) => (a.eventDate || '9999').localeCompare(b.eventDate || '9999'),
        new: (a, b) => b.createdAt - a.createdAt,
        name: (a, b) => coupleName(a).localeCompare(coupleName(b)),
      }[sort];
      list.sort(cmp);
      $('#order-list').innerHTML = list.length
        ? list.map(orderRow).join('')
        : emptyState(orders.length ? 'Tidak ada yang cocok.' : 'Belum ada data seserahan.', orders.length ? 'Coba ubah kata kunci atau filter.' : '', orders.length ? '' : '<a class="btn primary" href="#/new">＋ Terima Seserahan</a>');
    }

    $('#q').addEventListener('input', (e) => { q = e.target.value; draw(); });
    $('#sort').addEventListener('change', (e) => { sort = e.target.value; draw(); });
    $('#filters').addEventListener('click', (e) => {
      const c = e.target.closest('.chip');
      if (!c) return;
      status = c.dataset.status;
      history.replaceState(null, '', `#/orders?status=${status}`);
      draw();
    });
    draw();
  }

  /* =========================================================
   * Form pesanan (baru / ubah)
   * ======================================================= */
  async function viewOrderForm(id) {
    const o = id ? await getOrder(id) : null;
    if (id && !o) { view.innerHTML = emptyState('Pesanan tidak ditemukan.'); return; }
    const v = (path, def = '') => {
      if (!o) return def;
      return path.split('.').reduce((a, k) => (a ? a[k] : undefined), o) ?? def;
    };

    view.innerHTML = `
      <div class="page-head">
        <a href="${o ? `#/order/${esc(o.id)}` : '#/'}" class="back">‹ Kembali</a>
        <h1>${o ? 'Ubah Data Pesanan' : 'Terima Seserahan Baru'}</h1>
      </div>
      ${o ? '' : `<ol class="steps-hint">
        <li class="on">Isi data client & acara</li><li>Catat & foto barang</li><li>Foto client + tanda tangan</li>
      </ol>`}
      <form id="order-form" class="form" autocomplete="off" novalidate>
        <fieldset class="card">
          <legend>👤 Data Client (Penyerah Barang)</legend>
          <div class="grid2">
            <label>Nama client <b class="req">*</b><input name="clientName" required value="${esc(v('client.name'))}" placeholder="Nama lengkap"></label>
            <label>No. HP / WhatsApp <b class="req">*</b><input name="clientPhone" type="tel" inputmode="tel" required value="${esc(v('client.phone'))}" placeholder="08xxxxxxxxxx"></label>
          </div>
          <label>Alamat<textarea name="clientAddress" rows="2" placeholder="Alamat client">${esc(v('client.address'))}</textarea></label>
          <label>Hubungan dengan pengantin<input name="clientRelation" value="${esc(v('client.relation'))}" placeholder="mis. Ibu mempelai pria, Pengantin sendiri" list="relations"></label>
          <datalist id="relations">
            <option value="Pengantin pria"><option value="Pengantin wanita"><option value="Orang tua mempelai pria">
            <option value="Orang tua mempelai wanita"><option value="Keluarga"><option value="Kerabat / Utusan">
          </datalist>
        </fieldset>

        <fieldset class="card">
          <legend>💍 Data Acara</legend>
          <div class="grid2">
            <label>Nama pengantin pria<input name="groom" value="${esc(v('groom'))}"></label>
            <label>Nama pengantin wanita<input name="bride" value="${esc(v('bride'))}"></label>
          </div>
          <div class="grid2">
            <label>Jenis acara<select name="eventType">${EVENT_TYPES.map((t) => `<option ${v('eventType', 'Akad Nikah') === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
            <label>Tanggal acara<input type="date" name="eventDate" value="${esc(v('eventDate'))}"></label>
          </div>
          <div class="grid2">
            <label>Tanggal selesai / diambil <b class="req">*</b><input type="date" name="dueDate" required value="${esc(v('dueDate'))}"></label>
            <label>Lokasi acara<input name="venue" value="${esc(v('venue'))}" placeholder="opsional"></label>
          </div>
        </fieldset>

        <fieldset class="card">
          <legend>🎀 Paket Hias & Biaya</legend>
          <div class="grid2">
            <label>Nama paket<input name="packageName" value="${esc(v('packageName'))}" placeholder="mis. Paket Gold 9 Box" list="packages"></label>
            <label>Jumlah tray / box<input type="number" min="0" inputmode="numeric" name="trayCount" value="${esc(v('trayCount'))}"></label>
          </div>
          <datalist id="packages"><option value="Paket Silver"><option value="Paket Gold"><option value="Paket Platinum"><option value="Custom"></datalist>
          <label>Tema / warna dekorasi<input name="theme" value="${esc(v('theme'))}" placeholder="mis. Sage green & gold, rustic"></label>
          <div class="grid2">
            <label>Harga jasa (Rp)<input type="number" min="0" step="1000" inputmode="numeric" name="price" value="${esc(v('price'))}" placeholder="0"></label>
            ${o ? '' : '<label>DP / uang muka (Rp)<input type="number" min="0" step="1000" inputmode="numeric" name="dp" placeholder="0"></label>'}
          </div>
          <label>Catatan / permintaan khusus<textarea name="notes" rows="3" placeholder="Permintaan client, detail hiasan, dll.">${esc(v('notes'))}</textarea></label>
        </fieldset>

        <div class="form-actions sticky">
          <a href="${o ? `#/order/${esc(o.id)}` : '#/'}" class="btn ghost">Batal</a>
          <button class="btn primary lg" type="submit">${o ? 'Simpan Perubahan' : 'Simpan & Lanjut Catat Barang ›'}</button>
        </div>
      </form>`;

    $('#order-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const get = (k) => String(f.get(k) || '').trim();
      const missing = [['clientName', 'Nama client'], ['clientPhone', 'No. HP'], ['dueDate', 'Tanggal diambil']].filter(([k]) => !get(k));
      $$('.invalid', e.target).forEach((el) => el.classList.remove('invalid'));
      if (missing.length) {
        missing.forEach(([k]) => e.target.elements[k].classList.add('invalid'));
        e.target.elements[missing[0][0]].focus();
        toast(`Lengkapi: ${missing.map((m) => m[1]).join(', ')}`, 'error');
        return;
      }
      const data = o || {
        id: uid(), code: await genCode(), createdAt: Date.now(), status: 'draft',
        items: [], payments: [], history: [], resultPhotoIds: [],
      };
      data.client = {
        name: get('clientName'), phone: get('clientPhone'), address: get('clientAddress'), relation: get('clientRelation'),
      };
      Object.assign(data, {
        groom: get('groom'), bride: get('bride'), eventType: get('eventType'), eventDate: get('eventDate'),
        dueDate: get('dueDate'), venue: get('venue'), packageName: get('packageName'),
        trayCount: get('trayCount'), theme: get('theme'), price: Number(get('price')) || 0, notes: get('notes'),
      });
      if (!o) {
        const dp = Number(get('dp')) || 0;
        if (dp > 0) data.payments.push({ id: uid(), date: fmt.today(), amount: dp, method: 'Tunai', note: 'DP', at: Date.now() });
        await saveOrder(data, `Pesanan dibuat (${data.code})${dp ? ` · DP ${fmt.money(dp)}` : ''}`);
        toast('Pesanan tersimpan. Sekarang catat barang seserahan.', 'success');
        go(`#/order/${data.id}?tab=items&add=1`);
      } else {
        await saveOrder(data, 'Data pesanan diperbarui');
        toast('Perubahan tersimpan', 'success');
        go(`#/order/${data.id}`);
      }
    });
  }

  /* =========================================================
   * Detail pesanan
   * ======================================================= */
  async function viewOrder(id, query) {
    const o = await getOrder(id);
    if (!o) { view.innerHTML = emptyState('Pesanan tidak ditemukan.', '', '<a class="btn primary" href="#/orders">Ke daftar pesanan</a>'); return; }
    const photos = await getPhotoMap(id);
    const tab = query?.get('tab') || (o.status === 'draft' ? 'items' : 'items');
    const pi = payInfo(o);
    const stepIdx = STATUS_ORDER.indexOf(o.status);

    const nextAction = {
      draft: ['handover-in', '🤝 Serah Terima dari Client', 'Foto client & tanda tangan sebagai bukti barang diterima'],
      received: ['to-process', '🎀 Mulai Proses Hias', 'Barang sedang dihias / dikemas'],
      process: ['to-done', '✅ Tandai Selesai & Siap Diambil', 'Kirim kabar ke client bahwa seserahan siap'],
      done: ['handover-out', '📦 Serah Terima ke Client (Pengambilan)', 'Foto pengambil & tanda tangan sebagai bukti'],
      picked: null,
    }[o.status];

    view.innerHTML = `
      <div class="page-head">
        <a href="#/orders" class="back">‹ Daftar</a>
        <div class="head-actions">
          <button class="btn sm ghost" data-act="wa" ${o.client?.phone ? '' : 'disabled'}>💬 WhatsApp</button>
          <button class="btn sm ghost" data-act="print">🖨️ Cetak</button>
        </div>
      </div>

      <section class="card order-head ${dueClass(o)}">
        <div class="oh-top">
          <div class="avatar xl" ${o.coverThumb ? 'data-act="cover"' : ''}>${o.coverThumb ? `<img src="${esc(o.coverThumb)}" alt="Foto client">` : esc((o.client?.name || '?').slice(0, 1).toUpperCase())}</div>
          <div class="oh-info">
            <div class="code">${esc(o.code)}</div>
            <h1>${esc(coupleName(o))}</h1>
            <div>${statusBadge(o.status)} ${pi.total ? `<span class="badge ${pi.lunas ? 'st-done' : 'st-draft'}">${pi.lunas ? 'Lunas' : 'Belum lunas'}</span>` : ''}</div>
          </div>
        </div>
        <div class="oh-grid">
          <div><span>Client</span><b>${esc(o.client?.name)}</b>${o.client?.phone ? `<a href="tel:${esc(o.client.phone)}" class="link">${esc(o.client.phone)}</a>` : ''}</div>
          <div><span>${esc(o.eventType || 'Acara')}</span><b>${esc(fmt.dateShort(o.eventDate))}</b></div>
          <div><span>Tanggal diambil</span><b>${esc(fmt.dateShort(o.dueDate))}</b>${o.status !== 'picked' && o.dueDate ? `<em class="due">${esc(fmt.relDays(o.dueDate))}</em>` : ''}</div>
          <div><span>Barang</span><b>${itemCount(o)} pcs · ${(o.items || []).length} jenis</b></div>
        </div>

        <ol class="stepper">
          ${['Serah Terima', 'Diterima', 'Proses Hias', 'Siap Diambil', 'Diambil'].map((l, i) => `<li class="${i < stepIdx ? 'done' : i === stepIdx ? 'now' : ''}"><i></i><span>${l}</span></li>`).join('')}
        </ol>

        ${nextAction ? `
          <button class="btn primary lg block" data-act="${nextAction[0]}">${nextAction[1]}</button>
          <p class="muted center small">${esc(nextAction[2])}</p>` : `
          <div class="banner ok"><span>✔ Seserahan telah diambil pada ${esc(fmt.datetime(o.handoverOut?.at))}.</span></div>`}
        ${o.status !== 'draft' && o.status !== 'picked' ? '<button class="btn sm ghost block" data-act="status-back">↩ Kembalikan ke status sebelumnya</button>' : ''}
      </section>

      <div class="tabs" role="tablist">
        ${[['items', `Barang (${(o.items || []).length})`], ['proof', 'Bukti & Foto'], ['pay', 'Pembayaran'], ['info', 'Info'], ['log', 'Riwayat']]
    .map(([k, l]) => `<button role="tab" class="tab ${tab === k ? 'active' : ''}" data-tab="${k}">${esc(l)}</button>`).join('')}
      </div>
      <section id="tab-body"></section>`;

    const tabs = { items: tabItems, proof: tabProof, pay: tabPay, info: tabInfo, log: tabLog };
    function showTab(t) {
      $$('.tab', view).forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
      $('#tab-body').innerHTML = tabs[t](o, photos);
      history.replaceState(null, '', `#/order/${o.id}?tab=${t}`);
    }
    showTab(tabs[tab] ? tab : 'items');

    const reload = (t) => go(`#/order/${o.id}?tab=${t || $('.tab.active', view)?.dataset.tab || 'items'}`);

    view.onclick = async (e) => {
      const tabBtn = e.target.closest('[data-tab]');
      if (tabBtn) { showTab(tabBtn.dataset.tab); return; }
      const photoEl = e.target.closest('[data-photo]');
      if (photoEl) {
        const p = photos[photoEl.dataset.photo];
        if (p) UI.lightbox(p.data, photoEl.dataset.caption || '');
        return;
      }
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.dataset.act;
      const itemId = el.closest('[data-item]')?.dataset.item;

      switch (act) {
        case 'cover': {
          const p = photos[o.handoverIn?.clientPhotoId];
          if (p) UI.lightbox(p.data, 'Foto client saat serah terima');
          break;
        }
        case 'add-item': openItemModal(o, photos, null, () => reload('items')); break;
        case 'edit-item': openItemModal(o, photos, o.items.find((i) => i.id === itemId), () => reload('items')); break;
        case 'dup-item': {
          const src = o.items.find((i) => i.id === itemId);
          o.items.push({ ...src, id: uid(), photoIds: [] });
          await saveOrder(o, `Barang diduplikat: ${src.name}`);
          toast('Barang diduplikat (tanpa foto)');
          reload('items');
          break;
        }
        case 'del-item': {
          const it = o.items.find((i) => i.id === itemId);
          if (!await confirmDialog(`Hapus barang "${it.name}" beserta fotonya?`, { danger: true, ok: 'Hapus' })) return;
          for (const pid of it.photoIds || []) await removePhoto(pid);
          o.items = o.items.filter((i) => i.id !== itemId);
          await saveOrder(o, `Barang dihapus: ${it.name}`);
          toast('Barang dihapus');
          reload('items');
          break;
        }
        case 'handover-in': openHandover(o, photos, 'in', () => reload('proof')); break;
        case 'handover-out': openHandover(o, photos, 'out', () => reload('proof')); break;
        case 'to-process':
          o.status = 'process';
          await saveOrder(o, 'Status: Proses Hias dimulai');
          toast('Status diperbarui: Proses Hias', 'success');
          reload();
          break;
        case 'to-done': {
          o.status = 'done';
          await saveOrder(o, 'Status: Selesai, siap diambil');
          toast('Seserahan siap diambil', 'success');
          if (o.client?.phone && await confirmDialog('Kirim kabar ke client lewat WhatsApp bahwa seserahan sudah siap diambil?', { ok: 'Kirim WhatsApp', cancel: 'Nanti' })) {
            sendWA(o, 'ready');
          }
          reload();
          break;
        }
        case 'status-back': {
          const prev = { received: 'draft', process: 'received', done: 'process' }[o.status];
          const msg = o.status === 'received'
            ? 'Kembalikan ke "Menunggu Serah Terima"? Bukti serah terima masuk (foto & tanda tangan) akan dihapus.'
            : `Kembalikan status ke "${STATUS[prev].label}"?`;
          if (!await confirmDialog(msg)) return;
          if (o.status === 'received' && o.handoverIn) {
            for (const pid of [o.handoverIn.clientPhotoId, o.handoverIn.signatureId]) if (pid) await removePhoto(pid);
            o.handoverIn = null;
            o.coverThumb = null;
          }
          o.status = prev;
          await saveOrder(o, `Status dikembalikan ke: ${STATUS[prev].label}`);
          reload();
          break;
        }
        case 'add-result': {
          const choice = await chooseSource();
          if (!choice) return;
          const srcs = choice === 'camera'
            ? [await UI.capturePhoto({ title: 'Foto Hasil Hias', facing: 'environment' })].filter(Boolean)
            : await UI.pickFiles({ multiple: true });
          if (!srcs.length) return;
          toast('Menyimpan foto…');
          o.resultPhotoIds = o.resultPhotoIds || [];
          for (const s of srcs) o.resultPhotoIds.push((await addPhoto(o.id, 'result', s)).id);
          await saveOrder(o, `${srcs.length} foto hasil hias ditambahkan`);
          toast('Foto hasil hias tersimpan', 'success');
          reload('proof');
          break;
        }
        case 'del-result': {
          const pid = el.dataset.pid;
          if (!await confirmDialog('Hapus foto hasil hias ini?', { danger: true, ok: 'Hapus' })) return;
          await removePhoto(pid);
          o.resultPhotoIds = (o.resultPhotoIds || []).filter((x) => x !== pid);
          await saveOrder(o, 'Foto hasil hias dihapus');
          reload('proof');
          break;
        }
        case 'add-pay': openPaymentModal(o, () => reload('pay')); break;
        case 'del-pay': {
          const pay = o.payments.find((p) => p.id === el.dataset.pid);
          if (!await confirmDialog(`Hapus pembayaran ${fmt.money(pay.amount)}?`, { danger: true, ok: 'Hapus' })) return;
          o.payments = o.payments.filter((p) => p.id !== pay.id);
          await saveOrder(o, `Pembayaran dihapus: ${fmt.money(pay.amount)}`);
          reload('pay');
          break;
        }
        case 'print': choosePrint(o, photos); break;
        case 'print-in': printReceipt(o, photos, 'in'); break;
        case 'print-out': printReceipt(o, photos, 'out'); break;
        case 'print-label': printLabels(o); break;
        case 'wa': chooseWA(o); break;
        case 'edit': go(`#/order/${o.id}/edit`); break;
        case 'delete': {
          if (!await confirmDialog(`Hapus permanen pesanan ${o.code} (${coupleName(o)}) beserta semua foto & buktinya?\nTindakan ini tidak bisa dibatalkan.`, { danger: true, ok: 'Hapus Permanen' })) return;
          await removeOrder(o);
          toast('Pesanan dihapus');
          go('#/orders');
          break;
        }
        default: break;
      }
    };

    if (query?.get('add') === '1') {
      history.replaceState(null, '', `#/order/${o.id}?tab=items`);
      openItemModal(o, photos, null, () => reload('items'));
    }
  }

  function thumbs(ids, photos, caption) {
    return (ids || []).filter((pid) => photos[pid]).map((pid) => `<button type="button" class="thumb" data-photo="${esc(pid)}" data-caption="${esc(caption)}"><img src="${esc(photos[pid].thumb)}" alt="${esc(caption)}" loading="lazy"></button>`).join('');
  }

  /* ---------- Tab: Barang ---------- */
  function tabItems(o, photos) {
    const items = o.items || [];
    const byCat = {};
    items.forEach((i) => { (byCat[i.category || 'Lainnya'] = byCat[i.category || 'Lainnya'] || []).push(i); });
    const noPhoto = items.filter((i) => !(i.photoIds || []).length).length;
    return `
      <div class="tab-actions">
        <button class="btn primary" data-act="add-item">＋ Tambah Barang</button>
        <span class="muted small">${itemCount(o)} pcs · ${items.length} jenis${noPhoto ? ` · <span class="warn">${noPhoto} belum difoto</span>` : ''}</span>
      </div>
      ${items.length ? Object.entries(byCat).map(([cat, list]) => `
        <h3 class="group-title">${esc(cat)} <small>${list.reduce((a, i) => a + (Number(i.qty) || 0), 0)}</small></h3>
        <div class="items">
          ${list.map((i) => `
            <article class="item ${i.condition && i.condition !== 'Baik' ? 'item-warn' : ''}" data-item="${esc(i.id)}">
              <div class="item-photos">
                ${thumbs(i.photoIds, photos, i.name) || '<div class="thumb empty">📷<small>Belum ada foto</small></div>'}
              </div>
              <div class="item-body">
                <div class="item-title"><strong>${esc(i.name)}</strong><span class="qty">× ${esc(i.qty)}</span></div>
                <div class="item-meta">
                  ${i.brand ? `<span>${esc(i.brand)}</span>` : ''}
                  ${i.color ? `<span>${esc(i.color)}</span>` : ''}
                  <span class="cond ${i.condition === 'Baik' ? 'ok' : 'warn'}">${esc(i.condition || 'Baik')}</span>
                  ${i.valuable ? '<span class="valuable">💎 Berharga</span>' : ''}
                  ${i.tray ? `<span>📦 ${esc(i.tray)}</span>` : ''}
                </div>
                ${i.notes ? `<p class="item-notes">${nl2br(i.notes)}</p>` : ''}
                ${o.status === 'picked' ? `<div class="item-meta"><span class="${i.returned === false ? 'warn' : 'ok'}">${i.returned === false ? '⚠ Tidak dikembalikan' : '✔ Sudah dikembalikan'}</span></div>` : ''}
              </div>
              <div class="item-actions">
                <button class="icon-btn" data-act="edit-item" title="Ubah" aria-label="Ubah">✎</button>
                <button class="icon-btn" data-act="dup-item" title="Duplikat" aria-label="Duplikat">⧉</button>
                <button class="icon-btn danger" data-act="del-item" title="Hapus" aria-label="Hapus">🗑</button>
              </div>
            </article>`).join('')}
        </div>`).join('') : emptyState('Belum ada barang dicatat.', 'Catat setiap barang seserahan dan fotonya sebelum serah terima.', '<button class="btn primary" data-act="add-item">＋ Tambah Barang Pertama</button>')}`;
  }

  /* ---------- Tab: Bukti ---------- */
  function handoverBlock(hv, photos, kind) {
    if (!hv) return '';
    const who = kind === 'in' ? 'Diserahkan oleh' : 'Diambil oleh';
    return `
      <div class="proof">
        <div class="proof-photo">
          ${hv.clientPhotoId && photos[hv.clientPhotoId] ? `<button class="thumb big" data-photo="${esc(hv.clientPhotoId)}" data-caption="${esc(who)} ${esc(hv.personName)}"><img src="${esc(photos[hv.clientPhotoId].thumb)}" alt="Foto client"></button>` : '<div class="thumb big empty">Tanpa foto</div>'}
        </div>
        <div class="proof-info">
          <div><span>${who}</span><b>${esc(hv.personName)}</b></div>
          <div><span>Petugas</span><b>${esc(hv.staff || '-')}</b></div>
          <div><span>Waktu</span><b>${esc(fmt.datetime(hv.at))}</b></div>
          ${hv.notes ? `<div><span>Catatan</span><b>${nl2br(hv.notes)}</b></div>` : ''}
          ${hv.signatureId && photos[hv.signatureId] ? `<div class="sig"><span>Tanda tangan</span><img src="${esc(photos[hv.signatureId].data)}" alt="Tanda tangan"></div>` : ''}
        </div>
      </div>`;
  }

  function tabProof(o, photos) {
    return `
      <section class="card">
        <div class="card-head"><h2>🤝 Serah Terima Masuk</h2>${o.handoverIn ? '<button class="btn sm ghost" data-act="print-in">🖨️ Tanda Terima</button>' : ''}</div>
        ${o.handoverIn ? handoverBlock(o.handoverIn, photos, 'in') : `<p class="muted pad">Belum ada bukti. Setelah semua barang dicatat, lakukan serah terima: foto client bersama barang + tanda tangan.</p>
          ${o.status === 'draft' ? '<button class="btn primary block" data-act="handover-in">🤝 Serah Terima dari Client</button>' : ''}`}
      </section>

      <section class="card">
        <div class="card-head"><h2>🎀 Foto Hasil Hias</h2><button class="btn sm primary" data-act="add-result">＋ Foto</button></div>
        ${(o.resultPhotoIds || []).length ? `<div class="gallery">${o.resultPhotoIds.filter((p) => photos[p]).map((pid) => `
          <div class="gal-item"><button class="thumb" data-photo="${esc(pid)}" data-caption="Hasil hias"><img src="${esc(photos[pid].thumb)}" alt="Hasil hias" loading="lazy"></button>
          <button class="icon-btn danger tiny" data-act="del-result" data-pid="${esc(pid)}" aria-label="Hapus foto">✕</button></div>`).join('')}</div>`
    : '<p class="muted pad">Dokumentasikan hasil hias sebagai bukti kondisi akhir & portofolio.</p>'}
      </section>

      <section class="card">
        <div class="card-head"><h2>📦 Serah Terima Keluar (Pengambilan)</h2>${o.handoverOut ? '<button class="btn sm ghost" data-act="print-out">🖨️ Bukti Ambil</button>' : ''}</div>
        ${o.handoverOut ? handoverBlock(o.handoverOut, photos, 'out') : `<p class="muted pad">${o.status === 'done' ? 'Seserahan siap diambil.' : 'Tersedia setelah status "Siap Diambil".'}</p>
          ${o.status === 'done' ? '<button class="btn primary block" data-act="handover-out">📦 Serah Terima ke Client</button>' : ''}`}
      </section>`;
  }

  /* ---------- Tab: Pembayaran ---------- */
  function tabPay(o) {
    const pi = payInfo(o);
    const pct = pi.total ? Math.min(100, Math.round((pi.paid / pi.total) * 100)) : 0;
    return `
      <section class="card">
        <div class="pay-summary">
          <div><span>Harga jasa</span><b>${fmt.money(pi.total)}</b></div>
          <div><span>Sudah dibayar</span><b class="ok">${fmt.money(pi.paid)}</b></div>
          <div><span>Sisa</span><b class="${pi.rest ? 'warn' : 'ok'}">${fmt.money(pi.rest)}</b></div>
        </div>
        ${pi.total ? `<div class="progress"><i style="width:${pct}%"></i></div><p class="muted small center">${pct}% terbayar</p>` : '<p class="muted small center">Harga jasa belum diisi — ubah di tab Info.</p>'}
        <button class="btn primary block" data-act="add-pay">＋ Catat Pembayaran</button>
      </section>
      <section class="card">
        <div class="card-head"><h2>Riwayat Pembayaran</h2></div>
        ${(o.payments || []).length ? `<div class="list">${[...o.payments].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((p) => `
          <div class="pay-row"><div><b>${fmt.money(p.amount)}</b><small>${esc(fmt.dateShort(p.date))} · ${esc(p.method)}${p.note ? ' · ' + esc(p.note) : ''}</small></div>
          <button class="icon-btn danger" data-act="del-pay" data-pid="${esc(p.id)}" aria-label="Hapus">🗑</button></div>`).join('')}</div>`
    : '<p class="muted pad">Belum ada pembayaran.</p>'}
      </section>`;
  }

  /* ---------- Tab: Info ---------- */
  function tabInfo(o) {
    const row = (l, v) => `<div><span>${esc(l)}</span><b>${v ? nl2br(v) : '-'}</b></div>`;
    return `
      <section class="card">
        <div class="card-head"><h2>Detail Pesanan</h2><button class="btn sm ghost" data-act="edit">✎ Ubah</button></div>
        <div class="info-grid">
          ${row('Kode', o.code)}${row('Dibuat', fmt.datetime(o.createdAt))}
          ${row('Nama client', o.client?.name)}${row('No. HP', o.client?.phone)}
          ${row('Hubungan', o.client?.relation)}${row('Alamat', o.client?.address)}
          ${row('Pengantin pria', o.groom)}${row('Pengantin wanita', o.bride)}
          ${row('Jenis acara', o.eventType)}${row('Tanggal acara', o.eventDate ? fmt.date(o.eventDate) : '')}
          ${row('Lokasi acara', o.venue)}${row('Tanggal diambil', o.dueDate ? fmt.date(o.dueDate) : '')}
          ${row('Paket', o.packageName)}${row('Jumlah tray/box', o.trayCount)}
          ${row('Tema / warna', o.theme)}${row('Harga jasa', fmt.money(o.price))}
        </div>
        ${o.notes ? `<div class="notes"><span>Catatan</span><p>${nl2br(o.notes)}</p></div>` : ''}
      </section>
      <section class="card">
        <div class="card-head"><h2>Cetak & Bagikan</h2></div>
        <div class="btn-row">
          <button class="btn ghost" data-act="print-in" ${o.handoverIn ? '' : 'disabled'}>🖨️ Tanda Terima</button>
          <button class="btn ghost" data-act="print-out" ${o.handoverOut ? '' : 'disabled'}>🖨️ Bukti Pengambilan</button>
          <button class="btn ghost" data-act="print-label" ${(o.items || []).length ? '' : 'disabled'}>🏷️ Label Barang</button>
          <button class="btn ghost" data-act="wa" ${o.client?.phone ? '' : 'disabled'}>💬 WhatsApp</button>
        </div>
      </section>
      <section class="card danger-zone">
        <div class="card-head"><h2>Zona Bahaya</h2></div>
        <button class="btn danger" data-act="delete">🗑 Hapus Pesanan Ini</button>
      </section>`;
  }

  /* ---------- Tab: Riwayat ---------- */
  function tabLog(o) {
    return `<section class="card"><ul class="timeline">${(o.history || []).map((hst) => `
      <li><time>${esc(fmt.datetime(hst.at))}</time><p>${esc(hst.text)}</p></li>`).join('') || '<li><p class="muted">Belum ada riwayat.</p></li>'}</ul></section>`;
  }

  /* =========================================================
   * Modal: barang
   * ======================================================= */
  function chooseSource() {
    return new Promise((resolve) => {
      let picked = null;
      const m = modal({
        title: 'Tambah Foto',
        size: 'sm',
        content: `<div class="choice">
          <button class="btn primary lg block" data-src="camera">📷 Ambil dengan Kamera</button>
          <button class="btn ghost lg block" data-src="gallery">🖼️ Pilih dari Galeri</button></div>`,
        onClose: () => resolve(picked),
      });
      m.body.addEventListener('click', (e) => {
        const b = e.target.closest('[data-src]');
        if (!b) return;
        picked = b.dataset.src;
        m.close();
      });
    });
  }

  function openItemModal(o, photos, item, onSaved) {
    const isNew = !item;
    const it = item ? JSON.parse(JSON.stringify(item)) : {
      id: uid(), name: '', category: '', qty: 1, condition: 'Baik', brand: '', color: '', tray: '', notes: '', valuable: false, photoIds: [],
    };
    const added = [];
    const removed = [];
    let saved = false;

    const content = h(`
      <form class="form" novalidate>
        ${isNew ? `<div class="presets"><span class="muted small">Pilih cepat:</span>${PRESETS.map(([n, c]) => `<button type="button" class="chip sm" data-preset="${esc(n)}" data-cat="${esc(c)}">${esc(n)}</button>`).join('')}</div>` : ''}
        <div class="photo-picker">
          <div class="pp-list"></div>
          <div class="pp-btns">
            <button type="button" class="btn primary" data-act="cam">📷 Kamera</button>
            <button type="button" class="btn ghost" data-act="gal">🖼️ Galeri</button>
          </div>
        </div>
        <label>Nama barang <b class="req">*</b><input name="name" required value="${esc(it.name)}" placeholder="mis. Mukena Bordir Putih"></label>
        <div class="grid2">
          <label>Kategori<select name="category"><option value="">— pilih —</option>${CATEGORIES.map((c) => `<option ${it.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label>Jumlah<div class="stepper-input"><button type="button" data-act="minus">−</button><input name="qty" type="number" min="1" inputmode="numeric" value="${esc(it.qty)}"><button type="button" data-act="plus">＋</button></div></label>
        </div>
        <div class="grid2">
          <label>Merek<input name="brand" value="${esc(it.brand)}" placeholder="opsional"></label>
          <label>Warna / ukuran<input name="color" value="${esc(it.color)}" placeholder="opsional"></label>
        </div>
        <label>Kondisi saat diterima</label>
        <div class="seg" role="radiogroup">${CONDITIONS.map((c) => `<label class="seg-opt"><input type="radio" name="condition" value="${esc(c)}" ${it.condition === c ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('')}</div>
        <div class="grid2">
          <label>Ditempatkan di tray/box<input name="tray" value="${esc(it.tray)}" placeholder="mis. Box 1"></label>
          <label class="check"><input type="checkbox" name="valuable" ${it.valuable ? 'checked' : ''}><span>💎 Barang berharga<br><small class="muted">(perhiasan, uang, jam, dll.)</small></span></label>
        </div>
        <label>Catatan<textarea name="notes" rows="2" placeholder="Detail kondisi, kelengkapan, permintaan susunan…">${esc(it.notes)}</textarea></label>
      </form>`);

    const footer = h(`<div class="foot-wrap">
      ${isNew ? '<button type="button" class="btn ghost" data-act="save-more">Simpan & Tambah Lagi</button>' : ''}
      <button type="button" class="btn primary" data-act="save">${isNew ? 'Simpan Barang' : 'Simpan Perubahan'}</button></div>`);

    const m = modal({
      title: isNew ? 'Tambah Barang Seserahan' : 'Ubah Barang',
      content, footer,
      onClose: async () => {
        if (!saved) for (const pid of added) await removePhoto(pid);
      },
    });
    const form = content;

    function drawPhotos() {
      const list = $('.pp-list', content);
      const ids = it.photoIds.filter((pid) => photos[pid]);
      list.innerHTML = ids.length ? ids.map((pid) => `
        <div class="pp-item"><img src="${esc(photos[pid].thumb)}" alt="">
          <button type="button" class="icon-btn danger tiny" data-rm="${esc(pid)}" aria-label="Hapus foto">✕</button></div>`).join('')
        : '<div class="pp-empty">📷 Foto barang (bisa lebih dari satu)</div>';
    }
    drawPhotos();

    async function addSrcs(srcs) {
      for (const s of srcs) {
        try {
          const p = await addPhoto(o.id, 'item', s);
          photos[p.id] = p;
          added.push(p.id);
          it.photoIds.push(p.id);
        } catch (err) { toast('Gagal memproses foto', 'error'); }
      }
      drawPhotos();
    }

    content.addEventListener('click', async (e) => {
      const preset = e.target.closest('[data-preset]');
      if (preset) {
        form.elements.name.value = preset.dataset.preset;
        form.elements.category.value = preset.dataset.cat;
        $$('[data-preset]', content).forEach((b) => b.classList.toggle('active', b === preset));
        return;
      }
      const rm = e.target.closest('[data-rm]');
      if (rm) {
        const pid = rm.dataset.rm;
        it.photoIds = it.photoIds.filter((x) => x !== pid);
        if (added.includes(pid)) { await removePhoto(pid); added.splice(added.indexOf(pid), 1); } else removed.push(pid);
        drawPhotos();
        return;
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cam') {
        const src = await UI.capturePhoto({ title: 'Foto Barang', facing: 'environment', hint: 'Foto barang dengan jelas, termasuk kondisi kemasan.' });
        if (src) addSrcs([src]);
      } else if (act === 'gal') {
        const files = await UI.pickFiles({ multiple: true });
        if (files.length) { toast('Memproses foto…'); addSrcs(files); }
      } else if (act === 'minus' || act === 'plus') {
        const q = form.elements.qty;
        q.value = Math.max(1, (Number(q.value) || 1) + (act === 'plus' ? 1 : -1));
      }
    });

    footer.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      const f = form.elements;
      const name = f.name.value.trim();
      if (!name) { f.name.classList.add('invalid'); f.name.focus(); toast('Nama barang wajib diisi', 'error'); return; }
      Object.assign(it, {
        name,
        category: f.category.value,
        qty: Math.max(1, Number(f.qty.value) || 1),
        brand: f.brand.value.trim(),
        color: f.color.value.trim(),
        condition: form.querySelector('[name="condition"]:checked')?.value || 'Baik',
        tray: f.tray.value.trim(),
        valuable: f.valuable.checked,
        notes: f.notes.value.trim(),
      });
      for (const pid of removed) await removePhoto(pid);
      o.items = o.items || [];
      if (isNew) o.items.push(it); else o.items[o.items.findIndex((x) => x.id === it.id)] = it;
      await saveOrder(o, `${isNew ? 'Barang ditambahkan' : 'Barang diubah'}: ${it.name} ×${it.qty}`);
      saved = true;
      toast(`${it.name} tersimpan`, 'success');
      m.close();
      if (act === 'save-more') {
        openItemModal(o, photos, null, onSaved);
      } else {
        onSaved();
      }
    });
    if (isNew) setTimeout(() => form.elements.name.focus({ preventScroll: true }), 250);
  }

  /* =========================================================
   * Modal: serah terima (masuk / keluar)
   * ======================================================= */
  function openHandover(o, photos, kind, onSaved) {
    const isIn = kind === 'in';
    const items = o.items || [];
    if (isIn && !items.length) {
      toast('Catat minimal satu barang terlebih dahulu', 'error');
      return;
    }
    const pi = payInfo(o);
    let clientPhoto = null;
    let saving = false;

    const content = h(`
      <form class="form" novalidate>
        ${!isIn && pi.rest > 0 ? `<div class="banner warn"><span>⚠ Masih ada sisa pembayaran <b>${fmt.money(pi.rest)}</b>. Pastikan sudah dilunasi atau catat pembayaran terlebih dahulu.</span></div>` : ''}
        <div class="handover-summary">
          <b>${esc(coupleName(o))}</b> · ${esc(o.code)}<br>
          <span class="muted">${itemCount(o)} barang (${items.length} jenis)</span>
        </div>

        <div class="check-list">
          <div class="cl-head"><b>${isIn ? 'Periksa barang bersama client' : 'Cek barang yang diserahkan kembali'}</b>
            <button type="button" class="btn sm ghost" data-act="check-all">Centang semua</button></div>
          ${items.map((i) => `<label class="check"><input type="checkbox" name="chk" value="${esc(i.id)}" ${isIn ? '' : 'checked'}>
            <span>${esc(i.name)} <b>×${esc(i.qty)}</b> ${i.condition && i.condition !== 'Baik' ? `<em class="warn">(${esc(i.condition)})</em>` : ''} ${i.valuable ? '💎' : ''}</span></label>`).join('')}
        </div>

        <label>${isIn ? 'Foto client saat menyerahkan barang' : 'Foto pengambil bersama seserahan'} <b class="req">*</b></label>
        <div class="client-photo">
          <div class="cp-preview"><span>👤<br><small>Belum ada foto</small></span></div>
          <div class="cp-btns">
            <button type="button" class="btn primary" data-act="cam">📷 Foto Client</button>
            <button type="button" class="btn ghost sm" data-act="gal">🖼️ Dari Galeri</button>
          </div>
        </div>

        <div class="grid2">
          <label>${isIn ? 'Nama penyerah' : 'Nama pengambil'} <b class="req">*</b><input name="personName" value="${esc(isIn ? o.client?.name || '' : o.client?.name || '')}"></label>
          <label>Petugas ${isIn ? 'penerima' : 'yang menyerahkan'}<input name="staff" list="staff-list" value="${esc(staffList()[0] || '')}"></label>
        </div>
        <datalist id="staff-list">${staffList().map((s) => `<option value="${esc(s)}">`).join('')}</datalist>

        <label>Tanda tangan ${isIn ? 'penyerah' : 'pengambil'} <b class="req">*</b></label>
        <div class="sig-box"><canvas></canvas><span class="sig-ph">Tanda tangan di sini</span>
          <button type="button" class="btn sm ghost sig-clear" data-act="clear-sig">Hapus</button></div>

        <label>Catatan<textarea name="notes" rows="2" placeholder="${isIn ? 'mis. Kardus sepatu sedikit penyok, sudah disepakati' : 'mis. Diambil oleh adik mempelai'}"></textarea></label>
        <label class="check agree"><input type="checkbox" name="agree"><span>${isIn
    ? 'Client telah memeriksa dan menyetujui daftar & kondisi barang yang diserahkan.'
    : 'Pengambil telah menerima seluruh barang seserahan dalam kondisi baik.'}</span></label>
      </form>`);

    const footer = `<button type="button" class="btn ghost" data-close-modal>Batal</button>
      <button type="button" class="btn primary" data-act="save">✓ Simpan Bukti Serah Terima</button>`;

    const m = modal({ title: isIn ? 'Serah Terima Barang dari Client' : 'Serah Terima ke Client (Pengambilan)', content, footer, size: 'lg', dismissable: false });
    const form = content;
    const sig = UI.signaturePad($('canvas', content));

    function setPhoto(src) {
      clientPhoto = src;
      $('.cp-preview', content).innerHTML = `<img src="${esc(src)}" alt="Foto client">`;
      $('[data-act="cam"]', content).textContent = '📷 Foto Ulang';
    }

    content.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cam') {
        const src = await UI.capturePhoto({
          title: isIn ? 'Foto Client' : 'Foto Pengambil',
          facing: 'environment',
          hint: 'Foto client sambil memegang / di samping barang seserahan agar menjadi bukti yang jelas.',
        });
        if (src) setPhoto(src);
      } else if (act === 'gal') {
        const files = await UI.pickFiles();
        if (files[0]) setPhoto(await UI.compressImage(files[0], 1600, 0.88));
      } else if (act === 'clear-sig') {
        sig.clear();
      } else if (act === 'check-all') {
        $$('[name="chk"]', content).forEach((c) => { c.checked = true; });
      }
    });

    m.foot.addEventListener('click', async (e) => {
      if (e.target.closest('[data-close-modal]')) {
        if (clientPhoto || !sig.isEmpty()) {
          if (!await confirmDialog('Batalkan serah terima? Foto & tanda tangan yang sudah diambil akan hilang.')) return;
        }
        m.close();
        return;
      }
      if (!e.target.closest('[data-act="save"]') || saving) return;
      const f = form.elements;
      const checked = $$('[name="chk"]:checked', content).map((c) => c.value);
      const errs = [];
      if (!clientPhoto) errs.push('foto client');
      if (!f.personName.value.trim()) errs.push(isIn ? 'nama penyerah' : 'nama pengambil');
      if (sig.isEmpty()) errs.push('tanda tangan');
      if (!f.agree.checked) errs.push('centang persetujuan');
      if (errs.length) { toast(`Lengkapi: ${errs.join(', ')}`, 'error'); return; }
      if (checked.length < items.length) {
        const ok = await confirmDialog(`${items.length - checked.length} barang belum dicentang. ${isIn ? 'Lanjutkan tanpa memeriksa semua barang?' : 'Barang yang tidak dicentang akan dicatat sebagai TIDAK dikembalikan. Lanjutkan?'}`);
        if (!ok) return;
      }
      saving = true;
      try {
        toast('Menyimpan bukti…');
        const photo = await addPhoto(o.id, isIn ? 'client-in' : 'client-out', clientPhoto);
        const signature = await addPhoto(o.id, isIn ? 'signature-in' : 'signature-out', sig.toDataURL(), { raw: true });
        const record = {
          at: Date.now(),
          personName: f.personName.value.trim(),
          staff: f.staff.value.trim(),
          notes: f.notes.value.trim(),
          clientPhotoId: photo.id,
          signatureId: signature.id,
          checkedItemIds: checked,
        };
        if (isIn) {
          o.handoverIn = record;
          o.coverThumb = photo.thumb;
          o.status = 'received';
          items.forEach((i) => { i.checkedIn = checked.includes(i.id); });
          await saveOrder(o, `Serah terima masuk: ${itemCount(o)} barang diterima dari ${record.personName} (petugas: ${record.staff || '-'})`);
        } else {
          o.handoverOut = record;
          o.status = 'picked';
          items.forEach((i) => { i.returned = checked.includes(i.id); });
          await saveOrder(o, `Serah terima keluar: seserahan diambil oleh ${record.personName} (petugas: ${record.staff || '-'})`);
        }
        m.close();
        toast('Bukti serah terima tersimpan', 'success');
        onSaved();
        const fresh = await getOrder(o.id);
        const ph = await getPhotoMap(o.id);
        if (await confirmDialog(isIn ? 'Cetak / simpan PDF tanda terima untuk client sekarang?' : 'Cetak / simpan PDF bukti pengambilan sekarang?', { ok: '🖨️ Cetak', cancel: 'Nanti' })) {
          printReceipt(fresh, ph, kind);
        }
      } catch (err) {
        console.error(err);
        toast('Gagal menyimpan: ' + err.message, 'error');
      } finally {
        saving = false;
      }
    });
  }

  /* =========================================================
   * Modal: pembayaran
   * ======================================================= */
  function openPaymentModal(o, onSaved) {
    const pi = payInfo(o);
    const m = modal({
      title: 'Catat Pembayaran',
      size: 'sm',
      content: `<form class="form" novalidate>
        <label>Jumlah (Rp) <b class="req">*</b><input name="amount" type="number" min="0" step="1000" inputmode="numeric" value="${pi.rest || ''}"></label>
        ${pi.rest ? `<p class="muted small">Sisa tagihan: ${fmt.money(pi.rest)}</p>` : ''}
        <div class="grid2">
          <label>Tanggal<input name="date" type="date" value="${fmt.today()}"></label>
          <label>Metode<select name="method">${PAY_METHODS.map((p) => `<option>${p}</option>`).join('')}</select></label>
        </div>
        <label>Keterangan<input name="note" placeholder="mis. Pelunasan"></label></form>`,
      footer: '<button class="btn primary block" data-act="save">Simpan Pembayaran</button>',
    });
    m.foot.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-act="save"]')) return;
      const f = $('form', m.body).elements;
      const amount = Number(f.amount.value) || 0;
      if (amount <= 0) { toast('Jumlah harus lebih dari 0', 'error'); return; }
      o.payments = o.payments || [];
      o.payments.push({ id: uid(), amount, date: f.date.value || fmt.today(), method: f.method.value, note: f.note.value.trim(), at: Date.now() });
      await saveOrder(o, `Pembayaran ${fmt.money(amount)} (${f.method.value})${f.note.value ? ' · ' + f.note.value.trim() : ''}`);
      toast('Pembayaran tercatat', 'success');
      m.close();
      onSaved();
    });
  }

  /* =========================================================
   * WhatsApp
   * ======================================================= */
  function waMessage(o, type) {
    const pi = payInfo(o);
    const lines = [];
    const biz = SETTINGS.bizName;
    const list = (o.items || []).map((i, n) => `${n + 1}. ${i.name} ×${i.qty}${i.condition && i.condition !== 'Baik' ? ` (${i.condition})` : ''}`).join('\n');
    if (type === 'received') {
      lines.push(`Assalamu'alaikum, Kak ${o.client?.name || ''} 🙏`, '',
        `Terima kasih telah mempercayakan seserahan kepada *${biz}*.`, `Berikut tanda terima barang:`, '',
        `*No:* ${o.code}`, `*Pengantin:* ${coupleName(o)}`, `*Diterima:* ${fmt.datetime(o.handoverIn?.at || Date.now())}`,
        `*Jadwal ambil:* ${fmt.date(o.dueDate)}`, '', `*Daftar barang (${itemCount(o)} pcs):*`, list);
      if (pi.total) lines.push('', `*Biaya:* ${fmt.money(pi.total)}`, `*Dibayar:* ${fmt.money(pi.paid)}`, `*Sisa:* ${fmt.money(pi.rest)}`);
    } else if (type === 'ready') {
      lines.push(`Assalamu'alaikum, Kak ${o.client?.name || ''} 🙏`, '',
        `Seserahan untuk *${coupleName(o)}* (${o.code}) sudah *selesai dihias dan siap diambil* ✨`, '',
        `Jadwal pengambilan: ${fmt.date(o.dueDate)}`);
      if (pi.rest) lines.push(`Sisa pembayaran: *${fmt.money(pi.rest)}*`);
      lines.push('', 'Mohon membawa tanda terima saat pengambilan. Terima kasih 🤍');
    } else if (type === 'reminder') {
      lines.push(`Assalamu'alaikum, Kak ${o.client?.name || ''} 🙏`, '',
        `Mengingatkan jadwal pengambilan seserahan *${coupleName(o)}* (${o.code}) pada *${fmt.date(o.dueDate)}*.`);
      if (pi.rest) lines.push(`Sisa pembayaran: *${fmt.money(pi.rest)}*`);
    } else if (type === 'picked') {
      lines.push(`Assalamu'alaikum, Kak ${o.client?.name || ''} 🙏`, '',
        `Seserahan *${coupleName(o)}* (${o.code}) telah diambil oleh ${o.handoverOut?.personName || '-'} pada ${fmt.datetime(o.handoverOut?.at)}.`, '',
        `Terima kasih telah menggunakan jasa *${biz}*. Semoga acaranya lancar & berkah 🤍`);
    } else if (type === 'bill') {
      lines.push(`Assalamu'alaikum, Kak ${o.client?.name || ''} 🙏`, '',
        `Rincian pembayaran seserahan *${coupleName(o)}* (${o.code}):`,
        `Biaya: ${fmt.money(pi.total)}`, `Dibayar: ${fmt.money(pi.paid)}`, `*Sisa: ${fmt.money(pi.rest)}*`);
    }
    lines.push('', `— ${biz}${SETTINGS.bizPhone ? ` · ${SETTINGS.bizPhone}` : ''}`);
    return lines.join('\n');
  }
  function sendWA(o, type) {
    const url = `https://wa.me/${waNumber(o.client?.phone)}?text=${encodeURIComponent(waMessage(o, type))}`;
    window.open(url, '_blank');
  }
  function chooseWA(o) {
    const opts = [
      ['received', '📄 Kirim tanda terima barang', !!o.handoverIn],
      ['reminder', '⏰ Pengingat jadwal ambil', o.status !== 'picked'],
      ['ready', '✨ Kabar seserahan siap diambil', ['done', 'process'].includes(o.status)],
      ['bill', '💰 Rincian pembayaran', payInfo(o).total > 0],
      ['picked', '🤍 Ucapan terima kasih (sudah diambil)', o.status === 'picked'],
    ].filter((x) => x[2]);
    const m = modal({
      title: 'Kirim WhatsApp',
      size: 'sm',
      content: `<div class="choice">${opts.map(([k, l]) => `<button class="btn ghost block" data-wa="${k}">${l}</button>`).join('')}
        <p class="muted small">Membuka WhatsApp membutuhkan koneksi internet.</p></div>`,
    });
    m.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-wa]');
      if (!b) return;
      sendWA(o, b.dataset.wa);
      m.close();
    });
  }

  /* =========================================================
   * Cetak
   * ======================================================= */
  function choosePrint(o, photos) {
    const m = modal({
      title: 'Cetak / Simpan PDF',
      size: 'sm',
      content: `<div class="choice">
        <button class="btn ghost block" data-p="in" ${o.handoverIn ? '' : 'disabled'}>📄 Tanda Terima Barang (Masuk)</button>
        <button class="btn ghost block" data-p="out" ${o.handoverOut ? '' : 'disabled'}>📦 Bukti Pengambilan (Keluar)</button>
        <button class="btn ghost block" data-p="list">📋 Daftar Barang (tanpa bukti)</button>
        <button class="btn ghost block" data-p="label" ${(o.items || []).length ? '' : 'disabled'}>🏷️ Label Barang / Box</button>
        <p class="muted small">Tip: pilih "Simpan sebagai PDF" di jendela cetak untuk mengirim file ke client.</p></div>`,
    });
    m.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-p]');
      if (!b || b.disabled) return;
      m.close();
      if (b.dataset.p === 'label') printLabels(o); else printReceipt(o, photos, b.dataset.p);
    });
  }

  function doPrint(html) {
    const area = $('#print-area');
    area.innerHTML = html;
    document.body.classList.add('printing');
    const imgs = $$('img', area);
    Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; })))).then(() => {
      setTimeout(() => {
        window.print();
        setTimeout(() => { document.body.classList.remove('printing'); area.innerHTML = ''; }, 500);
      }, 100);
    });
  }

  function receiptHeader(title) {
    return `<header class="r-head">
      <img src="icons/icon.svg" alt="" class="r-logo">
      <div><h1>${esc(SETTINGS.bizName)}</h1><p>${esc(SETTINGS.bizTagline)}</p>
      <p>${[SETTINGS.bizAddress, SETTINGS.bizPhone, SETTINGS.bizInstagram && '@' + SETTINGS.bizInstagram.replace(/^@/, '')].filter(Boolean).map(esc).join(' · ')}</p></div>
    </header><h2 class="r-title">${esc(title)}</h2>`;
  }

  function printReceipt(o, photos, type) {
    const hv = type === 'in' ? o.handoverIn : type === 'out' ? o.handoverOut : null;
    const title = { in: 'Tanda Terima Barang Seserahan', out: 'Bukti Pengambilan Seserahan', list: 'Daftar Barang Seserahan' }[type];
    const pi = payInfo(o);
    const items = o.items || [];
    const html = `
      <div class="receipt">
        ${receiptHeader(title)}
        <table class="r-info"><tbody>
          <tr><td>No. Pesanan</td><td><b>${esc(o.code)}</b></td><td>Tanggal</td><td>${esc(fmt.datetime(hv?.at || Date.now()))}</td></tr>
          <tr><td>Nama Client</td><td>${esc(o.client?.name)}</td><td>No. HP</td><td>${esc(o.client?.phone)}</td></tr>
          <tr><td>Pengantin</td><td>${esc(coupleName(o))}</td><td>${esc(o.eventType || 'Acara')}</td><td>${esc(fmt.dateShort(o.eventDate))}</td></tr>
          <tr><td>Paket</td><td>${esc([o.packageName, o.trayCount && o.trayCount + ' tray/box'].filter(Boolean).join(' · ') || '-')}</td><td>Jadwal Ambil</td><td>${esc(fmt.dateShort(o.dueDate))}</td></tr>
          ${o.theme ? `<tr><td>Tema</td><td colspan="3">${esc(o.theme)}</td></tr>` : ''}
        </tbody></table>

        <table class="r-items">
          <thead><tr><th>No</th><th>Foto</th><th>Nama Barang</th><th>Kategori</th><th>Jml</th><th>Kondisi</th>${type === 'out' ? '<th>Kembali</th>' : ''}<th>Keterangan</th></tr></thead>
          <tbody>${items.map((i, n) => `<tr>
            <td>${n + 1}</td>
            <td>${i.photoIds?.[0] && photos[i.photoIds[0]] ? `<img src="${esc(photos[i.photoIds[0]].thumb)}" alt="">` : '-'}</td>
            <td><b>${esc(i.name)}</b>${[i.brand, i.color].filter(Boolean).length ? `<br><small>${esc([i.brand, i.color].filter(Boolean).join(' · '))}</small>` : ''}${i.valuable ? '<br><small>💎 Barang berharga</small>' : ''}</td>
            <td>${esc(i.category || '-')}</td><td class="c">${esc(i.qty)}</td><td>${esc(i.condition || 'Baik')}</td>
            ${type === 'out' ? `<td class="c">${i.returned === false ? '✗' : '✓'}</td>` : ''}
            <td>${esc([i.tray && 'Box: ' + i.tray, i.notes].filter(Boolean).join(' · '))}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="4">Total</td><td class="c">${itemCount(o)}</td><td colspan="${type === 'out' ? 3 : 2}">${items.length} jenis barang</td></tr></tfoot>
        </table>

        ${pi.total ? `<table class="r-pay"><tbody>
          <tr><td>Biaya jasa</td><td>${fmt.money(pi.total)}</td></tr>
          <tr><td>Sudah dibayar</td><td>${fmt.money(pi.paid)}</td></tr>
          <tr><td><b>Sisa</b></td><td><b>${pi.rest ? fmt.money(pi.rest) : 'LUNAS'}</b></td></tr></tbody></table>` : ''}

        ${hv ? `<div class="r-proof">
          <div class="r-photo">${photos[hv.clientPhotoId] ? `<img src="${esc(photos[hv.clientPhotoId].data)}" alt="">` : ''}<small>Foto ${type === 'in' ? 'penyerah' : 'pengambil'} · ${esc(fmt.datetime(hv.at))}</small></div>
          <div class="r-sign">
            <div><p>${type === 'in' ? 'Yang Menyerahkan' : 'Yang Menerima / Mengambil'}</p>${photos[hv.signatureId] ? `<img src="${esc(photos[hv.signatureId].data)}" alt="">` : '<div class="blank"></div>'}<b>${esc(hv.personName)}</b></div>
            <div><p>Petugas ${esc(SETTINGS.bizName)}</p><div class="blank"></div><b>${esc(hv.staff || '..................')}</b></div>
          </div></div>
          ${hv.notes ? `<p class="r-notes"><b>Catatan:</b> ${nl2br(hv.notes)}</p>` : ''}` : ''}

        ${o.notes && type !== 'out' ? `<p class="r-notes"><b>Catatan pesanan:</b> ${nl2br(o.notes)}</p>` : ''}
        ${SETTINGS.terms && type === 'in' ? `<div class="r-terms"><b>Ketentuan:</b><ol>${SETTINGS.terms.split('\n').filter((l) => l.trim()).map((l) => `<li>${esc(l.replace(/^\d+[.)]\s*/, ''))}</li>`).join('')}</ol></div>` : ''}
        <footer class="r-foot">Dicetak ${esc(fmt.datetime(Date.now()))} · ${esc(o.code)} · Terima kasih 🤍</footer>
      </div>`;
    doPrint(html);
  }

  function printLabels(o) {
    const items = o.items || [];
    const html = `<div class="labels">${items.map((i, n) => `
      <div class="label">
        <div class="l-biz">${esc(SETTINGS.bizName)}</div>
        <div class="l-code">${esc(o.code)} · ${n + 1}/${items.length}</div>
        <div class="l-name">${esc(i.name)} ×${esc(i.qty)}</div>
        <div class="l-couple">${esc(coupleName(o))}</div>
        <div class="l-meta">Ambil: ${esc(fmt.dateShort(o.dueDate))}${i.tray ? ' · ' + esc(i.tray) : ''}${i.valuable ? ' · 💎' : ''}</div>
      </div>`).join('')}</div>`;
    doPrint(html);
  }

  /* =========================================================
   * Jadwal
   * ======================================================= */
  async function viewSchedule() {
    const orders = (await getOrders()).filter((o) => o.status !== 'picked');
    const events = [];
    orders.forEach((o) => {
      if (o.dueDate) events.push({ date: o.dueDate, type: 'due', o });
      if (o.eventDate && o.eventDate !== o.dueDate) events.push({ date: o.eventDate, type: 'event', o });
    });
    events.sort((a, b) => a.date.localeCompare(b.date));
    const late = events.filter((e) => e.type === 'due' && fmt.daysUntil(e.date) < 0);
    const upcoming = events.filter((e) => fmt.daysUntil(e.date) >= 0);
    const groups = {};
    upcoming.forEach((e) => { (groups[e.date] = groups[e.date] || []).push(e); });

    const evRow = (e) => `
      <a class="sched-row" href="#/order/${esc(e.o.id)}">
        <span class="sched-type ${e.type}">${e.type === 'due' ? '📦 Ambil' : '💍 ' + esc(e.o.eventType || 'Acara')}</span>
        <span class="sched-main"><b>${esc(coupleName(e.o))}</b><small>${esc(e.o.code)} · ${esc(e.o.client?.name)} · ${itemCount(e.o)} barang</small></span>
        ${statusBadge(e.o.status)}
      </a>`;

    view.innerHTML = `
      <div class="page-head"><h1>Jadwal</h1></div>
      ${late.length ? `<section class="card late"><div class="card-head"><h2>⚠ Lewat Jadwal Ambil (${late.length})</h2></div>
        <div class="list">${late.map((e) => evRow(e).replace('</a>', `<em class="due">${esc(fmt.relDays(e.date))}</em></a>`)).join('')}</div></section>` : ''}
      ${Object.keys(groups).length ? Object.entries(groups).map(([d, list]) => `
        <section class="card">
          <div class="card-head"><h2>${esc(fmt.date(d))}</h2><span class="badge ${fmt.daysUntil(d) <= 2 ? 'st-draft' : ''}">${esc(fmt.relDays(d))}</span></div>
          <div class="list">${list.map(evRow).join('')}</div>
        </section>`).join('') : emptyState('Tidak ada jadwal mendatang.')}`;
  }

  /* =========================================================
   * Pengaturan
   * ======================================================= */
  async function viewSettings() {
    const orders = await getOrders();
    let usage = '';
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usage = `${fmt.bytes(est.usage)} dipakai dari ± ${fmt.bytes(est.quota)}`;
    }
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;

    view.innerHTML = `
      <div class="page-head"><h1>Pengaturan</h1></div>

      <form id="biz-form" class="form card">
        <legend>🏷️ Profil Usaha (tampil di tanda terima)</legend>
        <label>Nama usaha<input name="bizName" value="${esc(SETTINGS.bizName)}"></label>
        <label>Slogan / keterangan<input name="bizTagline" value="${esc(SETTINGS.bizTagline)}"></label>
        <label>Alamat<textarea name="bizAddress" rows="2">${esc(SETTINGS.bizAddress)}</textarea></label>
        <div class="grid2">
          <label>No. HP / WA<input name="bizPhone" type="tel" value="${esc(SETTINGS.bizPhone)}"></label>
          <label>Instagram<input name="bizInstagram" value="${esc(SETTINGS.bizInstagram)}" placeholder="ayuweddingdecoration"></label>
        </div>
        <div class="grid2">
          <label>Nama petugas (pisahkan dengan koma)<input name="staff" value="${esc(SETTINGS.staff)}" placeholder="Ayu, Rina, Dewi"></label>
          <label>Awalan kode pesanan<input name="codePrefix" value="${esc(SETTINGS.codePrefix)}" maxlength="6"></label>
        </div>
        <label>Ketentuan di tanda terima (satu baris per poin)<textarea name="terms" rows="5">${esc(SETTINGS.terms)}</textarea></label>
        <button class="btn primary" type="submit">Simpan Pengaturan</button>
      </form>

      ${syncCard()}

      <section class="card">
        <div class="card-head"><h2>💾 Backup & Pemulihan Data</h2></div>
        <p class="muted">${Sync.signedIn()
    ? 'Data tersinkron ke database bersama Supabase. Backup tetap disarankan sebagai cadangan tambahan.'
    : 'Semua data & foto tersimpan <b>hanya di perangkat ini</b>. Lakukan backup rutin dan simpan file-nya di Google Drive / laptop / flashdisk. File backup juga bisa dipakai untuk memindahkan data ke HP lain.'}</p>
        <p class="small">Backup terakhir: <b>${SETTINGS.lastBackup ? esc(fmt.datetime(SETTINGS.lastBackup)) : 'belum pernah'}</b> · ${orders.length} pesanan</p>
        <div class="btn-row">
          <button class="btn primary" data-act="backup">⬇️ Backup Semua Data</button>
          <button class="btn ghost" data-act="restore">⬆️ Pulihkan dari Backup</button>
          <button class="btn ghost" data-act="csv">📊 Ekspor Excel (CSV)</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h2>📱 Aplikasi & Penyimpanan</h2></div>
        <div class="info-grid">
          <div><span>Penyimpanan</span><b>${esc(usage || '-')}</b></div>
          <div><span>Penyimpanan permanen</span><b>${persisted ? '✔ Aktif' : '✗ Belum aktif'}</b></div>
          <div><span>Mode offline</span><b>${'serviceWorker' in navigator && navigator.serviceWorker.controller ? '✔ Siap offline' : (location.protocol === 'file:' ? 'Dibuka dari file lokal' : 'Memuat…')}</b></div>
          <div><span>Kamera langsung</span><b>${window.isSecureContext && navigator.mediaDevices ? '✔ Didukung' : 'Pakai kamera HP'}</b></div>
        </div>
        <div class="btn-row">
          ${installPrompt ? '<button class="btn primary" data-act="install">📲 Pasang Aplikasi</button>' : ''}
          ${!persisted && navigator.storage?.persist ? '<button class="btn ghost" data-act="persist">🔒 Aktifkan Penyimpanan Permanen</button>' : ''}
        </div>
        <p class="muted small">Di iPhone: buka di Safari → tombol Bagikan → "Tambahkan ke Layar Utama".</p>
      </section>

      <section class="card danger-zone">
        <div class="card-head"><h2>Zona Bahaya</h2></div>
        <button class="btn danger" data-act="wipe">🗑 Hapus Semua Data</button>
      </section>
      <p class="muted center small">Ayu Seserahan v1.1 · offline-first${Sync.signedIn() ? ' · sinkron Supabase' : ''}</p>`;

    $('#biz-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const patch = {};
      ['bizName', 'bizTagline', 'bizAddress', 'bizPhone', 'bizInstagram', 'staff', 'codePrefix', 'terms'].forEach((k) => { patch[k] = String(f.get(k) || '').trim(); });
      if (!patch.bizName) patch.bizName = DEFAULT_SETTINGS.bizName;
      if (!patch.codePrefix) patch.codePrefix = 'AYU';
      patch.codePrefix = patch.codePrefix.replace(/[^\w]/g, '').toUpperCase();
      await saveSettings(patch, { shared: true });
      toast(Sync.signedIn() ? 'Pengaturan tersimpan & akan dibagikan ke semua perangkat' : 'Pengaturan tersimpan', 'success');
    });

    view.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'backup') doBackup();
      else if (act === 'restore') doRestore();
      else if (act === 'csv') doCSV();
      else if (act === 'install') doInstall();
      else if (act === 'sync-login') doSyncLogin();
      else if (act === 'sync-now') { Sync.sync(); toast('Menyinkronkan…'); }
      else if (act === 'sync-logout') {
        if (!await confirmDialog('Logout dari database bersama? Data di HP ini tetap ada, tetapi tidak akan tersinkron sampai login lagi.')) return;
        await Sync.signOut();
        render();
      } else if (act === 'sync-disconnect') {
        if (!await confirmDialog('Putuskan koneksi Supabase dari HP ini? Data di HP & di server tidak dihapus.')) return;
        await Sync.disconnect();
        render();
      } else if (act === 'sync-device') {
        const v = ($('#device-code').value || '').replace(/[^\w]/g, '').toUpperCase().slice(0, 3);
        await Sync.setDeviceCode(v);
        $('#device-code').value = v;
        toast(v ? `Kode perangkat: ${v} (contoh kode: ${SETTINGS.codePrefix}-2612-${v}001)` : 'Kode perangkat dihapus', 'success');
      }
      else if (act === 'persist') {
        const ok = await navigator.storage.persist();
        toast(ok ? 'Penyimpanan permanen aktif' : 'Browser menolak — pasang aplikasi ke layar utama lalu coba lagi', ok ? 'success' : 'error');
        render();
      } else if (act === 'wipe') {
        if (!await confirmDialog(Sync.signedIn()
          ? 'Hapus semua data dari HP ini saja? Data di database bersama (Supabase) TIDAK ikut terhapus.'
          : 'Hapus SEMUA pesanan, foto, dan bukti serah terima dari perangkat ini?\nPastikan sudah backup!', { danger: true, ok: 'Ya, hapus' })) return;
        if (!await confirmDialog('Yakin? Tindakan ini tidak bisa dibatalkan.', { danger: true, ok: 'Hapus Permanen' })) return;
        await DB.clear('orders');
        await DB.clear('photos');
        await DB.clear('tombstones');
        if (Sync.configured()) await Sync.resetCursor();
        toast(Sync.signedIn() ? 'Data di HP ini dihapus. Data di server tetap ada & akan diunduh lagi saat sinkron.' : 'Semua data dihapus');
        go('#/');
      }
    };
  }

  function syncCard() {
    const st = Sync.state;
    if (!Sync.signedIn()) {
      return `
      <section class="card sync-card">
        <div class="card-head"><h2>☁️ Database Bersama (Supabase)</h2>${Sync.configured() ? '<span class="badge st-draft">Perlu login</span>' : ''}</div>
        <p class="muted">Hubungkan ke Supabase agar <b>semua HP staf memakai data yang sama</b>. Aplikasi tetap bisa dipakai offline. Perubahan dikirim otomatis saat ada internet.</p>
        <form id="sync-form" class="form" autocomplete="on" onsubmit="return false">
          <label>Project URL<input name="url" type="url" inputmode="url" placeholder="https://xxxx.supabase.co" value="${esc(Sync.url())}" autocomplete="off"></label>
          <label>Anon / publishable key<input name="key" placeholder="eyJhbGciOi… atau sb_publishable_…" autocomplete="off"></label>
          <div class="grid2">
            <label>Email staf<input name="email" type="email" autocomplete="username" value="${esc(Sync.email())}"></label>
            <label>Password<input name="password" type="password" autocomplete="current-password"></label>
          </div>
          <button type="button" class="btn primary" data-act="sync-login">🔐 Hubungkan & Login</button>
          ${Sync.configured() ? '<button type="button" class="btn ghost sm" data-act="sync-disconnect">Putuskan koneksi Supabase</button>' : ''}
        </form>
        <p class="muted small">Belum punya? Ikuti panduan di file <b>SUPABASE.md</b> pada repo aplikasi (± 10 menit, gratis).</p>
      </section>`;
    }
    const statusText = {
      ok: '✔ Tersinkron', syncing: '⟳ Menyinkronkan…', error: '⚠ Gagal', offline: '● Offline — menunggu internet', idle: 'Siap', auth: 'Perlu login',
    }[st.status] || st.status;
    return `
      <section class="card sync-card">
        <div class="card-head"><h2>☁️ Database Bersama (Supabase)</h2><span class="badge ${st.status === 'ok' ? 'st-done' : st.status === 'error' ? 'st-draft' : 'st-received'}">${esc(statusText)}</span></div>
        <div class="info-grid">
          <div><span>Login sebagai</span><b>${esc(Sync.email())}</b></div>
          <div><span>Sinkron terakhir</span><b>${st.lastSync ? esc(fmt.datetime(st.lastSync)) : '-'}</b></div>
          <div><span>Menunggu dikirim</span><b>${st.pending} perubahan</b></div>
          <div><span>Server</span><b class="small">${esc(Sync.url().replace(/^https:\/\//, ''))}</b></div>
        </div>
        ${st.message ? `<div class="banner warn" style="margin-top:10px"><span>${esc(st.message)}</span></div>` : ''}
        <div class="btn-row">
          <button class="btn primary" data-act="sync-now">⟳ Sinkronkan Sekarang</button>
          <button class="btn ghost" data-act="sync-logout">Logout</button>
        </div>
        <div class="grid2" style="margin-top:12px">
          <label>Kode perangkat (opsional, 1–3 huruf)<input id="device-code" maxlength="3" value="${esc(Sync.deviceCode())}" placeholder="mis. A"></label>
          <div style="display:flex;align-items:flex-end"><button class="btn ghost" data-act="sync-device">Simpan kode</button></div>
        </div>
        <p class="muted small">Beri tiap HP kode berbeda (A, B, C…) agar nomor pesanan yang dibuat saat offline di HP berbeda tidak sama.</p>
      </section>`;
  }

  async function doSyncLogin() {
    const f = $('#sync-form').elements;
    const url = f.url.value.trim();
    const key = f.key.value.trim();
    const email = f.email.value.trim();
    const password = f.password.value;
    if (!url || !key || !email || !password) { toast('Lengkapi Project URL, key, email, dan password', 'error'); return; }
    const btn = $('[data-act="sync-login"]');
    btn.disabled = true;
    btn.textContent = 'Menghubungkan…';
    try {
      await Sync.signIn(url, key, email, password);
      const local = await getOrders();
      if (local.length && await confirmDialog(`Login berhasil ✔\n\nAda ${local.length} pesanan di HP ini. Kirim ke database bersama supaya bisa dilihat staf lain?`, { ok: 'Ya, kirim', cancel: 'Tidak' })) {
        await Sync.markAllDirty();
      }
      toast('Terhubung ke database bersama', 'success');
      await Sync.sync();
      render();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = '🔐 Hubungkan & Login';
    }
  }

  async function doBackup() {
    try {
      toast('Menyiapkan backup…');
      const data = {
        app: 'ayu-seserahan', version: 1, exportedAt: new Date().toISOString(),
        settings: SETTINGS, orders: await getOrders(), photos: await DB.getAll('photos'),
      };
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      UI.download(`backup-seserahan-${stamp}.json`, JSON.stringify(data), 'application/json');
      await saveSettings({ lastBackup: Date.now() });
      toast(`Backup berhasil: ${data.orders.length} pesanan, ${data.photos.length} foto`, 'success');
      if (location.hash.startsWith('#/settings')) setTimeout(render, 600);
    } catch (err) {
      toast('Backup gagal: ' + err.message, 'error');
    }
  }

  async function doRestore() {
    const [file] = await UI.pickFiles({ accept: 'application/json,.json' });
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
      if (data.app !== 'ayu-seserahan' || !Array.isArray(data.orders)) throw new Error('Bukan file backup aplikasi ini');
    } catch (err) {
      toast('File tidak valid: ' + err.message, 'error');
      return;
    }
    const replace = await confirmDialog(
      `File backup berisi ${data.orders.length} pesanan & ${(data.photos || []).length} foto (dibuat ${fmt.datetime(data.exportedAt)}).\n\nPilih "Ganti Semua" untuk mengganti seluruh data di perangkat ini, atau "Gabungkan" untuk menambahkan/menimpa pesanan yang sama saja.`,
      { ok: 'Ganti Semua', cancel: 'Gabungkan', title: 'Pulihkan Data' },
    );
    try {
      toast('Memulihkan data…');
      if (replace) { await DB.clear('orders'); await DB.clear('photos'); }
      // Data hasil pemulihan ditandai agar dikirim ke database bersama.
      data.orders.forEach((o) => { o._dirty = true; });
      (data.photos || []).forEach((p) => { p._dirty = true; });
      await DB.putMany('orders', data.orders);
      if (data.photos?.length) {
        for (let i = 0; i < data.photos.length; i += 50) await DB.putMany('photos', data.photos.slice(i, i + 50));
      }
      if (data.settings && replace) await saveSettings({ ...data.settings, key: 'main' });
      Sync.schedule(500);
      toast('Data berhasil dipulihkan', 'success');
      go('#/');
    } catch (err) {
      toast('Gagal memulihkan: ' + err.message, 'error');
    }
  }

  async function doCSV() {
    const orders = await getOrders();
    const rows = [['Kode', 'Status', 'Client', 'No HP', 'Pengantin Pria', 'Pengantin Wanita', 'Jenis Acara', 'Tgl Acara', 'Tgl Ambil',
      'Paket', 'Harga', 'Dibayar', 'Sisa', 'Barang', 'Kategori', 'Jumlah', 'Kondisi', 'Berharga', 'Box', 'Catatan Barang', 'Diterima', 'Diambil', 'Diambil Oleh']];
    orders.sort((a, b) => a.createdAt - b.createdAt).forEach((o) => {
      const pi = payInfo(o);
      const base = [o.code, STATUS[o.status]?.label, o.client?.name, o.client?.phone, o.groom, o.bride, o.eventType, o.eventDate, o.dueDate,
        o.packageName, pi.total, pi.paid, pi.rest];
      const tail = [o.handoverIn ? fmt.datetime(o.handoverIn.at) : '', o.handoverOut ? fmt.datetime(o.handoverOut.at) : '', o.handoverOut?.personName || ''];
      const items = o.items?.length ? o.items : [{}];
      items.forEach((i) => rows.push([...base, i.name || '', i.category || '', i.qty || '', i.condition || '', i.valuable ? 'Ya' : '', i.tray || '', i.notes || '', ...tail]));
    });
    const csv = '﻿' + rows.map((r) => r.map((c) => {
      const s = String(c ?? '');
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(',')).join('\r\n');
    UI.download(`seserahan-${fmt.today()}.csv`, csv, 'text/csv;charset=utf-8');
    toast('File CSV diunduh — bisa dibuka di Excel / Google Sheets', 'success');
  }

  async function doInstall() {
    if (!installPrompt) { toast('Gunakan menu browser → "Tambahkan ke layar utama"'); return; }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    render();
  }

  /* =========================================================
   * Start
   * ======================================================= */
  function updateNet() {
    const el = $('#net-status');
    const st = Sync.state;
    const online = navigator.onLine;
    let text = online ? '● Online' : '● Offline';
    let cls = online ? 'on' : 'off';
    let title = online ? 'Terhubung internet' : 'Mode offline — semua data tetap tersimpan di perangkat';
    if (Sync.configured()) {
      const pend = st.pending ? ` · ${st.pending}` : '';
      if (st.status === 'auth') { text = '⚠ Login ulang'; cls = 'err'; title = 'Login ke database bersama di Pengaturan'; }
      else if (!online || st.status === 'offline') { text = `● Offline${pend}`; cls = 'off'; title = `${st.pending} perubahan akan dikirim saat online`; }
      else if (st.status === 'syncing') { text = '⟳ Sinkron…'; cls = 'on'; title = 'Menyinkronkan data'; }
      else if (st.status === 'error') { text = `⚠ Gagal sinkron${pend}`; cls = 'err'; title = st.message; }
      else { text = st.pending ? `☁ ${st.pending} antre` : '☁ Tersinkron'; cls = 'on'; title = st.lastSync ? `Sinkron terakhir ${fmt.datetime(st.lastSync)}` : 'Database bersama'; }
    }
    el.textContent = text;
    el.className = `net-chip ${cls}`;
    el.title = title;
  }

  function onRemoteChange() {
    // Tampilkan data terbaru tanpa mengganggu form / modal yang sedang diisi.
    const path = location.hash.replace(/^#/, '').split('?')[0];
    const editing = /\/new$|\/edit$/.test(path) || $('#modal-root').children.length > 0;
    if (!editing) render();
    toast('Data diperbarui dari perangkat lain');
  }

  async function init() {
    updateNet();
    window.addEventListener('online', updateNet);
    window.addEventListener('offline', updateNet);
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (/^#\/?(settings)?$/.test(location.hash || '#/')) render(); });
    window.addEventListener('hashchange', () => { view.onclick = null; render(); window.scrollTo(0, 0); });
    $('#net-status').addEventListener('click', () => go('#/settings'));
    try {
      await loadSettings();
      await Sync.load();
    } catch (err) {
      view.innerHTML = `<div class="empty"><div class="empty-ico">⚠️</div><p>Penyimpanan perangkat tidak dapat dibuka. Pastikan browser tidak dalam mode penyamaran (incognito).</p><p class="muted">${esc(err.message)}</p></div>`;
      return;
    }
    Sync.hooks.onRemoteChange = onRemoteChange;
    Sync.onChange(() => {
      updateNet();
      if (location.hash.startsWith('#/settings') && Sync.signedIn() && !$('#modal-root').children.length && !document.activeElement?.closest?.('form')) {
        const card = $('.sync-card');
        if (card) card.outerHTML = syncCard();
      }
    });
    updateNet();
    render();
    Sync.start();
    if (navigator.storage?.persist) navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist(); });
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW gagal:', err));
    }
  }

  init();
})();

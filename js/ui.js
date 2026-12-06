/* Komponen UI: modal, toast, kamera, tanda tangan, kompres foto, format. */
const UI = (() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

  function h(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function uid() {
    if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- Format ---------- */
  const moneyFmt = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
  const fmt = {
    money: (n) => moneyFmt.format(Number(n) || 0),
    date(d) {
      if (!d) return '-';
      const dt = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00') : new Date(d);
      if (isNaN(dt)) return '-';
      return dt.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
    },
    dateShort(d) {
      if (!d) return '-';
      const dt = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00') : new Date(d);
      if (isNaN(dt)) return '-';
      return dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    },
    datetime(ts) {
      if (!ts) return '-';
      return new Date(ts).toLocaleString('id-ID', {
        day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      });
    },
    today() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },
    daysUntil(dateStr) {
      if (!dateStr) return null;
      const t = new Date(fmt.today() + 'T00:00:00');
      const d = new Date(dateStr + 'T00:00:00');
      return Math.round((d - t) / 86400000);
    },
    relDays(dateStr) {
      const n = fmt.daysUntil(dateStr);
      if (n === null) return '';
      if (n === 0) return 'Hari ini';
      if (n === 1) return 'Besok';
      if (n === -1) return 'Kemarin';
      if (n < 0) return `Lewat ${-n} hari`;
      return `${n} hari lagi`;
    },
    bytes(n) {
      if (!n && n !== 0) return '-';
      const u = ['B', 'KB', 'MB', 'GB'];
      let i = 0;
      while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
      return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
    },
  };

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(msg, type = '') {
    const el = $('#toast');
    el.textContent = msg;
    el.className = `show ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, 2800);
  }

  /* ---------- Modal ---------- */
  function modal({ title, content, footer, size = '', onClose, dismissable = true }) {
    const root = $('#modal-root');
    const wrap = h(`
      <div class="modal-backdrop">
        <div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="modal-head">
            <h3>${esc(title)}</h3>
            ${dismissable ? '<button type="button" class="icon-btn" data-close aria-label="Tutup">✕</button>' : ''}
          </div>
          <div class="modal-body"></div>
          <div class="modal-foot"></div>
        </div>
      </div>`);
    const body = $('.modal-body', wrap);
    const foot = $('.modal-foot', wrap);
    if (typeof content === 'string') body.innerHTML = content; else if (content) body.append(content);
    if (typeof footer === 'string') foot.innerHTML = footer; else if (footer) foot.append(footer); else foot.remove();

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      wrap.classList.remove('open');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => wrap.remove(), 180);
      if (!$('.modal-backdrop.open', root)) document.body.classList.remove('modal-open');
      onClose && onClose();
    }
    function onKey(e) { if (e.key === 'Escape' && dismissable && wrap === root.lastElementChild) close(); }

    $('[data-close]', wrap)?.addEventListener('click', close);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap && dismissable) close(); });
    document.addEventListener('keydown', onKey);
    root.append(wrap);
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => wrap.classList.add('open'));
    return { el: wrap, body, foot, close };
  }

  function confirmDialog(message, { ok = 'Ya, lanjutkan', cancel = 'Batal', danger = false, title = 'Konfirmasi' } = {}) {
    return new Promise((resolve) => {
      let answered = false;
      const m = modal({
        title,
        content: `<p class="confirm-msg">${nl2br(message)}</p>`,
        footer: `<button class="btn ghost" data-act="no">${esc(cancel)}</button>
                 <button class="btn ${danger ? 'danger' : 'primary'}" data-act="yes">${esc(ok)}</button>`,
        size: 'sm',
        onClose: () => { if (!answered) resolve(false); },
      });
      m.foot.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        answered = true;
        resolve(act === 'yes');
        m.close();
      });
    });
  }

  /* ---------- Gambar ---------- */
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
      img.src = src;
    });
  }

  async function compressImage(src, max = 1280, quality = 0.8) {
    let url = src;
    let revoke = false;
    if (src instanceof Blob) { url = URL.createObjectURL(src); revoke = true; }
    try {
      const img = await loadImage(url);
      const w = img.naturalWidth;
      const hgt = img.naturalHeight;
      const scale = Math.min(1, max / Math.max(w, hgt));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(hgt * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', quality);
    } finally {
      if (revoke) URL.revokeObjectURL(url);
    }
  }

  function pickFiles({ accept = 'image/*', multiple = false, capture = null } = {}) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.multiple = multiple;
      if (capture) input.setAttribute('capture', capture);
      input.style.display = 'none';
      document.body.append(input);
      input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
      input.addEventListener('cancel', () => { resolve([]); input.remove(); });
      input.click();
    });
  }

  /* ---------- Kamera ---------- */
  function cameraSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext);
  }

  function capturePhoto({ title = 'Ambil Foto', facing = 'environment', hint = '' } = {}) {
    return new Promise((resolve) => {
      let stream = null;
      let current = facing;
      let result = null;
      let usingFallback = !cameraSupported();

      const body = h(`
        <div class="cam">
          ${hint ? `<p class="cam-hint">${esc(hint)}</p>` : ''}
          <div class="cam-stage">
            <video playsinline autoplay muted></video>
            <img class="cam-preview" alt="Pratinjau foto" hidden>
            <div class="cam-msg" hidden></div>
          </div>
          <div class="cam-controls" data-live>
            <button type="button" class="btn ghost" data-act="gallery">🖼️ Galeri</button>
            <button type="button" class="cam-shutter" data-act="shoot" aria-label="Ambil foto"></button>
            <button type="button" class="btn ghost" data-act="switch">🔄 Balik</button>
          </div>
          <div class="cam-controls" data-review hidden>
            <button type="button" class="btn ghost" data-act="retake">↺ Ulangi</button>
            <button type="button" class="btn primary" data-act="use">✓ Gunakan Foto</button>
          </div>
        </div>`);

      const video = $('video', body);
      const preview = $('.cam-preview', body);
      const msg = $('.cam-msg', body);
      const live = $('[data-live]', body);
      const review = $('[data-review]', body);

      const m = modal({
        title, content: body, size: 'cam',
        onClose: () => { stop(); resolve(result); },
      });

      function stop() {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }

      function showFallback(text) {
        usingFallback = true;
        video.hidden = true;
        msg.hidden = false;
        msg.innerHTML = `<div>📷</div><p>${esc(text)}</p>
          <button type="button" class="btn primary" data-act="native">Buka Kamera HP</button>`;
        $('[data-act="shoot"]', body).hidden = true;
        $('[data-act="switch"]', body).hidden = true;
      }

      async function start() {
        stop();
        if (usingFallback) {
          showFallback('Kamera langsung tidak tersedia di browser ini. Gunakan kamera HP atau pilih dari galeri.');
          return;
        }
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: current }, width: { ideal: 1920 }, height: { ideal: 1440 } },
            audio: false,
          });
          video.srcObject = stream;
          video.classList.toggle('mirror', current === 'user');
          video.hidden = false;
          msg.hidden = true;
        } catch (err) {
          showFallback('Izin kamera ditolak atau kamera tidak ditemukan. Gunakan kamera HP atau pilih dari galeri.');
        }
      }

      function showReview(dataUrl) {
        result = null;
        preview.src = dataUrl;
        preview.hidden = false;
        video.hidden = true;
        msg.hidden = true;
        live.hidden = true;
        review.hidden = false;
        stop();
      }

      async function fromFile(capture) {
        const files = await pickFiles({ capture });
        if (!files.length) return;
        try {
          showReview(await compressImage(files[0], 1600, 0.88));
        } catch (e) { toast('Foto gagal dibaca', 'error'); }
      }

      body.addEventListener('click', async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        if (act === 'shoot') {
          if (!video.videoWidth) return;
          const c = document.createElement('canvas');
          c.width = video.videoWidth;
          c.height = video.videoHeight;
          c.getContext('2d').drawImage(video, 0, 0);
          showReview(c.toDataURL('image/jpeg', 0.9));
        } else if (act === 'switch') {
          current = current === 'user' ? 'environment' : 'user';
          start();
        } else if (act === 'gallery') {
          fromFile(null);
        } else if (act === 'native') {
          fromFile(current === 'user' ? 'user' : 'environment');
        } else if (act === 'retake') {
          preview.hidden = true;
          live.hidden = false;
          review.hidden = true;
          start();
        } else if (act === 'use') {
          result = preview.src;
          m.close();
        }
      });

      start();
    });
  }

  /* ---------- Tanda tangan ---------- */
  function signaturePad(canvas) {
    const ctx = canvas.getContext('2d');
    let drawing = false;
    let empty = true;
    let last = null;

    function setup() {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(canvas.offsetWidth * dpr));
      canvas.height = Math.max(1, Math.round(canvas.offsetHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1b1b2f';
      empty = true;
    }
    function pos(e) {
      const r = canvas.getBoundingClientRect();
      const k = r.width ? canvas.offsetWidth / r.width : 1;
      return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
    }
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drawing = true;
      last = pos(e);
      ctx.beginPath();
      ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      empty = false;
      canvas.parentElement?.classList.add('signed');
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    });
    const end = () => { drawing = false; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    requestAnimationFrame(setup);
    return {
      clear() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        setup();
        canvas.parentElement?.classList.remove('signed');
      },
      isEmpty: () => empty,
      toDataURL: () => canvas.toDataURL('image/png'),
    };
  }

  /* ---------- Lightbox ---------- */
  function lightbox(src, caption = '') {
    const m = modal({
      title: caption || 'Foto',
      content: `<div class="lightbox"><img src="${esc(src)}" alt="${esc(caption)}"></div>`,
      size: 'lg',
    });
    return m;
  }

  function download(filename, blobOrText, type = 'application/json') {
    const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  return {
    $, $$, esc, nl2br, h, uid, fmt, toast, modal, confirmDialog,
    compressImage, pickFiles, capturePhoto, signaturePad, lightbox, download,
  };
})();

# Ayu Wedding Decoration — Aplikasi Seserahan

Aplikasi untuk mengelola barang seserahan, dari barang diterima sampai diambil kembali oleh client.
Aplikasi ini **berjalan offline**: semua data dan foto tersimpan di perangkat (HP/laptop) dan tidak perlu internet.

## Fitur

**Penerimaan barang**
- Data client (nama, no. HP/WA, alamat, hubungan dengan pengantin), data pengantin, jenis & tanggal acara, jadwal pengambilan, paket, tema, harga, dan DP.
- Catat setiap barang: nama (ada pilihan cepat: Mukena, Al-Qur'an, Sepatu, Perhiasan, dll.), kategori, jumlah, merek, warna/ukuran, kondisi, posisi tray/box, tanda 💎 barang berharga, dan catatan.
- **Foto barang** dari kamera langsung atau galeri, bisa lebih dari satu foto per barang. Foto dikompres otomatis supaya hemat memori.

**Bukti serah terima**
- **Serah terima masuk:** foto client saat menyerahkan barang, checklist pemeriksaan barang, **tanda tangan digital** client, nama petugas, dan persetujuan kondisi barang.
- **Foto hasil hias:** bukti kondisi akhir sekaligus portofolio.
- **Serah terima keluar (pengambilan):** foto pengambil, tanda tangan, dan checklist barang yang dikembalikan. Muncul peringatan jika masih ada sisa pembayaran.

**Status pesanan:** Menunggu Serah Terima → Barang Diterima → Proses Hias → Siap Diambil → Sudah Diambil.

**Lainnya**
- **Cetak / simpan PDF:** tanda terima (lengkap dengan foto barang, foto client, dan tanda tangan), bukti pengambilan, daftar barang, dan label barang/box.
- **WhatsApp:** template pesan untuk tanda terima, pengingat jadwal ambil, kabar siap diambil, rincian tagihan, dan ucapan terima kasih.
- **Pembayaran:** DP, cicilan, pelunasan, dan sisa tagihan.
- **Beranda:** ringkasan status, pesanan yang jatuh tempo, dan total sisa tagihan.
- **Jadwal:** agenda pengambilan & acara, termasuk pesanan yang sudah lewat jadwal.
- **Pencarian & filter:** cari berdasarkan nama, kode, no. HP, pengantin, atau nama barang.
- **Riwayat aktivitas** untuk setiap pesanan.
- **Backup & pulihkan** (file `.json`, termasuk semua foto) dan **ekspor Excel (CSV)**.
- **Pengaturan:** profil usaha, daftar petugas, awalan kode pesanan, dan ketentuan di tanda terima.

## Database bersama (Supabase) — opsional

Supaya beberapa HP staf memakai data yang sama, hubungkan aplikasi ke Supabase (gratis).
Aplikasi tetap offline-first: data disimpan dulu di HP, lalu disinkronkan otomatis saat ada internet.
Panduan lengkap ada di **[SUPABASE.md](SUPABASE.md)**.

## Cara menjalankan

Aplikasi ini terdiri dari file statis biasa (HTML/CSS/JS) tanpa proses build dan tanpa library dari internet.

1. **Disarankan:** host folder ini di layanan HTTPS gratis, misalnya GitHub Pages, Netlify, atau Cloudflare Pages.
   Buka alamatnya sekali di HP, lalu pilih **"Pasang Aplikasi" / "Tambahkan ke Layar Utama"**.
   Setelah itu aplikasi bisa dibuka **tanpa internet**, sama seperti aplikasi biasa.
   HTTPS dibutuhkan agar kamera langsung dan mode offline bisa aktif.
2. **Di komputer:** jalankan `python3 -m http.server 8080` di folder ini, lalu buka `http://localhost:8080`.
3. File `index.html` juga bisa langsung dibuka. Pada cara ini kamera memakai aplikasi kamera bawaan HP atau pilihan dari galeri.

> ⚠️ **Penting:** data hanya tersimpan di perangkat dan browser yang dipakai.
> Lakukan **Backup** secara rutin (menu Pengaturan) dan simpan file backup di Google Drive, laptop, atau flashdisk.
> File backup yang sama juga bisa dipakai untuk memindahkan data ke HP lain.
> Jangan memakai mode penyamaran (incognito), dan jangan menghapus data browser.

## Struktur

```
index.html            halaman utama
css/style.css         tampilan + tata letak cetak
js/db.js              penyimpanan lokal (IndexedDB)
js/ui.js              modal, kamera, tanda tangan, kompres foto
js/sync.js            sinkronisasi ke Supabase (offline-first)
supabase/setup.sql    skrip pembuatan tabel & keamanan di Supabase
js/app.js             logika aplikasi & semua halaman
sw.js                 service worker (mode offline)
manifest.webmanifest  data untuk instalasi PWA
icons/                ikon aplikasi
```

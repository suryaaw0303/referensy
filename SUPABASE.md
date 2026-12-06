# Panduan Menghubungkan Database Bersama (Supabase)

Dengan Supabase, semua HP staf memakai data yang sama: pesanan, barang, foto, bukti serah terima, dan pembayaran.
Aplikasi tetap **bisa dipakai offline**. Perubahan disimpan dulu di HP, lalu dikirim otomatis saat ada internet.

Waktu yang dibutuhkan sekitar 10 menit, cukup sekali saja. Paket gratis Supabase sudah cukup
(database 500 MB + penyimpanan foto 1 GB ≈ 4.000–6.000 foto).

---

## 1. Buat proyek Supabase
1. Buka **https://supabase.com**, lalu klik **Start your project** dan daftar (bisa memakai akun GitHub/Google).
2. Klik **New project**, lalu isi:
   - **Name:** `ayu-seserahan`
   - **Database Password:** buat password yang kuat dan simpan baik-baik
   - **Region:** **Southeast Asia (Singapore)**, supaya paling cepat dari Indonesia
3. Klik **Create new project** dan tunggu ±2 menit.

## 2. Jalankan skrip SQL
1. Di menu kiri, pilih **SQL Editor**, lalu klik **New query**.
2. Buka file [`supabase/setup.sql`](supabase/setup.sql) di repo ini, salin **seluruh isinya**, lalu tempel ke editor.
3. Klik **Run**. Hasilnya harus *Success. No rows returned*.
4. Daftarkan email staf yang boleh mengakses data. Buat query baru, ganti email di bawah, lalu klik **Run**:
   ```sql
   insert into public.allowed_emails (email, name) values
     ('email-pemilik@gmail.com', 'Pemilik'),
     ('email-staf1@gmail.com',   'Staf 1')
   on conflict (email) do nothing;
   ```
   > Hanya email yang ada di tabel ini yang bisa melihat dan mengubah data.

## 3. Buat akun login staf
1. Di menu kiri, buka **Authentication → Users**, lalu pilih **Add user → Create new user**.
2. Isi email (harus sama dengan email di langkah 2.4) dan password, lalu centang **Auto Confirm User**.
3. Ulangi untuk setiap staf.
4. **Penting:** buka **Authentication → Sign In / Providers** (atau **Settings**), lalu **matikan "Allow new users to sign up"**.
   Dengan begitu, orang lain tidak bisa mendaftar sendiri.

## 4. Ambil Project URL & key
Buka **Project Settings** (ikon roda gigi) → **Data API** / **API Keys**, lalu salin:
- **Project URL**, contoh `https://abcdefgh.supabase.co`
- **anon public** key (diawali `eyJ…`) atau **publishable key** (diawali `sb_publishable_…`)

> ❗ **Jangan** memakai key `service_role` / `secret`. Key itu memberi akses penuh tanpa batasan.

## 5. Hubungkan aplikasi (di setiap HP)
1. Buka aplikasi, lalu masuk ke **Pengaturan → ☁️ Database Bersama (Supabase)**.
2. Isi **Project URL**, **key**, **email**, dan **password** staf, lalu ketuk **Hubungkan & Login**.
3. Di HP yang sudah punya data, pilih **"Ya, kirim"** saat ditanya. Data lama akan di-upload ke database bersama.
4. (Disarankan) Isi **Kode perangkat** yang berbeda di tiap HP, misalnya `A`, `B`, `C`.
   Nomor pesanan yang dibuat saat offline jadi tidak bentrok (contoh: `AYU-2612-A001`).

Status sinkron terlihat di pojok kanan atas:

| Tampilan | Arti |
|---|---|
| ☁ Tersinkron | Semua data sudah sama dengan server |
| ☁ 3 antre / ● Offline · 3 | Ada 3 perubahan yang menunggu dikirim (akan otomatis terkirim saat online) |
| ⟳ Sinkron… | Sedang mengirim/mengambil data |
| ⚠ Gagal sinkron | Ketuk untuk melihat pesannya di Pengaturan |
| ⚠ Login ulang | Sesi login habis, silakan login lagi |

---

## Cara kerja & hal yang perlu diketahui
- **Sinkron otomatis:** saat aplikasi dibuka, setiap 1 menit, beberapa detik setelah ada perubahan, dan saat internet kembali tersambung.
- **Data tetap ada di HP,** jadi aplikasi tetap cepat dan bisa dipakai tanpa sinyal.
- **Kalau dua staf mengubah pesanan yang sama saat offline,** perubahan yang **paling akhir disimpan** yang dipakai. Perubahan lainnya untuk pesanan itu tertimpa.
  Sebaiknya satu pesanan ditangani satu staf dalam satu waktu.
- **Foto** disimpan di Supabase Storage (privat). Hanya staf yang login yang bisa melihatnya.
- **Hapus pesanan** di satu HP ikut menghapusnya di semua HP.
  Menu **Hapus Semua Data** di Pengaturan hanya mengosongkan HP itu saja. Data di server tetap ada.
- **Backup ekstra:** Supabase gratis tidak menyediakan backup otomatis harian.
  Tetap lakukan **Backup** dari menu Pengaturan sesekali (misalnya seminggu sekali).
- Proyek Supabase gratis akan **dijeda jika tidak dipakai 7 hari**. Cukup login ke dashboard Supabase lalu klik *Restore*. Datanya tidak hilang.

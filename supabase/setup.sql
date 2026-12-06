-- =====================================================================
-- Ayu Seserahan — setup database bersama di Supabase
-- Jalankan SEKALI di Supabase: menu "SQL Editor" → New query → tempel → Run.
-- Aman dijalankan ulang (idempotent).
-- =====================================================================

-- 1) Daftar email staf yang boleh mengakses data -------------------------
create table if not exists public.allowed_emails (
  email text primary key,
  name  text,
  created_at timestamptz not null default now()
);

-- GANTI dengan email staf Anda (boleh lebih dari satu baris).
-- insert into public.allowed_emails (email, name) values
--   ('pemilik@contoh.com', 'Pemilik'),
--   ('staf1@contoh.com',   'Staf 1')
-- on conflict (email) do nothing;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 2) Tabel data --------------------------------------------------------
create table if not exists public.orders (
  id                text primary key,
  data              jsonb,
  updated_at        bigint not null default 0,      -- waktu ubah di perangkat (ms)
  deleted           boolean not null default false,
  updated_by        text default (auth.jwt() ->> 'email'),
  server_updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.photos (
  id                text primary key,
  order_id          text,
  kind              text,
  path              text,                           -- lokasi file di Storage
  thumb             text,                           -- thumbnail kecil (data URL)
  created_at        bigint,
  updated_at        bigint not null default 0,
  deleted           boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.app_settings (
  id                text primary key,
  data              jsonb,
  updated_at        bigint not null default 0,
  server_updated_at timestamptz not null default clock_timestamp()
);

create index if not exists orders_server_updated_idx       on public.orders (server_updated_at);
create index if not exists photos_server_updated_idx       on public.photos (server_updated_at);
create index if not exists app_settings_server_updated_idx on public.app_settings (server_updated_at);

-- server_updated_at selalu diisi oleh server (dasar sinkronisasi antar-HP)
create or replace function public.touch_server_updated_at()
returns trigger language plpgsql as $$
begin
  new.server_updated_at := clock_timestamp();
  if tg_table_name = 'orders' then
    new.updated_by := auth.jwt() ->> 'email';
  end if;
  return new;
end $$;

drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before insert or update on public.orders
  for each row execute function public.touch_server_updated_at();
drop trigger if exists photos_touch on public.photos;
create trigger photos_touch before insert or update on public.photos
  for each row execute function public.touch_server_updated_at();
drop trigger if exists app_settings_touch on public.app_settings;
create trigger app_settings_touch before insert or update on public.app_settings
  for each row execute function public.touch_server_updated_at();

-- 3) Keamanan: hanya staf terdaftar -----------------------------------
alter table public.allowed_emails enable row level security;
alter table public.orders         enable row level security;
alter table public.photos         enable row level security;
alter table public.app_settings   enable row level security;

drop policy if exists "staf baca daftar" on public.allowed_emails;
create policy "staf baca daftar" on public.allowed_emails
  for select to authenticated using (public.is_staff());

drop policy if exists "staf akses orders" on public.orders;
create policy "staf akses orders" on public.orders
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staf akses photos" on public.photos;
create policy "staf akses photos" on public.photos
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staf akses settings" on public.app_settings;
create policy "staf akses settings" on public.app_settings
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- 4) Penyimpanan foto (privat) ----------------------------------------
insert into storage.buckets (id, name, public)
values ('seserahan-photos', 'seserahan-photos', false)
on conflict (id) do nothing;

drop policy if exists "staf foto select" on storage.objects;
create policy "staf foto select" on storage.objects
  for select to authenticated using (bucket_id = 'seserahan-photos' and public.is_staff());
drop policy if exists "staf foto insert" on storage.objects;
create policy "staf foto insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'seserahan-photos' and public.is_staff());
drop policy if exists "staf foto update" on storage.objects;
create policy "staf foto update" on storage.objects
  for update to authenticated using (bucket_id = 'seserahan-photos' and public.is_staff());
drop policy if exists "staf foto delete" on storage.objects;
create policy "staf foto delete" on storage.objects
  for delete to authenticated using (bucket_id = 'seserahan-photos' and public.is_staff());

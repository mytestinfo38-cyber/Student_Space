-- Student Space: schema, RLS and private Storage policies
-- Run in Supabase Dashboard > SQL Editor.

create table if not exists public.student_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  student_code text unique not null,
  full_name text not null,
  education_level text default 'ปวส.',
  department text,
  year_level text,
  email text,
  phone text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.student_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  file_name text not null,
  storage_path text not null unique,
  mime_type text,
  file_size bigint,
  document_category text default 'other',
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  description text,
  document_id uuid references public.student_documents(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.student_profiles enable row level security;
alter table public.student_documents enable row level security;
alter table public.activity_logs enable row level security;

grant select, insert, update, delete on public.student_profiles to authenticated;
grant select, insert, update, delete on public.student_documents to authenticated;
grant select, insert on public.activity_logs to authenticated;

-- Recreate policies so this file is safe to re-run.
drop policy if exists "read own profile or admin" on public.student_profiles;
drop policy if exists "insert own profile or admin" on public.student_profiles;
drop policy if exists "update own profile or admin" on public.student_profiles;
drop policy if exists "admin deletes profiles" on public.student_profiles;
create policy "read own profile or admin" on public.student_profiles
for select to authenticated
using (id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
create policy "insert own profile or admin" on public.student_profiles
for insert to authenticated
with check (id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
create policy "update own profile or admin" on public.student_profiles
for update to authenticated
using (id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
with check (id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
create policy "admin deletes profiles" on public.student_profiles
for delete to authenticated
using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "manage own documents or admin" on public.student_documents;
create policy "manage own documents or admin" on public.student_documents
for all to authenticated
using (owner_id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
with check (owner_id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "read own activity or admin" on public.activity_logs;
drop policy if exists "add own activity or admin" on public.activity_logs;
create policy "read own activity or admin" on public.activity_logs
for select to authenticated
using (owner_id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
create policy "add own activity or admin" on public.activity_logs
for insert to authenticated
with check (owner_id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- Create the bucket as PRIVATE and enforce the same 10 MB / MIME rules server-side.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'student-files', 'student-files', false, 10485760,
  array[
    'application/pdf', 'image/jpeg', 'image/png',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

-- Storage path: <auth.uid()>/<random-file-name>
drop policy if exists "student uploads into own folder" on storage.objects;
drop policy if exists "student reads own files" on storage.objects;
drop policy if exists "student deletes own files" on storage.objects;
drop policy if exists "student updates own files" on storage.objects;
drop policy if exists "student reads own files or admin" on storage.objects;
drop policy if exists "student deletes own files or admin" on storage.objects;
drop policy if exists "student updates own files or admin" on storage.objects;
create policy "student uploads into own folder" on storage.objects
for insert to authenticated
with check (bucket_id = 'student-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "student reads own files or admin" on storage.objects
for select to authenticated
using (
  bucket_id = 'student-files' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  )
);
create policy "student deletes own files or admin" on storage.objects
for delete to authenticated
using (
  bucket_id = 'student-files' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  )
);
create policy "student updates own files or admin" on storage.objects
for update to authenticated
using (
  bucket_id = 'student-files' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  )
)
with check (
  bucket_id = 'student-files' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  )
);

-- Admin status must only be assigned from a trusted Dashboard/backend workflow:
-- auth.users.app_metadata.role = 'admin'. Never trust user_metadata for authorization.

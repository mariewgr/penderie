-- Penderie : tables, règles d'accès et stockage des photos.
-- Chaque ligne appartient à un compte ; personne d'autre ne peut la lire ni la modifier.

do $$
declare t text;
begin
  foreach t in array array['items','outfits','plans','trips'] loop
    execute format($f$
      create table if not exists public.%1$I (
        user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
        id text not null check (length(id) between 1 and 64),
        data jsonb not null,
        updated_at timestamptz not null default now(),
        primary key (user_id, id)
      );
      alter table public.%1$I enable row level security;
      revoke all on public.%1$I from anon;
      grant select, insert, update, delete on public.%1$I to authenticated;
      drop policy if exists "a soi" on public.%1$I;
      create policy "a soi" on public.%1$I for all to authenticated
        using ((select auth.uid()) = user_id)
        with check ((select auth.uid()) = user_id);
    $f$, t);
  end loop;
end $$;

-- Photos : espace privé, un dossier par compte.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clothes', 'clothes', false, 5242880, array['image/png','image/webp','image/jpeg'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "photos a soi" on storage.objects;
create policy "photos a soi" on storage.objects for all to authenticated
  using (bucket_id = 'clothes' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'clothes' and (storage.foldername(name))[1] = (select auth.uid())::text);

# Connexion future à Supabase

1. Créer `src/storage/supabase.ts` implémentant `ProjectRepository`.
2. Remplacer l'export dans `src/storage/index.ts` (garder IndexedDB comme cache hors ligne).
3. Activer l'authentification, puis appliquer ce schéma :

```sql
create table projects (
  id text primary key,
  owner uuid not null default auth.uid() references auth.users,
  data jsonb not null,            -- objet Project (src/types.ts)
  updated_at timestamptz not null default now()
);
alter table projects enable row level security;
create policy "propriétaire" on projects
  for all using (owner = auth.uid()) with check (owner = auth.uid());

insert into storage.buckets (id, name, public) values ('audio', 'audio', false);
create policy "audio du propriétaire" on storage.objects
  for all using (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);
```

Ne placer que la clé publique `anon` dans le client, jamais la clé `service_role`.

-- MCP (Claude / Gemini / ChatGPT) OAuth istemcilirining hoquqini cheklesh: Dashboard > SQL Editor'da bir qétim ishlitiñ.
-- OAuth arqiliq bérilgen token'da "client_id" bar; ilovining öz (brauzér) oturumida yoq. Istemci bu token bilen
-- API'ge biwasite ulinalaydu, shunga cheklime MCP kodida emes, mushu yerde.
-- RESTRICTIVE politika "own rows" bilen AND qilinidu: yéngi hoquq bermeydu, peqet client_id bar token'larni tosidu.
-- Brauzérda client_id = null, shert hemishe true: upsert (insert + update) we öchürüsh burunqidek ishleydu.

-- notes: oqush, qoshush, özgertish ochuq (arshiv = update); menggülük öchürüsh yoq
drop policy if exists "oauth clients: no delete" on public.notes;
create policy "oauth clients: no delete" on public.notes as restrictive for delete
  using (((select auth.jwt()) ->> 'client_id') is null);

-- workspaces, schedule, reminder_settings: peqet oqush (reminder_settings.tz MCP'ge kérek)
do $$
declare
  tbl text;
begin
  foreach tbl in array array['workspaces', 'schedule_people', 'schedule_lessons', 'reminder_settings'] loop
    execute format('drop policy if exists "oauth clients: no insert" on public.%I', tbl);
    execute format('drop policy if exists "oauth clients: no update" on public.%I', tbl);
    execute format('drop policy if exists "oauth clients: no delete" on public.%I', tbl);
    execute format($p$create policy "oauth clients: no insert" on public.%I as restrictive for insert
      with check (((select auth.jwt()) ->> 'client_id') is null)$p$, tbl);
    execute format($p$create policy "oauth clients: no update" on public.%I as restrictive for update
      using (((select auth.jwt()) ->> 'client_id') is null)
      with check (((select auth.jwt()) ->> 'client_id') is null)$p$, tbl);
    execute format($p$create policy "oauth clients: no delete" on public.%I as restrictive for delete
      using (((select auth.jwt()) ->> 'client_id') is null)$p$, tbl);
  end loop;
end
$$;

-- push_subscriptions: héchqandaq ruxset yoq (qurulma achquchliri)
drop policy if exists "oauth clients: no access" on public.push_subscriptions;
create policy "oauth clients: no access" on public.push_subscriptions as restrictive for all
  using (((select auth.jwt()) ->> 'client_id') is null)
  with check (((select auth.jwt()) ->> 'client_id') is null);

-- Storage: attachments'ta oqush we yéngi höjjet qoshush ochuq; üstige yézish we öchürüsh yoq.
-- bucket_id sherti: bashqa bucket'lar bu politikining tesirige uchrimaydu.
drop policy if exists "attachments oauth clients: no update" on storage.objects;
create policy "attachments oauth clients: no update" on storage.objects as restrictive for update
  using (bucket_id is distinct from 'attachments' or ((select auth.jwt()) ->> 'client_id') is null)
  with check (bucket_id is distinct from 'attachments' or ((select auth.jwt()) ->> 'client_id') is null);
drop policy if exists "attachments oauth clients: no delete" on storage.objects;
create policy "attachments oauth clients: no delete" on storage.objects as restrictive for delete
  using (bucket_id is distinct from 'attachments' or ((select auth.jwt()) ->> 'client_id') is null);

-- reminder_log, note_reminder_log: politikisi yoq, istemcilerge eslidinla taqaq.
-- email_exists() (0007): anon'ghimu ochuq (kirish ékrani üchün), OAuth istemcisi artuq hoquq almaydu; özgertilmidi.

-- Bucket cheklimisi: html qatarliq tiplar qobul qilinmaydu (fayl saytning öz adrésida échilidu), eng chong 20 MB.
update storage.buckets
set allowed_mime_types = array['image/*', 'application/pdf'], file_size_limit = 20971520
where id = 'attachments';

-- Tarix: AI ilova notni özgertishtin burunqi hali saqlinidu (öchürelmeydu, lékin mezmunni boshitiwételeydu).
-- 30 kündin kona nusxilar shu not qayta özgergende tazilinidu; not menggülük öchürülse tarixmu öchidu.
-- Eslige keltürüsh hazirche SQL Editor arqiliq: select * from notes_history where note_id = '…' order by saved_at;
create table if not exists public.notes_history (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users on delete cascade,
  note_id   text not null,
  client_id text not null,
  saved_at  timestamptz not null default now(),
  note      jsonb not null
);
create index if not exists notes_history_note_idx on public.notes_history (user_id, note_id, saved_at);
alter table public.notes_history enable row level security;
-- Peqet igisi, peqet brauzér oturumidin oquydu. Yézish politikisi YOQ: uni trigger (security definer) qilidu.
drop policy if exists "own rows, browser only" on public.notes_history;
create policy "own rows, browser only" on public.notes_history for select
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

create or replace function public.notes_keep_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  client text := auth.jwt() ->> 'client_id';
begin
  if tg_op = 'DELETE' then
    delete from public.notes_history where user_id = old.user_id and note_id = old.id;
    return old;
  end if;
  if client is null then
    return new;
  end if;
  if new.id is distinct from old.id then
    raise exception 'note id cannot be changed';
  end if;
  insert into public.notes_history (user_id, note_id, client_id, note) values (old.user_id, old.id, client, to_jsonb(old));
  delete from public.notes_history
  where user_id = old.user_id and note_id = old.id and saved_at < now() - interval '30 days';
  return new;
end
$$;
revoke all on function public.notes_keep_history() from public;

drop trigger if exists notes_keep_history on public.notes;
create trigger notes_keep_history before update or delete on public.notes
  for each row execute function public.notes_keep_history();

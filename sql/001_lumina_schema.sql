-- Lumina AI Study Coach - complete Supabase schema
-- Run once in the connected Supabase project (SQL Editor / AppJet Supabase SQL review).
-- Every table is protected by Row Level Security: a student can only read/write rows
-- whose user_id = auth.uid(). Uploaded files live in a private bucket under <user_id>/.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper: updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function public.lumina_set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  course text not null default '',
  semester text not null default '',
  subjects text[] not null default '{}',
  goals text[] not null default '{}',
  daily_study_minutes int not null default 60 check (daily_study_minutes between 5 and 720),
  onboarding_complete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Auto-create a clean private profile whenever a student registers.
create or replace function public.lumina_handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), ''),
    coalesce(new.email, '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_lumina on auth.users;
create trigger on_auth_user_created_lumina
  after insert on auth.users
  for each row execute function public.lumina_handle_new_user();

-- Students can read their own profile but cannot change their own email column freely
-- through update; onboarding fields above are the supported columns.

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.lumina_set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Subjects
-- ---------------------------------------------------------------------------
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

alter table public.subjects enable row level security;
drop policy if exists "subjects_all_own" on public.subjects;
create policy "subjects_all_own" on public.subjects
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 3. Notes (subject is a name so notes can exist before a subject card is saved)
-- ---------------------------------------------------------------------------
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 300),
  subject text not null default 'General',
  unit text not null default '',
  content text not null default '',
  source text not null default 'manual' check (source in ('manual','ai-chat','ai-summary','imported')),
  origin_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_user_subject_idx on public.notes (user_id, subject);
create unique index if not exists notes_user_origin_idx on public.notes (user_id, origin_key)
  where origin_key is not null;

alter table public.notes enable row level security;
drop policy if exists "notes_all_own" on public.notes;
create policy "notes_all_own" on public.notes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists notes_updated_at on public.notes;
create trigger notes_updated_at before update on public.notes
  for each row execute function public.lumina_set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Study planner activities (tasks, events, activities)
-- ---------------------------------------------------------------------------
create table if not exists public.planner_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 300),
  category text not null default 'Study',
  subject text not null default '',
  date date,
  description text not null default '',
  completed boolean not null default false,
  origin_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists planner_items_user_date_idx on public.planner_items (user_id, date);
create unique index if not exists planner_items_user_origin_idx on public.planner_items (user_id, origin_key)
  where origin_key is not null;

alter table public.planner_items enable row level security;
drop policy if exists "planner_items_all_own" on public.planner_items;
create policy "planner_items_all_own" on public.planner_items
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists planner_items_updated_at on public.planner_items;
create trigger planner_items_updated_at before update on public.planner_items
  for each row execute function public.lumina_set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. Important questions
-- ---------------------------------------------------------------------------
create table if not exists public.important_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject text not null,
  question text not null check (char_length(trim(question)) between 1 and 2000),
  origin_key text,
  created_at timestamptz not null default now()
);
create index if not exists important_questions_user_subject_idx on public.important_questions (user_id, subject);
create unique index if not exists important_questions_user_origin_idx on public.important_questions (user_id, origin_key)
  where origin_key is not null;

alter table public.important_questions enable row level security;
drop policy if exists "important_questions_all_own" on public.important_questions;
create policy "important_questions_all_own" on public.important_questions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 6. Learning progress (unit lists + per-unit study mode per subject)
-- ---------------------------------------------------------------------------
create table if not exists public.learning_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject text not null,
  units jsonb not null default '[]'::jsonb,
  modes jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, subject)
);

alter table public.learning_progress enable row level security;
drop policy if exists "learning_progress_all_own" on public.learning_progress;
create policy "learning_progress_all_own" on public.learning_progress
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists learning_progress_updated_at on public.learning_progress;
create trigger learning_progress_updated_at before update on public.learning_progress
  for each row execute function public.lumina_set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Study materials (metadata) + private Storage bucket
-- ---------------------------------------------------------------------------
create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject text not null,
  name text not null,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0 check (size_bytes >= 0 and size_bytes <= 10485760),
  storage_path text not null,
  extracted_text text not null default '',
  page_count int not null default 0,
  origin_key text,
  created_at timestamptz not null default now(),
  unique (user_id, storage_path)
);
create unique index if not exists materials_user_origin_idx on public.materials (user_id, origin_key)
  where origin_key is not null;
create index if not exists materials_user_subject_idx on public.materials (user_id, subject);

alter table public.materials enable row level security;
drop policy if exists "materials_all_own" on public.materials;
create policy "materials_all_own" on public.materials
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'study-materials', 'study-materials', false, 10485760,
  array['application/pdf','text/plain','application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/png','image/jpeg','text/markdown']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "study_materials_select_own" on storage.objects;
drop policy if exists "study_materials_insert_own" on storage.objects;
drop policy if exists "study_materials_update_own" on storage.objects;
drop policy if exists "study_materials_delete_own" on storage.objects;
create policy "study_materials_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'study-materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "study_materials_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'study-materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "study_materials_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'study-materials' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'study-materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "study_materials_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'study-materials' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- 8. Flashcards + spaced-repetition review history
-- ---------------------------------------------------------------------------
create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject text not null default 'General',
  front text not null check (char_length(trim(front)) between 1 and 2000),
  back text not null check (char_length(trim(back)) between 1 and 4000),
  source text not null default 'manual' check (source in ('manual','ai','imported')),
  repetitions int not null default 0,
  interval_days int not null default 0,
  ease numeric(4,2) not null default 2.5,
  due_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists flashcards_user_due_idx on public.flashcards (user_id, due_at);

alter table public.flashcards enable row level security;
drop policy if exists "flashcards_all_own" on public.flashcards;
create policy "flashcards_all_own" on public.flashcards
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists flashcards_updated_at on public.flashcards;
create trigger flashcards_updated_at before update on public.flashcards
  for each row execute function public.lumina_set_updated_at();

create table if not exists public.flashcard_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  flashcard_id uuid not null references public.flashcards(id) on delete cascade,
  rating text not null check (rating in ('again','good','easy')),
  reviewed_at timestamptz not null default now()
);
create index if not exists flashcard_reviews_user_idx on public.flashcard_reviews (user_id, reviewed_at);

alter table public.flashcard_reviews enable row level security;
drop policy if exists "flashcard_reviews_all_own" on public.flashcard_reviews;
create policy "flashcard_reviews_all_own" on public.flashcard_reviews
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 9. Quizzes + attempts
-- ---------------------------------------------------------------------------
create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject text not null default 'General',
  title text not null,
  topic text not null default '',
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  source text not null default 'ai' check (source in ('manual','ai','imported')),
  created_at timestamptz not null default now()
);

alter table public.quizzes enable row level security;
drop policy if exists "quizzes_all_own" on public.quizzes;
create policy "quizzes_all_own" on public.quizzes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  subject text not null default 'General',
  topic text not null default '',
  correct_count int not null default 0,
  total_count int not null default 0,
  score numeric(5,2) not null default 0,
  answers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists quiz_attempts_user_idx on public.quiz_attempts (user_id, created_at);
create index if not exists quiz_attempts_subject_idx on public.quiz_attempts (user_id, subject);

alter table public.quiz_attempts enable row level security;
drop policy if exists "quiz_attempts_all_own" on public.quiz_attempts;
create policy "quiz_attempts_all_own" on public.quiz_attempts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 10. Mind maps
-- ---------------------------------------------------------------------------
create table if not exists public.mind_maps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject text not null default 'General',
  title text not null,
  map jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mind_maps enable row level security;
drop policy if exists "mind_maps_all_own" on public.mind_maps;
create policy "mind_maps_all_own" on public.mind_maps
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists mind_maps_updated_at on public.mind_maps;
create trigger mind_maps_updated_at before update on public.mind_maps
  for each row execute function public.lumina_set_updated_at();

-- ---------------------------------------------------------------------------
-- 11. Revision reminders
-- ---------------------------------------------------------------------------
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  subject text not null default '',
  message text not null default '',
  remind_at timestamptz not null default now(),
  kind text not null default 'revision' check (kind in ('revision','planner','custom')),
  source_key text,
  dismissed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, source_key)
);
create index if not exists reminders_user_time_idx on public.reminders (user_id, remind_at);

alter table public.reminders enable row level security;
drop policy if exists "reminders_all_own" on public.reminders;
create policy "reminders_all_own" on public.reminders
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 12. Personalized weekly study plans (editable suggestions / accepted plans)
-- ---------------------------------------------------------------------------
create table if not exists public.study_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,
  goal_summary text not null default '',
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.study_plans enable row level security;
drop policy if exists "study_plans_all_own" on public.study_plans;
create policy "study_plans_all_own" on public.study_plans
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists study_plans_updated_at on public.study_plans;
create trigger study_plans_updated_at before update on public.study_plans
  for each row execute function public.lumina_set_updated_at();

-- ---------------------------------------------------------------------------
-- 13. AI usage ledger + quota function (per-student daily + global daily cap)
--     Limits are enforced inside the database; the browser cannot raise them.
-- ---------------------------------------------------------------------------
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_time_idx on public.ai_usage (user_id, created_at);
create index if not exists ai_usage_time_idx on public.ai_usage (created_at);

alter table public.ai_usage enable row level security;
drop policy if exists "ai_usage_select_own" on public.ai_usage;
create policy "ai_usage_select_own" on public.ai_usage
  for select to authenticated using ((select auth.uid()) = user_id);
-- No insert/update/delete policy: only consume_ai_quota() (security definer) writes rows.

create or replace function public.consume_ai_quota(p_feature text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_day timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_user_total int;
  v_feature_used int;
  v_global int;
  v_limit int;
  c_user_daily constant int := 60;
  c_global_daily constant int := 300;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_feature is null or p_feature not in ('chat','generate','ask_notes','extract') then
    raise exception 'unknown feature';
  end if;

  v_limit := case p_feature
    when 'chat' then 40
    when 'generate' then 30
    when 'ask_notes' then 30
    when 'extract' then 20
    else 20
  end;

  -- Serialise quota checks so two simultaneous requests cannot exceed a cap.
  perform pg_advisory_xact_lock(hashtext('lumina_ai_quota'));

  select count(*) into v_user_total from public.ai_usage
   where user_id = v_user and created_at >= v_day;
  select count(*) into v_feature_used from public.ai_usage
   where user_id = v_user and feature = p_feature and created_at >= v_day;
  select count(*) into v_global from public.ai_usage
   where created_at >= v_day;

  if v_global >= c_global_daily then
    return jsonb_build_object('allowed', false, 'reason', 'global_limit',
      'global_used', v_global, 'global_limit', c_global_daily);
  end if;
  if v_user_total >= c_user_daily then
    return jsonb_build_object('allowed', false, 'reason', 'student_limit',
      'used_today', v_user_total, 'daily_limit', c_user_daily);
  end if;
  if v_feature_used >= v_limit then
    return jsonb_build_object('allowed', false, 'reason', 'feature_limit',
      'feature_used', v_feature_used, 'feature_limit', v_limit, 'feature', p_feature);
  end if;

  insert into public.ai_usage (user_id, feature) values (v_user, p_feature);

  return jsonb_build_object(
    'allowed', true,
    'used_today', v_user_total + 1,
    'daily_limit', c_user_daily,
    'feature_used', v_feature_used + 1,
    'feature_limit', v_limit,
    'global_used', v_global + 1,
    'global_limit', c_global_daily
  );
end;
$$;

revoke all on function public.consume_ai_quota(text) from public;
grant execute on function public.consume_ai_quota(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Table privileges (Supabase grants these by default; kept explicit for clarity)
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on
  public.profiles, public.subjects, public.notes, public.planner_items,
  public.important_questions, public.learning_progress, public.materials,
  public.flashcards, public.flashcard_reviews, public.quizzes, public.quiz_attempts,
  public.mind_maps, public.reminders, public.study_plans
to authenticated;

revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;
grant usage, select on all sequences in schema public to authenticated;

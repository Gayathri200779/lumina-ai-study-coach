-- Verification queries for the Supabase SQL editor after 001_lumina_schema.sql.
-- 1. Confirm every table has Row Level Security enabled.
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles','subjects','notes','planner_items','important_questions',
    'learning_progress','materials','flashcards','flashcard_reviews','quizzes',
    'quiz_attempts','mind_maps','reminders','study_plans','ai_usage')
order by 1;

-- 2. Every user table must have policies; ai_usage should have only a select policy.
select tablename, policyname, cmd
from pg_policies
where schemaname = 'public' and tablename in ('profiles','subjects','notes','planner_items',
    'important_questions','learning_progress','materials','flashcards','flashcard_reviews',
    'quizzes','quiz_attempts','mind_maps','reminders','study_plans','ai_usage')
order by tablename, policyname;

-- 3. Private storage bucket policies.
select policyname, cmd from pg_policies
where schemaname = 'storage' and tablename = 'objects' and policyname like 'study_materials_%'
order by policyname;

-- 4. Bucket must be private.
select id, public, file_size_limit from storage.buckets where id = 'study-materials';

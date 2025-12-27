-- Migration to fix token usage deletion behavior
-- We want to keep token usage records even if the project is deleted.
-- Originally, the foreign key had ON DELETE CASCADE. We want ON DELETE SET NULL.

BEGIN;

-- 1. Drop the existing foreign key constraint
-- Note: Supabase/Postgres usually names these automatically as {table}_{column}_fkey
ALTER TABLE public.token_usage
DROP CONSTRAINT IF EXISTS token_usage_project_id_fkey;

-- 2. Add the new constraint with ON DELETE SET NULL
ALTER TABLE public.token_usage
ADD CONSTRAINT token_usage_project_id_fkey
FOREIGN KEY (project_id)
REFERENCES public.projects(id)
ON DELETE SET NULL;

COMMIT;

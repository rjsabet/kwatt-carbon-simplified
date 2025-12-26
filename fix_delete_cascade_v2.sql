-- Fix Delete Cascade V2 (Comprehensive)

-- You encountered an error with 'project_files' as well.
-- This script ensures BOTH 'messages' and 'project_files' will automatically delete
-- when the parent project is deleted.

DO $$
BEGIN
  -------------------------------------------------------------
  -- 1. Fix 'messages' table
  -------------------------------------------------------------
  ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_project_id_fkey;

  ALTER TABLE public.messages
  ADD CONSTRAINT messages_project_id_fkey
  FOREIGN KEY (project_id)
  REFERENCES public.projects(id)
  ON DELETE CASCADE;

  -------------------------------------------------------------
  -- 2. Fix 'project_files' table
  -------------------------------------------------------------
  -- Note: The standard name is usually 'project_files_project_id_fkey'
  -- We drop it and recreate it to be 100% sure it has CASCADE.
  ALTER TABLE public.project_files
  DROP CONSTRAINT IF EXISTS project_files_project_id_fkey;

  ALTER TABLE public.project_files
  ADD CONSTRAINT project_files_project_id_fkey
  FOREIGN KEY (project_id)
  REFERENCES public.projects(id)
  ON DELETE CASCADE;

  RAISE NOTICE 'Successfully applied ON DELETE CASCADE to both messages and project_files.';

END $$;

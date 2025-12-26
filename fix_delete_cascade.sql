-- Fix Delete Cascade SQL Script

-- The issue is that the 'messages' table references 'projects' but does not have "ON DELETE CASCADE".
-- So when you try to delete a project, the database blocks it to prevent orphaned messages.
-- This script drops the old constraint and adds a new one with CASCADE.

DO $$
BEGIN
  -- 1. Drop the existing foreign key constraint
  -- Note: The name 'messages_project_id_fkey' is standard for Supabase/Postgres, 
  -- but if it fails, you might need to check the exact name in the dashboard.
  -- We use "IF EXISTS" to be safe.
  ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_project_id_fkey;

  -- 2. Add the new foreign key with ON DELETE CASCADE
  ALTER TABLE public.messages
  ADD CONSTRAINT messages_project_id_fkey
  FOREIGN KEY (project_id)
  REFERENCES public.projects(id)
  ON DELETE CASCADE;

  RAISE NOTICE 'Successfully added ON DELETE CASCADE to messages table.';

END $$;

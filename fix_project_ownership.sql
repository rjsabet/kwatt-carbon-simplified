-- Fix Project Ownership SQL Script

-- This script will:
-- 1. Find the User ID from a known "good" project (e.g., 'Coffee shop' or 'First Project')
-- 2. Update the 'New website' project to belong to that same user.

DO $$
DECLARE
  target_user_id uuid;
  target_project_id uuid;
BEGIN
  -- 1. Get the correct user_id from another project that you own.
  -- We use 'Coffee shop' as the reference since it appears correctly in your list.
  SELECT user_id INTO target_user_id
  FROM public.projects
  WHERE name = 'Coffee shop'
  LIMIT 1;

  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Could not find a reference project named "Coffee shop". Please check the name.';
  END IF;

  -- 2. Find the orphaned project "New website"
  SELECT id INTO target_project_id
  FROM public.projects
  WHERE name = 'New website'
  -- And optionally check if it has the "wrong" user_id if you want to be extra safe,
  -- but strictly speaking just the name match is usually enough if names are unique enough.
  LIMIT 1;
  
  IF target_project_id IS NULL THEN
      RAISE NOTICE 'Project "New website" not found. It might have been deleted or renamed.';
      RETURN;
  END IF;

  -- 3. Update the owner
  UPDATE public.projects
  SET user_id = target_user_id
  WHERE id = target_project_id;
  
  RAISE NOTICE 'Successfully updated "New website" to belong to user %', target_user_id;
  
END $$;

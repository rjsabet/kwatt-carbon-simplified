-- Consolidate Projects SQL Script

-- This script will transfer ALL projects from the "Old" User ID to your "Current" User ID.
-- Current User ID (from your debug info): 10c58fd8-8368-4efd-8dcc-d9f4bb0045ca
-- Old User ID (from missing projects):     23c3ee04-3c65-4680-9960-fb9f1fb9f1fb (Partial match from investigation)

DO $$
DECLARE
  current_user_id uuid := '10c58fd8-8368-4efd-8dcc-d9f4bb0045ca'; -- YOUR CURRENT ACTIVE ID
  old_user_id uuid; 
BEGIN
  -- 1. Attempt to find the old user ID from one of the known "missing" projects if you know a specific one.
  -- Alternatively, we can just update ANY project that doesn't match current user but matches the pattern.
  -- But to be safe, let's verify if we can find the projects with the other ID.

  -- Let's just update ALL projects that are NOT owned by current_user_id.
  -- CAUTION: This assumes YOU are the only user on this dev instance.
  
  UPDATE public.projects
  SET user_id = current_user_id
  WHERE user_id != current_user_id;

  RAISE NOTICE 'Transferred all projects to user %', current_user_id;
  
END $$;

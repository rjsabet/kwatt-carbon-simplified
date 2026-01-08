-- Add origin_url column to store where the OAuth request came from
-- This allows the callback to redirect back to the correct environment (localhost vs production)

ALTER TABLE supabase_oauth_states
ADD COLUMN IF NOT EXISTS origin_url TEXT;

COMMENT ON COLUMN supabase_oauth_states.origin_url IS 'The origin URL where the OAuth flow was initiated from, used for redirect after callback';

-- Supabase OAuth States Table
-- Stores temporary OAuth state and tokens during the authorization flow

CREATE TABLE IF NOT EXISTS supabase_oauth_states (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    state TEXT NOT NULL UNIQUE,
    access_token TEXT,
    refresh_token TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

-- Index for state lookup (used during OAuth callback)
CREATE INDEX IF NOT EXISTS idx_oauth_states_state ON supabase_oauth_states(state);

-- Index for user lookup (used when fetching projects)
CREATE INDEX IF NOT EXISTS idx_oauth_states_user_id ON supabase_oauth_states(user_id);

-- Index for cleanup of old states
CREATE INDEX IF NOT EXISTS idx_oauth_states_created ON supabase_oauth_states(created_at);

-- Enable RLS
ALTER TABLE supabase_oauth_states ENABLE ROW LEVEL SECURITY;

-- Users can only view their own OAuth states
CREATE POLICY "Users can view own oauth states" ON supabase_oauth_states
    FOR SELECT USING (auth.uid() = user_id);

-- Service role can manage all OAuth states (for edge functions)
CREATE POLICY "Service role manages oauth states" ON supabase_oauth_states
    FOR ALL USING (auth.role() = 'service_role');

-- Function to clean up expired OAuth states (older than 1 hour without completion)
CREATE OR REPLACE FUNCTION cleanup_expired_oauth_states()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    DELETE FROM supabase_oauth_states
    WHERE completed_at IS NULL
    AND created_at < NOW() - INTERVAL '1 hour';
END;
$$;

-- Comment for documentation
COMMENT ON TABLE supabase_oauth_states IS 'Temporary storage for OAuth state tokens and access tokens during the Supabase connection flow';

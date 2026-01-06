-- Deployment rate limiting table
CREATE TABLE IF NOT EXISTS deployment_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id),
    action TEXT NOT NULL CHECK (action IN ('init_hosting', 'build', 'finalize')),
    status TEXT DEFAULT 'started' CHECK (status IN ('started', 'success', 'failed', 'rate_limited')),
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE deployment_logs ENABLE ROW LEVEL SECURITY;

-- Users can view their own deployment logs
CREATE POLICY "Users can view own deployment logs" ON deployment_logs
    FOR SELECT USING (auth.uid() = user_id);

-- Service role can manage all deployment logs (for edge functions)
CREATE POLICY "Service role can manage deployment logs" ON deployment_logs
    FOR ALL USING (auth.role() = 'service_role');

-- Index for rate limiting queries (fast lookup by user and date)
CREATE INDEX IF NOT EXISTS idx_deployment_logs_user_day
    ON deployment_logs (user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_deployment_logs_project
    ON deployment_logs (project_id, created_at);

-- Add Supabase connection fields to projects table
ALTER TABLE projects
ADD COLUMN IF NOT EXISTS supabase_project_url TEXT,
ADD COLUMN IF NOT EXISTS supabase_anon_key TEXT,
ADD COLUMN IF NOT EXISTS supabase_connected_at TIMESTAMPTZ;

-- Add daily deploy limit to plan_limits table
ALTER TABLE plan_limits
ADD COLUMN IF NOT EXISTS daily_deploy_limit INTEGER DEFAULT 0;

-- Update plan limits with deploy rates
UPDATE plan_limits SET daily_deploy_limit = 0 WHERE plan = 'preview';
UPDATE plan_limits SET daily_deploy_limit = 0 WHERE plan = 'basic';
UPDATE plan_limits SET daily_deploy_limit = 3 WHERE plan = 'pro';

-- Function to count daily deployments for a user (rolling 24-hour window)
CREATE OR REPLACE FUNCTION get_daily_deployment_count(p_user_id UUID)
RETURNS INTEGER AS $$
    SELECT COUNT(*)::integer
    FROM deployment_logs
    WHERE user_id = p_user_id
      AND action = 'init_hosting'
      AND status IN ('started', 'success')
      AND created_at >= NOW() - INTERVAL '24 hours';
$$ LANGUAGE sql STABLE SECURITY DEFINER;

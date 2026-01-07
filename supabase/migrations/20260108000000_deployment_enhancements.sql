-- Deployment Enhancement Migration
-- Adds: packaging step support, live project stats, undeploy functionality,
-- deploy changes tracking, and enhanced rate limiting

-- 1. Add new columns to projects table
ALTER TABLE projects
ADD COLUMN IF NOT EXISTS has_pending_changes BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS deployed_at TIMESTAMPTZ;

-- 2. Add 'undeploying' status to deployment_status_enum
DO $$ BEGIN
    ALTER TYPE deployment_status_enum ADD VALUE IF NOT EXISTS 'undeploying';
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 3. Update deployment_logs action constraint to include new actions
-- First drop the existing constraint, then recreate with new values
ALTER TABLE deployment_logs DROP CONSTRAINT IF EXISTS deployment_logs_action_check;
ALTER TABLE deployment_logs
ADD CONSTRAINT deployment_logs_action_check
CHECK (action IN ('init_hosting', 'build', 'finalize', 'undeploy', 'update_deploy'));

-- 4. Hourly deployment count for burst rate limiting (3 in 1 hour = 24hr lockout)
CREATE OR REPLACE FUNCTION get_hourly_deployment_count(p_user_id UUID)
RETURNS INTEGER AS $$
    SELECT COUNT(*)::integer
    FROM deployment_logs
    WHERE user_id = p_user_id
      AND action = 'init_hosting'
      AND status IN ('started', 'success')
      AND created_at >= NOW() - INTERVAL '1 hour';
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 5. Check for live projects (Pro users limited to 1 live project)
CREATE OR REPLACE FUNCTION get_live_project_count(p_user_id UUID)
RETURNS INTEGER AS $$
    SELECT COUNT(*)::integer
    FROM projects
    WHERE user_id = p_user_id
      AND deployment_status = 'live';
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 6. Get live project name for error message
CREATE OR REPLACE FUNCTION get_live_project_name(p_user_id UUID)
RETURNS TEXT AS $$
    SELECT name
    FROM projects
    WHERE user_id = p_user_id
      AND deployment_status = 'live'
    LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 7. Index for pending changes queries (for dashboard shimmer display)
CREATE INDEX IF NOT EXISTS idx_projects_pending_changes
    ON projects (user_id, deployment_status, has_pending_changes)
    WHERE has_pending_changes = TRUE;

-- 8. Index for live project lookups
CREATE INDEX IF NOT EXISTS idx_projects_live_status
    ON projects (user_id, deployment_status)
    WHERE deployment_status = 'live';

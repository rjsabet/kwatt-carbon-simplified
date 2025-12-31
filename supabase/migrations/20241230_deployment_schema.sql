-- Migration for Deployment Onboarding Flow

-- Create ENUM type for deployment status
DO $$ BEGIN
    CREATE TYPE deployment_status_enum AS ENUM ('idle', 'provisioning', 'action_required', 'validating', 'live', 'failed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

ALTER TABLE projects
ADD COLUMN IF NOT EXISTS custom_domain text,
ADD COLUMN IF NOT EXISTS deployment_status deployment_status_enum DEFAULT 'idle',
ADD COLUMN IF NOT EXISTS aws_resources jsonb DEFAULT '{}'::jsonb,
ADD COLUMN IF NOT EXISTS ssl_validation_record jsonb DEFAULT '{}'::jsonb,
ADD COLUMN IF NOT EXISTS nameservers jsonb DEFAULT '[]'::jsonb;

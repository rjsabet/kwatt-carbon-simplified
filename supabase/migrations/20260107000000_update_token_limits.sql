-- Migration: Update token limits and add resets_monthly column
-- Preview: 70,000 tokens (lifetime, never resets)
-- Basic: 1,000,000 tokens (monthly)
-- Pro: 3,000,000 tokens (monthly)

-- Add resets_monthly column to plan_limits
ALTER TABLE public.plan_limits ADD COLUMN IF NOT EXISTS resets_monthly boolean DEFAULT true;

-- Update plan configurations
UPDATE public.plan_limits SET monthly_tokens = 70000, resets_monthly = false WHERE plan = 'preview';
UPDATE public.plan_limits SET monthly_tokens = 1000000, resets_monthly = true WHERE plan = 'basic';
UPDATE public.plan_limits SET monthly_tokens = 3000000, resets_monthly = true WHERE plan = 'pro';

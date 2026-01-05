-- Create subscriptions table for user plan management
create table if not exists public.subscriptions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users not null unique,
  plan text not null default 'preview' check (plan in ('preview', 'basic', 'pro')),
  stripe_customer_id text,
  stripe_subscription_id text,
  status text default 'active' check (status in ('active', 'canceled', 'past_due', 'trialing', 'incomplete')),
  current_period_start timestamp with time zone default timezone('utc'::text, now()),
  current_period_end timestamp with time zone default timezone('utc'::text, now() + interval '30 days'),
  cancel_at_period_end boolean default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Create plan_limits reference table
create table if not exists public.plan_limits (
  plan text primary key check (plan in ('preview', 'basic', 'pro')),
  max_projects integer not null,
  monthly_tokens integer not null,
  can_deploy_download boolean default false,
  can_deploy_domain boolean default false,
  display_name text not null,
  price_cents integer default 0
);

-- Insert plan configurations
insert into public.plan_limits (plan, max_projects, monthly_tokens, can_deploy_download, can_deploy_domain, display_name, price_cents) values
  ('preview', 1, 30000, false, false, 'Preview', 0),
  ('basic', 1, 120000, true, false, 'Basic', 799),
  ('pro', 5, 3000000, true, true, 'Pro', 1599)
on conflict (plan) do update set
  max_projects = excluded.max_projects,
  monthly_tokens = excluded.monthly_tokens,
  can_deploy_download = excluded.can_deploy_download,
  can_deploy_domain = excluded.can_deploy_domain,
  display_name = excluded.display_name,
  price_cents = excluded.price_cents;

-- Enable RLS
alter table public.subscriptions enable row level security;
alter table public.plan_limits enable row level security;

-- Subscriptions policies: Users can only view their own subscription
create policy "Users can view own subscription"
  on public.subscriptions for select
  using (auth.uid() = user_id);

-- Service role can manage all subscriptions (for webhooks)
create policy "Service role can manage subscriptions"
  on public.subscriptions for all
  using (auth.role() = 'service_role');

-- Allow users to insert their own subscription (for initial signup)
create policy "Users can insert own subscription"
  on public.subscriptions for insert
  with check (auth.uid() = user_id);

-- Plan limits readable by all authenticated users
create policy "Authenticated users can view plan limits"
  on public.plan_limits for select
  using (auth.role() = 'authenticated');

-- Create indexes
create index if not exists idx_subscriptions_user on public.subscriptions(user_id);
create index if not exists idx_subscriptions_stripe_customer on public.subscriptions(stripe_customer_id);
create index if not exists idx_subscriptions_stripe_subscription on public.subscriptions(stripe_subscription_id);

-- Function to get monthly token usage for current billing period
create or replace function get_monthly_token_usage(p_user_id uuid, p_period_start timestamp with time zone)
returns integer as $$
  select coalesce(sum(input_tokens + output_tokens), 0)::integer
  from public.token_usage
  where user_id = p_user_id
    and created_at >= p_period_start;
$$ language sql stable security definer;

-- Function to update updated_at timestamp
create or replace function update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$$ language plpgsql;

-- Trigger for updated_at
create trigger update_subscriptions_updated_at
  before update on public.subscriptions
  for each row
  execute function update_updated_at_column();

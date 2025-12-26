-- Create Token Usage Table
create table if not exists public.token_usage (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users not null,
  project_id uuid references public.projects on delete cascade,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  model text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Enable Row Level Security
alter table public.token_usage enable row level security;

-- Drop existing policies if they exist (for idempotency)
drop policy if exists "Users can view own token usage" on public.token_usage;
drop policy if exists "Users can insert own token usage" on public.token_usage;

-- Policy: Users can view own usage
create policy "Users can view own token usage" on public.token_usage
  for select using (user_id = auth.uid());

-- Policy: Users can insert own usage
create policy "Users can insert own token usage" on public.token_usage
  for insert with check (user_id = auth.uid());

-- Create index for fast aggregation queries (if not exists)
create index if not exists idx_token_usage_user on public.token_usage(user_id);
create index if not exists idx_token_usage_project on public.token_usage(project_id);

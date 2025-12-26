-- Create Messages Table
create table if not exists public.messages (
  id uuid default gen_random_uuid() primary key,
  project_id uuid references public.projects not null,
  role text not null, -- 'user' or 'assistant' or 'system'
  content text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Enable RLS
alter table public.messages enable row level security;

-- Policies (Drop first to avoid conflicts if they exist)
drop policy if exists "Users can view own project messages" on public.messages;
create policy "Users can view own project messages" on public.messages
  for select using (
    exists ( select 1 from public.projects where id = messages.project_id and user_id = auth.uid() )
  );

drop policy if exists "Users can insert own project messages" on public.messages;
create policy "Users can insert own project messages" on public.messages
  for insert with check (
    exists ( select 1 from public.projects where id = messages.project_id and user_id = auth.uid() )
  );

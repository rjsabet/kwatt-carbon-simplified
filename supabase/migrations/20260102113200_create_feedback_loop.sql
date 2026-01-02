-- Create feedback_loop table
create table if not exists public.feedback_loop (
    id uuid default gen_random_uuid() primary key,
    project_id uuid references public.projects(id) on delete cascade,
    message_id uuid references public.messages(id) on delete cascade, -- Optional link to specific message
    rating text check (rating in ('up', 'down')), -- 'up' or 'down'
    reason text,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- RLS Policies
alter table public.feedback_loop enable row level security;

-- Allow users to insert their own feedback (or anyone for now if anonymous, but assuming auth)
create policy "Users can insert feedback"
    on public.feedback_loop for insert
    with check (true);

-- Allow users to view their project's feedback
create policy "Users can view feedback for their projects"
    on public.feedback_loop for select
    using (
        project_id in (
            select id from public.projects where user_id = auth.uid()
        )
    );

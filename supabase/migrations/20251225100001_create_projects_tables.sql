-- Create Projects Table (if not exists)
create table if not exists public.projects (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users not null,
  name text not null,
  type text default 'web',
  status text default 'draft',
  deployed_url text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Create Project Files Table (if not exists)
create table if not exists public.project_files (
  id uuid default gen_random_uuid() primary key,
  project_id uuid references public.projects on delete cascade not null,
  path text not null,
  content text not null,
  version integer default 1,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique(project_id, path, version)
);

-- Enable RLS on projects
alter table public.projects enable row level security;

-- Enable RLS on project_files
alter table public.project_files enable row level security;

-- Projects Policies
drop policy if exists "Users can view own projects" on public.projects;
create policy "Users can view own projects" on public.projects
  for select using (user_id = auth.uid());

drop policy if exists "Users can insert own projects" on public.projects;
create policy "Users can insert own projects" on public.projects
  for insert with check (user_id = auth.uid());

drop policy if exists "Users can update own projects" on public.projects;
create policy "Users can update own projects" on public.projects
  for update using (user_id = auth.uid());

drop policy if exists "Users can delete own projects" on public.projects;
create policy "Users can delete own projects" on public.projects
  for delete using (user_id = auth.uid());

-- Project Files Policies
drop policy if exists "Users can view own project files" on public.project_files;
create policy "Users can view own project files" on public.project_files
  for select using (
    exists (select 1 from public.projects where id = project_files.project_id and user_id = auth.uid())
  );

drop policy if exists "Users can insert own project files" on public.project_files;
create policy "Users can insert own project files" on public.project_files
  for insert with check (
    exists (select 1 from public.projects where id = project_files.project_id and user_id = auth.uid())
  );

drop policy if exists "Users can update own project files" on public.project_files;
create policy "Users can update own project files" on public.project_files
  for update using (
    exists (select 1 from public.projects where id = project_files.project_id and user_id = auth.uid())
  );

drop policy if exists "Users can delete own project files" on public.project_files;
create policy "Users can delete own project files" on public.project_files
  for delete using (
    exists (select 1 from public.projects where id = project_files.project_id and user_id = auth.uid())
  );

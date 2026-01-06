-- Add user info columns to subscriptions table
alter table public.subscriptions 
add column if not exists user_email text,
add column if not exists user_name text;

-- Update service role policy to allow updating these columns (implicitly covered by 'all' policy, but good to note)

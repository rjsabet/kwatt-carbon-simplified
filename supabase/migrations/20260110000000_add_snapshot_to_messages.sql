-- Add snapshot column to messages table for rollback functionality
-- Snapshots store the full project file state at the time of each user message

ALTER TABLE public.messages
ADD COLUMN IF NOT EXISTS snapshot jsonb;

-- Add delete policy for rollback functionality
DROP POLICY IF EXISTS "Users can delete own project messages" ON public.messages;
CREATE POLICY "Users can delete own project messages" ON public.messages
  FOR DELETE USING (
    EXISTS ( SELECT 1 FROM public.projects WHERE id = messages.project_id AND user_id = auth.uid() )
  );

-- Add index for faster lookups when restoring snapshots
CREATE INDEX IF NOT EXISTS idx_messages_project_created
ON public.messages(project_id, created_at);

COMMENT ON COLUMN public.messages.snapshot IS 'JSON snapshot of all project files at the time this message was sent. Used for rollback functionality.';

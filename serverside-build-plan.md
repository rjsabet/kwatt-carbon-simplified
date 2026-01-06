# Server-Side Build & Deployment Plan (GitHub Actions)

## Goal
Implement a secure, server-side build pipeline using GitHub Actions for Pro users. This replaces the client-side/raw-upload method with a robust CI/CD process that compiles React/Vite apps.

## Constraints & Security
*   **Pro Plan Only**: Only users on the Pro plan can deploy.
*   **Rate & Cost Control**: Limit: **3 deployments per day** per user.
*   **Source Storage**: Source code (text files) is stored in Supabase Storage (S3-compatible) for the build server to access. `node_modules` are NEVER stored.

## Architecture Flow
1.  **User** clicks "Deploy" in Editor.
2.  **Edge Function (`deploy`)** is called.
    *   **Check 1:** Is User Pro?
    *   **Check 2:** Have they exceeded 3 deploys today?
3.  **Source Upload**: Edge function zips/uploads the raw source files (from request or DB) to a private Supabase Storage bucket (`deploy-source`).
4.  **Trigger Build**: Edge function calls GitHub API (`repository_dispatch`) with the `projectId` and `sourceUrl`.
5.  **GitHub Action**:
    *   Downloads source.
    *   Runs `npm install` && `npm run build`.
    *   Uploads `dist/` to the public Hosting Bucket (AWS S3/CloudFront).
6.  **Completion**: Updates Deployment Status to "Live" in DB.

---

## User Review Required
> [!IMPORTANT]
> **GitHub Secrets**: You will need to add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (or a restricted S3 upload key), and `AWS_ACCESS_KEYS` to your GitHub Repository Secrets for the Action to work.

> [!WARNING]
> **Database Migration**: This requires creating a new table `deployment_logs` to track daily usage.

---

## Proposed Changes

### Database Setup

#### [NEW] `supabase/migrations/20240106_deployment_rate_limit.sql`
Create a table to track deployment frequency and enforce limits.

```sql
CREATE TABLE IF NOT EXISTS deployment_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id),
    status TEXT DEFAULT 'pending', -- pending, success, failed
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast counting
CREATE INDEX idx_deployment_logs_user_day 
ON deployment_logs (user_id, created_at);
```

### Edge Function Logic

#### [MODIFY] `supabase/functions/deploy/index.ts`
refactor the `init_hosting` action to:
1.  **Check Subscription**: Verify Pro plan (mock or DB check).
2.  **Check Rate Limit**: Count rows in `deployment_logs` for this user where `created_at > NOW() - INTERVAL '24 hours'`.
    *   If count >= 3, return `429 Too Many Requests`.
3.  **Upload Source**: Upload files to a `deployment-sources` bucket in Supabase Storage instead of the public hosting bucket.
4.  **Trigger GitHub Action**: Use `fetch('https://api.github.com/repos/OWNER/REPO/dispatches')`.

### GitHub Actions Workflow

#### [NEW] `github/workflows/deploy-user-project.yml`
This file doesn't go in the user's project, but in **YOUR** repo (the platform repo).
*   **Trigger**: `repository_dispatch` (event_type: `deploy_project`)
*   **Steps**:
    1.  Setup Node.
    2.  Download Source from Supabase Storage (using Payload URL).
    3.  `npm ci`.
    4.  `npm run build`.
    5.  Upload `dist` to AWS S3 (Hosting Bucket).
    6.  Call Supabase API to update Project Status to `live`.

### Frontend Updates

#### [MODIFY] `src/utils/deployment.js`
*   Update `initiateHosting` to handle `429` errors and pass them to the UI.

#### [MODIFY] `src/components/DeploymentModal.jsx`
*   Add error state handling for "Daily Deployment Limit Reached".
*   Update UI to show "Building..." state (since it's not instant anymore).

---

## Verification Plan

### Automated Tests
*   **Rate Limits**: Attempt 4 mock deployments in a row via `curl` to the edge function. Verify the 4th fails.
*   **Subscription**: Attempt deployment as a "basic" user. Verify rejection.

### Manual Verification
1.  **Deploy Flow**:
    *   Click Deploy on a Pro project.
    *   Check Supabase Storage: Confirm `deployment-sources/{id}.zip` exists.
    *   Check GitHub Actions: Confirm workflow triggered.
    *   Check Hosting: Confirm `dist` files appear in the destination S3 bucket.
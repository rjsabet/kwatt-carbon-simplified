
import { createClient } from 'jsr:@supabase/supabase-js@2'
import JSZip from 'npm:jszip'
import {
    S3Client,
    CreateBucketCommand,
    PutPublicAccessBlockCommand,
    PutBucketPolicyCommand,
    PutBucketWebsiteCommand,
    PutObjectCommand,
    DeleteBucketCommand,
    DeleteObjectsCommand,
    ListObjectsV2Command,
} from 'npm:@aws-sdk/client-s3'
import {
    CloudFrontClient,
    CreateDistributionCommand,
    DeleteDistributionCommand,
    GetDistributionCommand,
    UpdateDistributionCommand,
    CreateInvalidationCommand,
} from 'npm:@aws-sdk/client-cloudfront'
import {
    Route53Client,
    CreateHostedZoneCommand,
    ChangeResourceRecordSetsCommand,
    GetChangeCommand,
    DeleteHostedZoneCommand,
    ListResourceRecordSetsCommand,
    ListHostedZonesByNameCommand,
} from 'npm:@aws-sdk/client-route-53'
import {
    ACMClient,
    RequestCertificateCommand,
    DescribeCertificateCommand,
    DeleteCertificateCommand,
} from 'npm:@aws-sdk/client-acm'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Resend API URL
const RESEND_API_URL = 'https://api.resend.com/emails';

async function sendEmail(apiKey: string, to: string, subject: string, html: string) {
    if (!apiKey) {
        console.warn('RESEND_API_KEY is not set. Email not sent.');
        return;
    }
    await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            from: 'onboarding@resend.dev', // Default Resend testing domain or user's verified domain
            to: [to],
            subject: subject,
            html: html
        })
    });
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    try {
        const supabase = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_ANON_KEY') ?? '',
            { global: { headers: { Authorization: req.headers.get('Authorization')! } } }
        )

        // 1. Verify User
        const {
            data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
            throw new Error('Unauthorized')
        }

        const body = await req.json()
        const { action = 'init_hosting', projectId } = body

        // Setup AWS Clients
        const region = Deno.env.get('AWS_REGION') ?? 'us-east-1'
        const credentials = {
            accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID') ?? '',
            secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY') ?? '',
        }

        const s3 = new S3Client({ region, credentials })
        const cloudfront = new CloudFrontClient({ region, credentials })
        const route53 = new Route53Client({ region, credentials })
        const acm = new ACMClient({ region: 'us-east-1', credentials }) // Certificates must be in us-east-1 for CloudFront

        // Get rate limit status action
        if (action === 'get_rate_limit_status') {
            const supabaseAdmin = createClient(
                Deno.env.get('SUPABASE_URL') ?? '',
                Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
            );

            // Get subscription and plan limits
            const { data: subscription } = await supabaseAdmin
                .from('subscriptions')
                .select('plan')
                .eq('user_id', user.id)
                .single();

            const { data: planLimits } = await supabaseAdmin
                .from('plan_limits')
                .select('daily_deploy_limit')
                .eq('plan', subscription?.plan || 'preview')
                .single();

            // Get daily deployment count
            const { data: dailyCount } = await supabaseAdmin
                .rpc('get_daily_deployment_count', { p_user_id: user.id });

            // Get hourly deployment count
            const { data: hourlyCount } = await supabaseAdmin
                .rpc('get_hourly_deployment_count', { p_user_id: user.id });

            // Check if locked out (3+ deploys in last hour)
            const isLockedOut = hourlyCount >= 3;
            const lockoutEndsAt = isLockedOut
                ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
                : null;

            // Calculate midnight EDT for reset time
            const now = new Date();
            // Get tomorrow's date at midnight EDT (UTC-5 or UTC-4 depending on DST)
            const edtOffset = -5 * 60; // EDT is UTC-5 (we'll use standard time for simplicity)
            const utcMidnight = new Date(now);
            utcMidnight.setUTCHours(24 + 5, 0, 0, 0); // Midnight EDT = 5 AM UTC next day
            // If we're past midnight EDT today, set to tomorrow
            if (now.getTime() > utcMidnight.getTime() - 24 * 60 * 60 * 1000) {
                utcMidnight.setUTCDate(utcMidnight.getUTCDate());
            }

            return new Response(JSON.stringify({
                success: true,
                plan: subscription?.plan || 'preview',
                dailyLimit: planLimits?.daily_deploy_limit || 0,
                dailyUsed: dailyCount || 0,
                dailyRemaining: Math.max(0, (planLimits?.daily_deploy_limit || 0) - (dailyCount || 0)),
                hourlyUsed: hourlyCount || 0,
                hourlyLimit: 3,
                isLockedOut,
                lockoutEndsAt,
                resetAt: utcMidnight.toISOString() // Midnight EDT
            }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        if (action === 'init_hosting') {
            const { domain: rawDomain, plan, files, emailRecords } = body;
            if (!rawDomain) throw new Error("Domain is required");

            // Parse and normalize domain (strip protocol, www, trailing paths)
            let domain = rawDomain.trim().toLowerCase();
            domain = domain.replace(/^https?:\/\//, ''); // Strip protocol
            domain = domain.replace(/^www\./, '');       // Strip www
            domain = domain.split('/')[0];               // Remove paths

            // A. Create admin client for subscription and rate limit checks
            const supabaseAdmin = createClient(
                Deno.env.get('SUPABASE_URL') ?? '',
                Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
            );

            // B. Check user subscription
            const { data: subscription, error: subError } = await supabaseAdmin
                .from('subscriptions')
                .select('plan, status')
                .eq('user_id', user.id)
                .single();

            if (subError || !subscription) {
                return new Response(JSON.stringify({
                    error: 'NO_SUBSCRIPTION',
                    message: 'You need an active subscription to deploy.'
                }), {
                    status: 403,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            // C. Get plan limits
            const { data: planLimits } = await supabaseAdmin
                .from('plan_limits')
                .select('can_deploy_domain, daily_deploy_limit')
                .eq('plan', subscription.plan)
                .single();

            if (!planLimits?.can_deploy_domain) {
                return new Response(JSON.stringify({
                    error: 'PLAN_LIMIT',
                    message: 'Custom domain deployment requires a Pro subscription.',
                    upgrade_required: true
                }), {
                    status: 403,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            // D. Check daily deployment count (rate limiting)
            const { data: dailyCount } = await supabaseAdmin
                .rpc('get_daily_deployment_count', { p_user_id: user.id });

            if (dailyCount >= (planLimits.daily_deploy_limit || 0)) {
                // Log the rate-limited attempt
                await supabaseAdmin.from('deployment_logs').insert({
                    user_id: user.id,
                    project_id: projectId,
                    action: 'init_hosting',
                    status: 'rate_limited',
                    error_message: `Daily limit of ${planLimits.daily_deploy_limit} deployments exceeded`
                });

                const resetAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

                return new Response(JSON.stringify({
                    error: 'RATE_LIMIT_EXCEEDED',
                    message: `You have reached your daily deployment limit of ${planLimits.daily_deploy_limit}. Try again tomorrow.`,
                    daily_limit: planLimits.daily_deploy_limit,
                    used: dailyCount,
                    reset_at: resetAt
                }), {
                    status: 429,
                    headers: {
                        ...corsHeaders,
                        'Content-Type': 'application/json',
                        'Retry-After': '86400'
                    }
                });
            }

            // D2. Check hourly burst rate limit (3 deploys in 1 hour = 24hr lockout)
            const { data: hourlyCount } = await supabaseAdmin
                .rpc('get_hourly_deployment_count', { p_user_id: user.id });

            if (hourlyCount >= 3) {
                await supabaseAdmin.from('deployment_logs').insert({
                    user_id: user.id,
                    project_id: projectId,
                    action: 'init_hosting',
                    status: 'rate_limited',
                    error_message: 'Hourly burst limit exceeded - 24 hour lockout'
                });

                const lockoutUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

                return new Response(JSON.stringify({
                    error: 'HOURLY_RATE_LIMIT_EXCEEDED',
                    message: 'You have deployed 3 times within the last hour. Please wait 24 hours before deploying again.',
                    lockout_until: lockoutUntil
                }), {
                    status: 429,
                    headers: {
                        ...corsHeaders,
                        'Content-Type': 'application/json',
                        'Retry-After': '86400'
                    }
                });
            }

            // D3. Check if user already has a live project (Pro = 1 live project limit)
            const { data: liveCount } = await supabaseAdmin
                .rpc('get_live_project_count', { p_user_id: user.id });

            if (liveCount > 0) {
                // Check if the live project is the same as the one being deployed
                const { data: existingProject } = await supabaseAdmin
                    .from('projects')
                    .select('id, name')
                    .eq('user_id', user.id)
                    .eq('deployment_status', 'live')
                    .single();

                // If trying to deploy a different project, block it
                if (existingProject && existingProject.id !== projectId) {
                    return new Response(JSON.stringify({
                        error: 'LIVE_PROJECT_EXISTS',
                        message: `You must undeploy "${existingProject.name}" first!`,
                        existing_project: existingProject.name,
                        existing_project_id: existingProject.id
                    }), {
                        status: 403,
                        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                    });
                }
            }

            // E. Log deployment start
            await supabaseAdmin.from('deployment_logs').insert({
                user_id: user.id,
                project_id: projectId,
                action: 'init_hosting',
                status: 'started'
            });

            console.log(`Processing ${plan} payment for ${domain}`);

            // B. Upload Files to S3
            const bucketName = `agentic-app-${projectId.toLowerCase().slice(0, 8)}-${crypto.randomUUID().slice(0, 6)}`
            await s3.send(new CreateBucketCommand({ Bucket: bucketName }))

            // Unblock Public Access
            await s3.send(new PutPublicAccessBlockCommand({
                Bucket: bucketName,
                PublicAccessBlockConfiguration: {
                    BlockPublicAcls: false,
                    IgnorePublicAcls: false,
                    BlockPublicPolicy: false,
                    RestrictPublicBuckets: false
                }
            }))

            // Bucket Policy
            const policy = JSON.stringify({
                Version: "2012-10-17",
                Statement: [{
                    Sid: "PublicReadGetObject",
                    Effect: "Allow",
                    Principal: "*",
                    Action: "s3:GetObject",
                    Resource: `arn:aws:s3:::${bucketName}/*`
                }]
            })
            await s3.send(new PutBucketPolicyCommand({ Bucket: bucketName, Policy: policy }))

            // Website Hosting
            await s3.send(new PutBucketWebsiteCommand({
                Bucket: bucketName,
                WebsiteConfiguration: {
                    IndexDocument: { Suffix: 'index.html' },
                    ErrorDocument: { Key: 'index.html' }
                }
            }))

            // F. Package source code for GitHub Actions build
            const zip = new JSZip();

            // Add Vite project template files
            const viteConfig = `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})`;

            const packageJson = JSON.stringify({
                "name": "user-project",
                "private": true,
                "version": "0.0.0",
                "type": "module",
                "scripts": {
                    "dev": "vite",
                    "build": "vite build",
                    "preview": "vite preview"
                },
                "dependencies": {
                    "react": "^18.3.1",
                    "react-dom": "^18.3.1"
                },
                "devDependencies": {
                    "@vitejs/plugin-react": "^4.3.4",
                    "vite": "^6.0.5"
                }
            }, null, 2);

            const indexHtml = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/vite.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>`;

            const mainJsx = `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)`;

            // Add template files
            zip.file('vite.config.js', viteConfig);
            zip.file('package.json', packageJson);
            zip.file('index.html', indexHtml);

            // Check if user has main.jsx, if not add template
            const hasMainJsx = files.some((f: { path: string }) =>
                f.path === '/src/main.jsx' || f.path === 'src/main.jsx'
            );
            if (!hasMainJsx) {
                zip.file('src/main.jsx', mainJsx);
            }

            // Add user files
            for (const file of files) {
                const path = file.path.startsWith('/') ? file.path.slice(1) : file.path;
                // Skip package.json as we provide our own
                if (path === 'package.json') continue;
                // Skip internal config
                if (path === '.project-config.json') continue;
                zip.file(path, file.content);
            }

            // Generate zip buffer
            const zipBuffer = await zip.generateAsync({ type: 'uint8array' });

            // G. Upload to Supabase Storage
            const storagePath = `${projectId}/${Date.now()}-source.zip`;
            const { error: uploadError } = await supabaseAdmin.storage
                .from('deployment-sources')
                .upload(storagePath, zipBuffer, {
                    contentType: 'application/zip',
                    upsert: true
                });

            if (uploadError) {
                console.error('Storage upload error:', uploadError);
                throw new Error(`Failed to upload source: ${uploadError.message}`);
            }

            // H. Create signed URL (1 hour expiry)
            const { data: signedUrlData, error: signedUrlError } = await supabaseAdmin.storage
                .from('deployment-sources')
                .createSignedUrl(storagePath, 3600);

            if (signedUrlError || !signedUrlData?.signedUrl) {
                throw new Error('Failed to create signed URL for source');
            }

            // I. Get project's Supabase config (if connected)
            const { data: projectData } = await supabaseAdmin
                .from('projects')
                .select('supabase_project_url, supabase_anon_key')
                .eq('id', projectId)
                .single();

            // J. Trigger GitHub Action
            const githubToken = Deno.env.get('GITHUB_PAT');
            const githubRepo = Deno.env.get('GITHUB_REPO'); // format: owner/repo

            if (githubToken && githubRepo) {
                const dispatchResponse = await fetch(`https://api.github.com/repos/${githubRepo}/dispatches`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `token ${githubToken}`,
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'User-Agent': 'kwatt-deploy-function'
                    },
                    body: JSON.stringify({
                        event_type: 'deploy_project',
                        client_payload: {
                            project_id: projectId,
                            source_url: signedUrlData.signedUrl,
                            bucket_name: bucketName,
                            supabase_url: projectData?.supabase_project_url || '',
                            supabase_anon_key: projectData?.supabase_anon_key || '',
                            distribution_id: '' // Will be set after CloudFront creation
                        }
                    })
                });

                if (!dispatchResponse.ok) {
                    const errorText = await dispatchResponse.text();
                    console.error('GitHub dispatch error:', errorText);
                    // Continue anyway - we can build manually or retry
                }
            } else {
                console.warn('GitHub PAT or REPO not configured - skipping GitHub Actions trigger');
            }

            // K. Check for existing Hosted Zone before creating a new one
            let hostedZoneId: string | undefined;
            let nameServers: string[] = [];

            // First, check if a hosted zone already exists for this domain
            const existingZones = await route53.send(new ListHostedZonesByNameCommand({
                DNSName: domain,
                MaxItems: 1
            }));

            const existingZone = existingZones.HostedZones?.find(
                (zone) => zone.Name === `${domain}.` || zone.Name === domain
            );

            if (existingZone) {
                // Reuse existing hosted zone
                console.log(`Found existing hosted zone for ${domain}: ${existingZone.Id}`);
                hostedZoneId = existingZone.Id;

                // Get nameservers from the existing zone
                const zoneDetails = await route53.send(new ListResourceRecordSetsCommand({
                    HostedZoneId: hostedZoneId,
                    MaxItems: 10
                }));

                // NS records contain nameservers
                const nsRecord = zoneDetails.ResourceRecordSets?.find(r => r.Type === 'NS');
                nameServers = nsRecord?.ResourceRecords?.map(r => r.Value || '') || [];
            } else {
                // Create new hosted zone
                console.log(`Creating new hosted zone for ${domain}`);
                const callerRef = crypto.randomUUID();
                const zoneRes = await route53.send(new CreateHostedZoneCommand({
                    Name: domain,
                    CallerReference: callerRef
                }));
                hostedZoneId = zoneRes.HostedZone?.Id;
                nameServers = zoneRes.DelegationSet?.NameServers || [];
            }

            // Add email records (MX, SPF, DKIM) if provided
            if (emailRecords && hostedZoneId) {
                const changes: any[] = [];

                // Add MX records
                if (emailRecords.mx && Array.isArray(emailRecords.mx)) {
                    const validMx = emailRecords.mx.filter((mx: any) => mx.priority && mx.value);
                    if (validMx.length > 0) {
                        changes.push({
                            Action: 'UPSERT',
                            ResourceRecordSet: {
                                Name: domain,
                                Type: 'MX',
                                TTL: 3600,
                                ResourceRecords: validMx.map((mx: any) => ({
                                    Value: `${mx.priority} ${mx.value.endsWith('.') ? mx.value : mx.value + '.'}`
                                }))
                            }
                        });
                        console.log(`Adding ${validMx.length} MX record(s) for ${domain}`);
                    }
                }

                // Add SPF record (TXT)
                if (emailRecords.spf && emailRecords.spf.trim()) {
                    changes.push({
                        Action: 'UPSERT',
                        ResourceRecordSet: {
                            Name: domain,
                            Type: 'TXT',
                            TTL: 3600,
                            ResourceRecords: [{
                                Value: `"${emailRecords.spf.trim()}"`
                            }]
                        }
                    });
                    console.log(`Adding SPF record for ${domain}`);
                }

                // Add DKIM records (CNAME)
                if (emailRecords.dkim && Array.isArray(emailRecords.dkim)) {
                    const validDkim = emailRecords.dkim.filter((dkim: any) => dkim.selector && dkim.value);
                    for (const dkim of validDkim) {
                        changes.push({
                            Action: 'UPSERT',
                            ResourceRecordSet: {
                                Name: `${dkim.selector}._domainkey.${domain}`,
                                Type: 'CNAME',
                                TTL: 3600,
                                ResourceRecords: [{
                                    Value: dkim.value.endsWith('.') ? dkim.value : dkim.value + '.'
                                }]
                            }
                        });
                        console.log(`Adding DKIM record (${dkim.selector}) for ${domain}`);
                    }
                }

                // Apply all email record changes
                if (changes.length > 0) {
                    try {
                        await route53.send(new ChangeResourceRecordSetsCommand({
                            HostedZoneId: hostedZoneId,
                            ChangeBatch: {
                                Changes: changes
                            }
                        }));
                        console.log(`Successfully added ${changes.length} email record(s) to hosted zone`);
                    } catch (emailRecordError) {
                        console.error('Error adding email records:', emailRecordError);
                        // Continue with deployment even if email records fail
                    }
                }
            }

            // D. Request ACM Certificate
            const certRes = await acm.send(new RequestCertificateCommand({
                DomainName: domain,
                ValidationMethod: 'DNS'
            }));
            const certificateArn = certRes.CertificateArn;

            // Wait briefly for ACM to generate the DNS record (it might take a second)
            // In a real function we might retry, for now we return what we have (or user polls later)
            // But ACM usually returns ARN immediately, but DescribeCertificate might need a delay to see the record options.
            // We'll skip waiting and let the user 'poll' or we do a quick sleep.
            // For robustness: we will ask the frontend to POLL for the CNAME record in the next step called "check_status",
            // because DescribeCertificate might be PENDING immediately.

            // Save to DB
            await supabase.from('projects').update({
                custom_domain: domain,
                deployment_status: 'provisioning', // Next: User needs to see instructions
                aws_resources: {
                    bucketName,
                    hostedZoneId,
                    certificateArn
                },
                nameservers: nameServers
            }).eq('id', projectId);

            // Prepare Instructions Email (Mock or Send)
            // We won't have the CNAME yet usually, so we can only send NS instructions or wait.
            // Strategy: Return NS now. Frontend calls 'check_status' to get CNAME when ready.

            return new Response(JSON.stringify({
                success: true,
                status: 'action_required',
                nameservers: nameServers,
                message: 'Infrastructure Initiated. Please Poll for CNAME.'
            }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }

        if (action === 'check_status') {
            const { data: project } = await supabase.from('projects').select('*').eq('id', projectId).single();
            if (!project) throw new Error("Project not found");

            const { certificateArn, hostedZoneId, bucketName } = project.aws_resources;

            // Check ACM
            const certDesc = await acm.send(new DescribeCertificateCommand({ CertificateArn: certificateArn }));
            const certStatus = certDesc.Certificate?.Status; // PENDING_VALIDATION | ISSUED
            const validationOptions = certDesc.Certificate?.DomainValidationOptions?.[0]; // Assuming 1 domain

            // If we have the CNAME record, save it if we haven't
            if (validationOptions?.ResourceRecord && !project.ssl_validation_record?.Name) {
                await supabase.from('projects').update({
                    ssl_validation_record: validationOptions.ResourceRecord
                }).eq('id', projectId);

                // Send Email with Instructions now that we have everything
                const nsList = (project.nameservers || []).map((ns: string) => `<li>${ns}</li>`).join('');
                const emailHtml = `
                    <h1>Action Required: Configure DNS for ${project.custom_domain}</h1>
                    <p>Please update your domain registrar with the following Name Servers:</p>
                    <ul>${nsList}</ul>
                    <p>And add this CNAME for SSL validation:</p>
                    <p><strong>Name:</strong> ${validationOptions.ResourceRecord.Name}</p>
                    <p><strong>Value:</strong> ${validationOptions.ResourceRecord.Value}</p>
                 `;
                await sendEmail(Deno.env.get('RESEND_API_KEY') ?? '', user.email ?? '', `DNS Setup for ${project.custom_domain}`, emailHtml);
            }

            // ACTIVE DNS CHECK
            if (validationOptions?.ResourceRecord) {
                try {
                    const records = await Deno.resolveDns(validationOptions.ResourceRecord.Name, "CNAME");
                    if (records && records.length > 0) {
                        const resolvedValue = records[0];
                        const expectedValue = validationOptions.ResourceRecord.Value;
                        // Normalize by removing trailing dots
                        const normalize = (s: string) => s.replace(/\.$/, '');

                        if (normalize(resolvedValue) !== normalize(expectedValue)) {
                            return new Response(JSON.stringify({
                                success: true,
                                status: 'dns_mismatch',
                                certStatus,
                                validationRecord: validationOptions?.ResourceRecord,
                                nameservers: project.nameservers,
                                resolvedValue,
                                expectedValue
                            }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
                        }
                    }
                } catch (err) {
                    // Ignore NotFound (not propagated yet)
                    // console.log("DNS Lookup failed:", err);
                }
            }

            if (certStatus === 'ISSUED') {
                // Trigger Finalize
                // If status is not yet 'live', we can trigger finalize
                if (project.deployment_status !== 'live' && project.deployment_status !== 'finalizing') {
                    // We can either do it here or tell frontend to call finalize. 
                    // Let's allow frontend to call finalize to keep this function fast, 
                    // OR just do it if it's quick. distribution creation is slow.

                    return new Response(JSON.stringify({
                        success: true,
                        status: 'ready_to_finalize',
                        certStatus
                    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
                }
            }

            return new Response(JSON.stringify({
                success: true,
                status: project.deployment_status,
                certStatus,
                validationRecord: validationOptions?.ResourceRecord,
                nameservers: project.nameservers
            }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }

        if (action === 'finalize_deploy') {
            const { data: project } = await supabase.from('projects').select('*').eq('id', projectId).single();
            const { bucketName, certificateArn, hostedZoneId } = project.aws_resources;

            // Create CloudFront Distribution with SPA routing support
            const distributionCommand = new CreateDistributionCommand({
                DistributionConfig: {
                    CallerReference: crypto.randomUUID(),
                    Comment: `App for ${project.custom_domain}`,
                    Aliases: { Quantity: 1, Items: [project.custom_domain] },
                    DefaultRootObject: 'index.html',
                    Enabled: true,
                    Origins: {
                        Quantity: 1,
                        Items: [{
                            Id: 'S3Origin',
                            DomainName: `${bucketName}.s3.${region}.amazonaws.com`,
                            S3OriginConfig: { OriginAccessIdentity: '' }
                        }]
                    },
                    DefaultCacheBehavior: {
                        TargetOriginId: 'S3Origin',
                        ViewerProtocolPolicy: 'redirect-to-https',
                        AllowedMethods: { Quantity: 2, Items: ['GET', 'HEAD'], CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] } },
                        ForwardedValues: { QueryString: false, Cookies: { Forward: 'none' } },
                        MinTTL: 0
                    },
                    ViewerCertificate: {
                        ACMCertificateArn: certificateArn,
                        SSLSupportMethod: 'sni-only',
                        MinimumProtocolVersion: 'TLSv1.2_2021'
                    },
                    CacheBehaviors: { Quantity: 0 },
                    // SPA Routing: Return index.html for 403/404 errors so React Router can handle client-side routes
                    CustomErrorResponses: {
                        Quantity: 2,
                        Items: [
                            {
                                ErrorCode: 403,
                                ResponseCode: 200,
                                ResponsePagePath: '/index.html',
                                ErrorCachingMinTTL: 10
                            },
                            {
                                ErrorCode: 404,
                                ResponseCode: 200,
                                ResponsePagePath: '/index.html',
                                ErrorCachingMinTTL: 10
                            }
                        ]
                    }
                }
            })

            const cfDist = await cloudfront.send(distributionCommand)
            const cfDomain = cfDist.Distribution?.DomainName;
            const distributionId = cfDist.Distribution?.Id; // Capture for cache invalidation and undeploy

            // Create Route 53 Alias
            await route53.send(new ChangeResourceRecordSetsCommand({
                HostedZoneId: hostedZoneId,
                ChangeBatch: {
                    Changes: [{
                        Action: 'CREATE',
                        ResourceRecordSet: {
                            Name: project.custom_domain,
                            Type: 'A',
                            AliasTarget: {
                                HostedZoneId: 'Z2FDTNDATAQYW2', // CloudFront Fixed Zone ID
                                DNSName: cfDomain,
                                EvaluateTargetHealth: false
                            }
                        }
                    }]
                }
            }))

            // Update project with live status, distributionId, and deployed timestamp
            await supabase.from('projects').update({
                deployment_status: 'live',
                deployed_url: `https://${project.custom_domain}`,
                deployed_at: new Date().toISOString(),
                has_pending_changes: false,
                aws_resources: {
                    ...project.aws_resources,
                    distributionId
                }
            }).eq('id', projectId);

            // Send Success Email
            const emailHtml = `
                <h1>Website Live!</h1>
                <p>Your website <strong>${project.custom_domain}</strong> is now live globally.</p>
                <p><a href="https://${project.custom_domain}">Visit Website</a></p>
             `;
            await sendEmail(Deno.env.get('RESEND_API_KEY') ?? '', user.email ?? '', `Website Live: ${project.custom_domain}`, emailHtml);

            return new Response(JSON.stringify({
                success: true,
                status: 'live',
                url: `https://${project.custom_domain}`
            }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }

        // Handle GitHub Actions build completion callback
        if (action === 'build_complete') {
            const { status: buildStatus, error: buildError } = body;

            // Create admin client for logging
            const supabaseAdmin = createClient(
                Deno.env.get('SUPABASE_URL') ?? '',
                Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
            );

            if (buildStatus === 'success') {
                // Update deployment status - build complete, waiting for DNS
                await supabaseAdmin.from('projects').update({
                    deployment_status: 'provisioning'
                }).eq('id', projectId);

                // Log successful build
                await supabaseAdmin.from('deployment_logs').insert({
                    project_id: projectId,
                    user_id: user.id,
                    action: 'build',
                    status: 'success'
                });

                return new Response(JSON.stringify({
                    success: true,
                    message: 'Build completed successfully'
                }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
            } else {
                // Build failed
                await supabaseAdmin.from('projects').update({
                    deployment_status: 'failed'
                }).eq('id', projectId);

                // Log failed build
                await supabaseAdmin.from('deployment_logs').insert({
                    project_id: projectId,
                    user_id: user.id,
                    action: 'build',
                    status: 'failed',
                    error_message: buildError || 'Build failed'
                });

                return new Response(JSON.stringify({
                    success: false,
                    error: buildError || 'Build failed'
                }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
            }
        }

        // Undeploy action - fully removes all AWS resources
        if (action === 'undeploy') {
            const supabaseAdmin = createClient(
                Deno.env.get('SUPABASE_URL') ?? '',
                Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
            );

            const { data: project } = await supabase
                .from('projects')
                .select('*')
                .eq('id', projectId)
                .single();

            if (!project) throw new Error("Project not found");
            if (project.deployment_status !== 'live') {
                throw new Error("Project is not currently deployed");
            }

            const { bucketName, hostedZoneId, certificateArn, distributionId } = project.aws_resources || {};

            // Update status to undeploying
            await supabaseAdmin.from('projects').update({
                deployment_status: 'undeploying'
            }).eq('id', projectId);

            try {
                // 1. Disable CloudFront distribution (deletion requires it to be disabled first)
                if (distributionId) {
                    try {
                        const distConfig = await cloudfront.send(
                            new GetDistributionCommand({ Id: distributionId })
                        );

                        const eTag = distConfig.ETag;
                        const config = distConfig.Distribution?.DistributionConfig;
                        if (config && config.Enabled) {
                            config.Enabled = false;
                            await cloudfront.send(new UpdateDistributionCommand({
                                Id: distributionId,
                                DistributionConfig: config,
                                IfMatch: eTag
                            }));
                        }
                        // Note: Full deletion requires waiting for distribution to be disabled (15-30 mins)
                        // For now we just disable it - AWS will handle eventual cleanup
                    } catch (cfErr) {
                        console.warn('CloudFront disable warning:', cfErr);
                    }
                }

                // 2. Delete Route53 hosted zone records, then the zone itself
                if (hostedZoneId) {
                    try {
                        // List all records except NS and SOA (which can't be deleted)
                        const records = await route53.send(new ListResourceRecordSetsCommand({
                            HostedZoneId: hostedZoneId
                        }));

                        const deletableRecords = records.ResourceRecordSets?.filter(
                            r => r.Type !== 'NS' && r.Type !== 'SOA'
                        ) || [];

                        if (deletableRecords.length > 0) {
                            await route53.send(new ChangeResourceRecordSetsCommand({
                                HostedZoneId: hostedZoneId,
                                ChangeBatch: {
                                    Changes: deletableRecords.map(r => ({
                                        Action: 'DELETE',
                                        ResourceRecordSet: r
                                    }))
                                }
                            }));
                        }

                        // Delete the hosted zone
                        await route53.send(new DeleteHostedZoneCommand({
                            Id: hostedZoneId
                        }));
                    } catch (r53Err) {
                        console.warn('Route53 deletion warning:', r53Err);
                    }
                }

                // 3. Delete ACM certificate (may fail if still in use by CloudFront)
                if (certificateArn) {
                    try {
                        await acm.send(new DeleteCertificateCommand({
                            CertificateArn: certificateArn
                        }));
                    } catch (certErr) {
                        console.warn('Certificate deletion warning (may still be in use):', certErr);
                    }
                }

                // 4. Empty and delete S3 bucket
                if (bucketName) {
                    try {
                        // List all objects in the bucket
                        const objects = await s3.send(new ListObjectsV2Command({
                            Bucket: bucketName
                        }));

                        if (objects.Contents && objects.Contents.length > 0) {
                            await s3.send(new DeleteObjectsCommand({
                                Bucket: bucketName,
                                Delete: {
                                    Objects: objects.Contents.map(o => ({ Key: o.Key }))
                                }
                            }));
                        }

                        // Delete the bucket
                        await s3.send(new DeleteBucketCommand({
                            Bucket: bucketName
                        }));
                    } catch (s3Err) {
                        console.warn('S3 deletion warning:', s3Err);
                    }
                }

                // 5. Clear project deployment data
                await supabaseAdmin.from('projects').update({
                    deployment_status: 'idle',
                    status: 'draft',
                    custom_domain: null,
                    aws_resources: {},
                    ssl_validation_record: {},
                    nameservers: [],
                    deployed_url: null,
                    deployed_at: null,
                    has_pending_changes: false
                }).eq('id', projectId);

                // Log successful undeploy
                await supabaseAdmin.from('deployment_logs').insert({
                    project_id: projectId,
                    user_id: user.id,
                    action: 'undeploy',
                    status: 'success'
                });

                return new Response(JSON.stringify({
                    success: true,
                    message: 'Project undeployed successfully'
                }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

            } catch (err) {
                console.error('Undeploy error:', err);

                // Reset to live status on failure
                await supabaseAdmin.from('projects').update({
                    deployment_status: 'live'
                }).eq('id', projectId);

                await supabaseAdmin.from('deployment_logs').insert({
                    project_id: projectId,
                    user_id: user.id,
                    action: 'undeploy',
                    status: 'failed',
                    error_message: err.message
                });

                throw err;
            }
        }

        // Update deployment - overwrites files and invalidates CloudFront cache
        if (action === 'update_deploy') {
            const { files } = body;

            const supabaseAdmin = createClient(
                Deno.env.get('SUPABASE_URL') ?? '',
                Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
            );

            const { data: project } = await supabase
                .from('projects')
                .select('*')
                .eq('id', projectId)
                .single();

            if (!project) throw new Error("Project not found");
            if (project.deployment_status !== 'live') {
                throw new Error("Project must be live to update");
            }

            const { bucketName, distributionId } = project.aws_resources || {};
            if (!bucketName) throw new Error("No bucket found for project");

            // Rate limiting check
            const { data: dailyCount } = await supabaseAdmin
                .rpc('get_daily_deployment_count', { p_user_id: user.id });

            const { data: planLimits } = await supabaseAdmin
                .from('plan_limits')
                .select('daily_deploy_limit')
                .eq('plan', 'pro')
                .single();

            if (dailyCount >= (planLimits?.daily_deploy_limit || 3)) {
                return new Response(JSON.stringify({
                    error: 'RATE_LIMIT_EXCEEDED',
                    message: 'Daily deployment limit reached'
                }), {
                    status: 429,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            // Log update start
            await supabaseAdmin.from('deployment_logs').insert({
                project_id: projectId,
                user_id: user.id,
                action: 'update_deploy',
                status: 'started'
            });

            // Package files for GitHub Actions (same as init_hosting)
            const zip = new JSZip();

            const viteConfig = `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})`;

            const packageJson = JSON.stringify({
                "name": "user-project",
                "private": true,
                "version": "0.0.0",
                "type": "module",
                "scripts": {
                    "dev": "vite",
                    "build": "vite build",
                    "preview": "vite preview"
                },
                "dependencies": {
                    "react": "^18.3.1",
                    "react-dom": "^18.3.1"
                },
                "devDependencies": {
                    "@vitejs/plugin-react": "^4.3.4",
                    "vite": "^6.0.5"
                }
            }, null, 2);

            const indexHtml = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/vite.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>`;

            const mainJsx = `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)`;

            zip.file('vite.config.js', viteConfig);
            zip.file('package.json', packageJson);
            zip.file('index.html', indexHtml);

            const hasMainJsx = files.some((f: { path: string }) =>
                f.path === '/src/main.jsx' || f.path === 'src/main.jsx'
            );
            if (!hasMainJsx) {
                zip.file('src/main.jsx', mainJsx);
            }

            for (const file of files) {
                const path = file.path.startsWith('/') ? file.path.slice(1) : file.path;
                if (path === 'package.json') continue;
                if (path === '.project-config.json') continue;
                zip.file(path, file.content);
            }

            const zipBuffer = await zip.generateAsync({ type: 'uint8array' });
            const storagePath = `${projectId}/${Date.now()}-source.zip`;

            await supabaseAdmin.storage
                .from('deployment-sources')
                .upload(storagePath, zipBuffer, {
                    contentType: 'application/zip',
                    upsert: true
                });

            const { data: signedUrlData } = await supabaseAdmin.storage
                .from('deployment-sources')
                .createSignedUrl(storagePath, 3600);

            // Trigger GitHub Action with distribution_id for cache invalidation
            const githubToken = Deno.env.get('GITHUB_PAT');
            const githubRepo = Deno.env.get('GITHUB_REPO');

            if (githubToken && githubRepo) {
                await fetch(`https://api.github.com/repos/${githubRepo}/dispatches`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `token ${githubToken}`,
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'User-Agent': 'kwatt-deploy-function'
                    },
                    body: JSON.stringify({
                        event_type: 'deploy_project',
                        client_payload: {
                            project_id: projectId,
                            source_url: signedUrlData?.signedUrl,
                            bucket_name: bucketName,
                            distribution_id: distributionId || '',
                            supabase_url: project.supabase_project_url || '',
                            supabase_anon_key: project.supabase_anon_key || ''
                        }
                    })
                });
            }

            // Reset pending changes flag and update deployed_at
            await supabaseAdmin.from('projects').update({
                has_pending_changes: false,
                deployed_at: new Date().toISOString()
            }).eq('id', projectId);

            return new Response(JSON.stringify({
                success: true,
                message: 'Update deployment started'
            }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        // Get deployment stats for live projects
        if (action === 'get_stats') {
            const { data: project } = await supabase
                .from('projects')
                .select('custom_domain, deployment_status, deployed_at, deployed_url, aws_resources, has_pending_changes')
                .eq('id', projectId)
                .single();

            if (!project) throw new Error("Project not found");

            // Check certificate status
            let sslStatus = 'unknown';
            if (project.aws_resources?.certificateArn) {
                try {
                    const certDesc = await acm.send(new DescribeCertificateCommand({
                        CertificateArn: project.aws_resources.certificateArn
                    }));
                    sslStatus = certDesc.Certificate?.Status === 'ISSUED' ? 'active' : 'pending';
                } catch (e) {
                    sslStatus = 'error';
                }
            }

            return new Response(JSON.stringify({
                success: true,
                stats: {
                    domain: project.custom_domain,
                    status: project.deployment_status,
                    deployedAt: project.deployed_at,
                    deployedUrl: project.deployed_url,
                    sslStatus,
                    hasPendingChanges: project.has_pending_changes,
                    host: 'Kilowatt Engineering and Design, Inc' // Hide AWS from user
                }
            }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        throw new Error(`Unknown action: ${action}`)

    } catch (error) {
        console.error(error);
        return new Response(JSON.stringify({ error: error.message }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
        })
    }
})

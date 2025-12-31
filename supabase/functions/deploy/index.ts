
import { createClient } from 'jsr:@supabase/supabase-js@2'
import {
    S3Client,
    CreateBucketCommand,
    PutPublicAccessBlockCommand,
    PutBucketPolicyCommand,
    PutBucketWebsiteCommand,
    PutObjectCommand,
} from 'npm:@aws-sdk/client-s3'
import {
    CloudFrontClient,
    CreateDistributionCommand,
} from 'npm:@aws-sdk/client-cloudfront'
import {
    Route53Client,
    CreateHostedZoneCommand,
    ChangeResourceRecordSetsCommand,
    GetChangeCommand,
} from 'npm:@aws-sdk/client-route-53'
import {
    ACMClient,
    RequestCertificateCommand,
    DescribeCertificateCommand,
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

        if (action === 'init_hosting') {
            const { domain, plan, files } = body;
            if (!domain) throw new Error("Domain is required");

            // A. Mock Payment (Stripe would go here)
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

            // Upload
            for (const file of files) {
                let contentType = 'application/octet-stream'
                if (file.path.endsWith('.html')) contentType = 'text/html'
                if (file.path.endsWith('.css')) contentType = 'text/css'
                if (file.path.endsWith('.js') || file.path.endsWith('.jsx')) contentType = 'application/javascript'

                await s3.send(new PutObjectCommand({
                    Bucket: bucketName,
                    Key: file.path.replace(/^\//, ''),
                    Body: file.content,
                    ContentType: contentType
                }))
            }

            // C. Create Hosted Zone
            // Note: In real world, check if exists first.
            const callerRef = crypto.randomUUID();
            const zoneRes = await route53.send(new CreateHostedZoneCommand({
                Name: domain,
                CallerReference: callerRef
            }));
            const hostedZoneId = zoneRes.HostedZone?.Id;
            const nameServers = zoneRes.DelegationSet?.NameServers || [];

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

            // Create CloudFront Distribution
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
                }
            })

            const cfDist = await cloudfront.send(distributionCommand)
            const cfDomain = cfDist.Distribution?.DomainName;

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

            await supabase.from('projects').update({
                deployment_status: 'live',
                deployed_url: `https://${project.custom_domain}`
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

        throw new Error(`Unknown action: ${action}`)

    } catch (error) {
        console.error(error);
        return new Response(JSON.stringify({ error: error.message }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
        })
    }
})

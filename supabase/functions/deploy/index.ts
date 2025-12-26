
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

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

        const { projectId, files } = await req.json()
        // files array expectation: [{ path: 'index.html', content: '...' }, { path: 'style.css', content: '...'}, ...]

        // 2. Setup AWS Clients
        const region = Deno.env.get('AWS_REGION') ?? 'us-east-1'
        const credentials = {
            accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID') ?? '',
            secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY') ?? '',
        }

        const s3 = new S3Client({ region, credentials })
        const cloudfront = new CloudFrontClient({ region, credentials })

        // 3. Create Unique Bucket Name
        // Sanitize project ID and add randomness
        const bucketName = `agentic-app-${projectId.toLowerCase().slice(0, 8)}-${crypto.randomUUID().slice(0, 6)}`

        // 4. Create Bucket
        await s3.send(new CreateBucketCommand({ Bucket: bucketName }))

        // 5. Configure Public Access (Unblock public)
        await s3.send(new PutPublicAccessBlockCommand({
            Bucket: bucketName,
            PublicAccessBlockConfiguration: {
                BlockPublicAcls: false,
                IgnorePublicAcls: false,
                BlockPublicPolicy: false,
                RestrictPublicBuckets: false
            }
        }))

        // 6. Add Bucket Policy for Public Read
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

        // 7. Enable Website Hosting
        await s3.send(new PutBucketWebsiteCommand({
            Bucket: bucketName,
            WebsiteConfiguration: {
                IndexDocument: { Suffix: 'index.html' },
                ErrorDocument: { Key: 'index.html' } // SPA Routing support
            }
        }))

        // 8. Upload Files
        // If we receive a "React" project, we assume there is a build process or we upload the raw files.
        // For this agentic builder, we assume the inputs are the *built* HTML/JS/CSS assets or a simple HTML file.
        // If the Input is React Source, we would need a build step here (e.g. esbuild-wasm). 
        // FOR MVP: We assume the 'files' includes an index.html that imports the scripts.

        for (const file of files) {
            let contentType = 'application/octet-stream'
            if (file.path.endsWith('.html')) contentType = 'text/html'
            if (file.path.endsWith('.css')) contentType = 'text/css'
            if (file.path.endsWith('.js') || file.path.endsWith('.jsx')) contentType = 'application/javascript'

            await s3.send(new PutObjectCommand({
                Bucket: bucketName,
                Key: file.path.replace(/^\//, ''), // Remove leading slash
                Body: file.content,
                ContentType: contentType
            }))
        }

        const s3WebsiteUrl = `http://${bucketName}.s3-website-${region}.amazonaws.com`

        // 9. (Optional) Create CloudFront Distribution
        // This provides HTTPS but takes ~5-15 mins to deploy.
        // We will trigger it but return the S3 URL immediately for instant gratifiction.

        const distributionCommand = new CreateDistributionCommand({
            DistributionConfig: {
                CallerReference: crypto.randomUUID(),
                Comment: `Agentic App for ${projectId}`,
                DefaultRootObject: 'index.html',
                Enabled: true,
                Origins: {
                    Quantity: 1,
                    Items: [{
                        Id: 'S3Origin',
                        DomainName: `${bucketName}.s3.${region}.amazonaws.com`,
                        S3OriginConfig: { OriginAccessIdentity: '' } // Public bucket for now
                    }]
                },
                DefaultCacheBehavior: {
                    TargetOriginId: 'S3Origin',
                    ViewerProtocolPolicy: 'redirect-to-https',
                    AllowedMethods: { Quantity: 2, Items: ['GET', 'HEAD'], CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] } },
                    ForwardedValues: { QueryString: false, Cookies: { Forward: 'none' } },
                    MinTTL: 0
                },
                CacheBehaviors: { Quantity: 0 },
            }
        })

        // We execute this asynchronously/await it. 
        // In a real production app, we might put this in a queue.
        const cfDist = await cloudfront.send(distributionCommand)
        const cfUrl = `https://${cfDist.Distribution?.DomainName}`

        // 10. Update Database
        await supabase.from('projects').update({
            status: 'live',
            deployed_url: cfUrl // Prefer HTTPS url
        }).eq('id', projectId)

        return new Response(JSON.stringify({
            success: true,
            s3Url: s3WebsiteUrl,
            cfUrl: cfUrl,
            message: 'Deployment started. S3 is live immediately. CloudFront (HTTPS) takes 10-15 mins.'
        }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })

    } catch (error) {
        return new Response(JSON.stringify({ error: error.message }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
        })
    }
})

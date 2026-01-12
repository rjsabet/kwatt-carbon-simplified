import { createClient } from 'jsr:@supabase/supabase-js@2'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface PackageDocsResult {
    packageName: string;
    version: string;
    description: string;
    readme: string;
    peerDependencies: Record<string, string>;
    source: 'npm' | 'github';
    error?: string;
}

// Truncate text intelligently, trying to preserve code examples
function truncateReadme(content: string, maxChars: number = 4000): string {
    if (!content || content.length <= maxChars) {
        return content || '';
    }

    // Try to find a good breakpoint (end of a code block or paragraph)
    const truncated = content.slice(0, maxChars);

    // Look for the last complete code block
    const lastCodeBlockEnd = truncated.lastIndexOf('```\n');
    if (lastCodeBlockEnd > maxChars * 0.6) {
        return truncated.slice(0, lastCodeBlockEnd + 4) + '\n\n[...truncated for brevity]';
    }

    // Look for the last complete paragraph
    const lastParagraph = truncated.lastIndexOf('\n\n');
    if (lastParagraph > maxChars * 0.7) {
        return truncated.slice(0, lastParagraph) + '\n\n[...truncated for brevity]';
    }

    return truncated + '\n\n[...truncated for brevity]';
}

// Extract first code example from README
function extractFirstCodeBlock(readme: string): string {
    const codeBlockMatch = readme.match(/```(?:jsx?|tsx?|javascript|typescript)?\n([\s\S]*?)```/);
    return codeBlockMatch ? codeBlockMatch[1].trim() : '';
}

// Parse GitHub repo URL from npm package data
function parseGitHubUrl(repositoryField: any): { owner: string; repo: string } | null {
    if (!repositoryField) return null;

    let url = typeof repositoryField === 'string' ? repositoryField : repositoryField.url;
    if (!url) return null;

    // Handle various GitHub URL formats
    // git+https://github.com/owner/repo.git
    // https://github.com/owner/repo
    // git://github.com/owner/repo.git
    // github:owner/repo

    const patterns = [
        /github\.com[/:]([^/]+)\/([^/.]+)/,
        /^github:([^/]+)\/([^/]+)/
    ];

    for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match) {
            return { owner: match[1], repo: match[2].replace(/\.git$/, '') };
        }
    }

    return null;
}

// Fetch package docs from npm registry
async function fetchFromNpm(packageName: string): Promise<PackageDocsResult | null> {
    try {
        const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(packageName)}`, {
            headers: {
                'Accept': 'application/json',
            },
        });

        if (!response.ok) {
            console.log(`npm registry returned ${response.status} for ${packageName}`);
            return null;
        }

        const data = await response.json();
        const latestVersion = data['dist-tags']?.latest || 'latest';
        const versionData = data.versions?.[latestVersion] || {};

        return {
            packageName: data.name || packageName,
            version: latestVersion,
            description: data.description || '',
            readme: truncateReadme(data.readme || ''),
            peerDependencies: versionData.peerDependencies || {},
            source: 'npm',
        };
    } catch (error) {
        console.error(`Error fetching from npm: ${error.message}`);
        return null;
    }
}

// Fetch README from GitHub
async function fetchFromGitHub(owner: string, repo: string): Promise<string | null> {
    try {
        // Try to fetch README via GitHub API
        const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/readme`, {
            headers: {
                'Accept': 'application/vnd.github.raw',
                'User-Agent': 'KWatt-Carbon-App',
            },
        });

        if (!response.ok) {
            console.log(`GitHub returned ${response.status} for ${owner}/${repo}`);
            return null;
        }

        return await response.text();
    } catch (error) {
        console.error(`Error fetching from GitHub: ${error.message}`);
        return null;
    }
}

// Main function to fetch package documentation
async function fetchPackageDocs(packageName: string): Promise<PackageDocsResult> {
    // Validate package name
    if (!packageName || typeof packageName !== 'string') {
        return {
            packageName: packageName || 'unknown',
            version: '',
            description: '',
            readme: '',
            peerDependencies: {},
            source: 'npm',
            error: 'Invalid package name',
        };
    }

    // Clean package name
    const cleanName = packageName.trim().toLowerCase();

    // Try npm first
    console.log(`Fetching docs for package: ${cleanName}`);
    const npmResult = await fetchFromNpm(cleanName);

    if (npmResult && npmResult.readme) {
        console.log(`Successfully fetched ${cleanName} from npm`);
        return npmResult;
    }

    // If npm failed or has no README, try GitHub fallback
    console.log(`npm fetch incomplete for ${cleanName}, trying GitHub fallback...`);

    // We need the npm data to get the GitHub URL
    let gitHubInfo: { owner: string; repo: string } | null = null;

    if (npmResult) {
        // Try to get GitHub URL from npm registry data
        try {
            const registryResponse = await fetch(`https://registry.npmjs.org/${encodeURIComponent(cleanName)}`);
            if (registryResponse.ok) {
                const registryData = await registryResponse.json();
                gitHubInfo = parseGitHubUrl(registryData.repository);
            }
        } catch (e) {
            console.error('Failed to get repository info:', e);
        }
    }

    // Common package to GitHub mappings for popular packages
    const knownMappings: Record<string, { owner: string; repo: string }> = {
        'framer-motion': { owner: 'framer', repo: 'motion' },
        'zustand': { owner: 'pmndrs', repo: 'zustand' },
        'react-query': { owner: 'TanStack', repo: 'query' },
        '@tanstack/react-query': { owner: 'TanStack', repo: 'query' },
        'axios': { owner: 'axios', repo: 'axios' },
        'lodash': { owner: 'lodash', repo: 'lodash' },
        'date-fns': { owner: 'date-fns', repo: 'date-fns' },
        'dayjs': { owner: 'iamkun', repo: 'dayjs' },
        'react-hook-form': { owner: 'react-hook-form', repo: 'react-hook-form' },
        'react-router': { owner: 'remix-run', repo: 'react-router' },
        'react-router-dom': { owner: 'remix-run', repo: 'react-router' },
    };

    if (!gitHubInfo && knownMappings[cleanName]) {
        gitHubInfo = knownMappings[cleanName];
    }

    if (gitHubInfo) {
        const githubReadme = await fetchFromGitHub(gitHubInfo.owner, gitHubInfo.repo);
        if (githubReadme) {
            console.log(`Successfully fetched ${cleanName} README from GitHub`);
            return {
                packageName: cleanName,
                version: npmResult?.version || 'latest',
                description: npmResult?.description || '',
                readme: truncateReadme(githubReadme),
                peerDependencies: npmResult?.peerDependencies || {},
                source: 'github',
            };
        }
    }

    // Return whatever we got from npm, even if incomplete
    if (npmResult) {
        console.log(`Returning partial npm data for ${cleanName}`);
        return npmResult;
    }

    // Complete failure
    console.log(`Failed to fetch docs for ${cleanName}`);
    return {
        packageName: cleanName,
        version: '',
        description: '',
        readme: '',
        peerDependencies: {},
        source: 'npm',
        error: `Package "${cleanName}" not found on npm or GitHub`,
    };
}

Deno.serve(async (req) => {
    // Handle CORS
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }

    try {
        // Get auth header
        const authHeader = req.headers.get('Authorization');
        if (!authHeader) {
            return new Response(JSON.stringify({ error: 'Missing Authorization Header' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        // Initialize Supabase client to verify user
        const supabase = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_ANON_KEY') ?? '',
            { global: { headers: { Authorization: authHeader } } }
        );

        // Verify User
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) {
            console.error("Auth Fail:", authError);
            return new Response(JSON.stringify({ error: "Unauthorized" }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        // Parse request body
        let body;
        try {
            body = await req.json();
        } catch (e) {
            return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        const { packageName } = body;

        if (!packageName || typeof packageName !== 'string') {
            return new Response(JSON.stringify({ error: 'packageName is required' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        // Fetch package documentation with timeout
        const timeoutMs = 8000; // 8 second timeout
        const fetchPromise = fetchPackageDocs(packageName);
        const timeoutPromise = new Promise<PackageDocsResult>((_, reject) =>
            setTimeout(() => reject(new Error('Timeout fetching package docs')), timeoutMs)
        );

        let result: PackageDocsResult;
        try {
            result = await Promise.race([fetchPromise, timeoutPromise]);
        } catch (timeoutError) {
            result = {
                packageName,
                version: '',
                description: '',
                readme: '',
                peerDependencies: {},
                source: 'npm',
                error: 'Timeout fetching package documentation',
            };
        }

        console.log(`Returning docs for ${packageName}: ${result.readme.length} chars, source: ${result.source}`);

        return new Response(JSON.stringify(result), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });

    } catch (err) {
        console.error('Package docs error:', err);
        return new Response(JSON.stringify({ error: err.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }
});

/**
 * Supabase OAuth Integration Edge Function
 *
 * This is a skeleton implementation for connecting user Supabase projects
 * via the Supabase Partner API OAuth flow.
 *
 * Status: COMING SOON - Awaiting Supabase Partner API access approval
 *
 * When enabled, this function will:
 * 1. Initiate OAuth flow with Supabase Partner API
 * 2. Handle OAuth callback and exchange code for tokens
 * 3. Fetch user's Supabase projects
 * 4. Allow user to select a project
 * 5. Store project credentials (URL, anon key) in our database
 * 6. Generate supabase/ folder structure for the user's project
 */

import { createClient } from 'jsr:@supabase/supabase-js@2'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
    // Handle CORS preflight
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    try {
        const supabase = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_ANON_KEY') ?? '',
            { global: { headers: { Authorization: req.headers.get('Authorization')! } } }
        )

        // Verify user is authenticated
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) {
            throw new Error('Unauthorized')
        }

        const url = new URL(req.url)
        const action = url.searchParams.get('action')

        // Feature flag - currently disabled
        const isEnabled = Deno.env.get('SUPABASE_PARTNER_ENABLED') === 'true'

        if (!isEnabled) {
            return new Response(JSON.stringify({
                success: false,
                error: 'COMING_SOON',
                message: 'Supabase OAuth integration is coming soon. We are awaiting Partner API approval from Supabase.'
            }), {
                status: 503,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        // OAuth Flow Actions (to be implemented when Partner API is approved)
        if (action === 'initiate') {
            /**
             * Step 1: Redirect user to Supabase Partner OAuth authorization URL
             *
             * Example:
             * const clientId = Deno.env.get('SUPABASE_PARTNER_CLIENT_ID')
             * const redirectUri = `${Deno.env.get('SUPABASE_URL')}/functions/v1/supabase-oauth?action=callback`
             * const authUrl = `https://api.supabase.com/v1/oauth/authorize?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=read:projects`
             *
             * return Response.redirect(authUrl, 302)
             */
            return new Response(JSON.stringify({
                success: false,
                error: 'NOT_IMPLEMENTED',
                message: 'OAuth initiation will be available when Partner API is approved.'
            }), {
                status: 501,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        if (action === 'callback') {
            /**
             * Step 2: Handle OAuth callback
             *
             * 1. Exchange authorization code for access token
             * 2. Fetch list of user's Supabase projects
             * 3. Return project list to frontend for selection
             *
             * const code = url.searchParams.get('code')
             * // Exchange code for token
             * // Fetch projects list
             * // Return to frontend with project selection
             */
            return new Response(JSON.stringify({
                success: false,
                error: 'NOT_IMPLEMENTED',
                message: 'OAuth callback will be available when Partner API is approved.'
            }), {
                status: 501,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        if (action === 'select_project') {
            /**
             * Step 3: Store selected project credentials
             *
             * 1. Receive selected project from user
             * 2. Fetch project URL and anon key from Supabase
             * 3. Store in our projects table
             * 4. Generate supabase/ folder structure
             *
             * const body = await req.json()
             * const { projectId, supabaseProjectRef } = body
             */
            return new Response(JSON.stringify({
                success: false,
                error: 'NOT_IMPLEMENTED',
                message: 'Project selection will be available when Partner API is approved.'
            }), {
                status: 501,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        if (action === 'disconnect') {
            /**
             * Step 4: Disconnect Supabase project
             *
             * 1. Clear supabase_project_url and supabase_anon_key from project
             * 2. Optionally remove supabase/ folder files
             */
            const body = await req.json()
            const { projectId } = body

            const supabaseAdmin = createClient(
                Deno.env.get('SUPABASE_URL') ?? '',
                Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
            )

            await supabaseAdmin.from('projects').update({
                supabase_project_url: null,
                supabase_anon_key: null,
                supabase_connected_at: null
            }).eq('id', projectId).eq('user_id', user.id)

            return new Response(JSON.stringify({
                success: true,
                message: 'Supabase project disconnected.'
            }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        throw new Error(`Unknown action: ${action}`)

    } catch (error) {
        console.error(error)
        return new Response(JSON.stringify({ error: error.message }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
        })
    }
})

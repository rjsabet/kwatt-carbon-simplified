/**
 * Supabase OAuth Integration Edge Function
 *
 * Handles the full OAuth flow for connecting user Supabase projects:
 * 1. initiate - Start OAuth flow, redirect to Supabase authorization
 * 2. callback - Handle OAuth callback, exchange code for tokens
 * 3. list_projects - Fetch user's Supabase projects
 * 4. select_project - Store selected project credentials
 * 5. disconnect - Remove Supabase connection from project
 */

import { createClient } from 'jsr:@supabase/supabase-js@2'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Generate a random state token for CSRF protection
function generateState(): string {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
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

        const supabaseAdmin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        )

        // Verify user is authenticated (except for callback which uses state)
        const url = new URL(req.url)
        const action = url.searchParams.get('action')

        // Callback doesn't require auth header - it uses state token
        if (action !== 'callback') {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) {
                throw new Error('Unauthorized')
            }
        }

        // Get OAuth configuration from environment
        // Note: Variable names cannot start with SUPABASE_ (reserved prefix)
        const clientId = Deno.env.get('SB_OAUTH_CLIENT_ID')
        const clientSecret = Deno.env.get('SB_OAUTH_CLIENT_SECRET')
        const redirectUri = Deno.env.get('SB_OAUTH_REDIRECT_URI') ||
            `${Deno.env.get('SUPABASE_URL')}/functions/v1/supabase-oauth?action=callback`
        const siteUrl = Deno.env.get('SITE_URL') || 'http://localhost:5173'

        // Action: initiate - Start OAuth flow
        if (action === 'initiate') {
            if (!clientId) {
                return new Response(JSON.stringify({
                    success: false,
                    error: 'OAUTH_NOT_CONFIGURED',
                    message: 'Supabase OAuth is not configured. Please set SB_OAUTH_CLIENT_ID environment variable.'
                }), {
                    status: 503,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
            }

            const { data: { user } } = await supabase.auth.getUser()
            const projectId = url.searchParams.get('project_id')
            // Capture origin URL to redirect back to the correct environment
            const originUrl = url.searchParams.get('origin') || siteUrl

            if (!projectId) {
                throw new Error('project_id is required')
            }

            // Generate state token for CSRF protection
            const state = generateState()

            // Store state in database for validation (including origin for callback redirect)
            await supabaseAdmin.from('supabase_oauth_states').insert({
                user_id: user!.id,
                project_id: projectId,
                state: state,
                origin_url: originUrl,
                created_at: new Date().toISOString()
            })

            // Build authorization URL
            const authUrl = new URL('https://api.supabase.com/v1/oauth/authorize')
            authUrl.searchParams.set('client_id', clientId)
            authUrl.searchParams.set('redirect_uri', redirectUri)
            authUrl.searchParams.set('response_type', 'code')
            authUrl.searchParams.set('state', state)

            return new Response(JSON.stringify({
                success: true,
                authorizeUrl: authUrl.toString()
            }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        // Action: callback - Handle OAuth callback
        if (action === 'callback') {
            const code = url.searchParams.get('code')
            const state = url.searchParams.get('state')
            const error = url.searchParams.get('error')
            const errorDescription = url.searchParams.get('error_description')

            // Handle OAuth errors (use siteUrl as fallback since we don't have state record yet)
            if (error) {
                const errorMsg = encodeURIComponent(errorDescription || error)
                return Response.redirect(`${siteUrl}/?db_oauth_error=${errorMsg}`, 302)
            }

            if (!code || !state) {
                return Response.redirect(`${siteUrl}/?db_oauth_error=Missing%20code%20or%20state`, 302)
            }

            // Validate state token
            const { data: stateRecord, error: stateError } = await supabaseAdmin
                .from('supabase_oauth_states')
                .select('*')
                .eq('state', state)
                .single()

            if (stateError || !stateRecord) {
                return Response.redirect(`${siteUrl}/?db_oauth_error=Invalid%20or%20expired%20state`, 302)
            }

            // Use the stored origin URL, or fall back to siteUrl
            const redirectBase = stateRecord.origin_url || siteUrl

            // Check if state is not too old (1 hour expiry)
            const stateAge = Date.now() - new Date(stateRecord.created_at).getTime()
            if (stateAge > 3600000) {
                await supabaseAdmin.from('supabase_oauth_states').delete().eq('id', stateRecord.id)
                return Response.redirect(`${redirectBase}/?db_oauth_error=State%20token%20expired`, 302)
            }

            // Exchange code for tokens
            try {
                const tokenResponse = await fetch('https://api.supabase.com/v1/oauth/token', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                    body: new URLSearchParams({
                        grant_type: 'authorization_code',
                        code: code,
                        redirect_uri: redirectUri,
                        client_id: clientId!,
                        client_secret: clientSecret!,
                    }),
                })

                if (!tokenResponse.ok) {
                    const errorData = await tokenResponse.text()
                    console.error('Token exchange failed:', errorData)
                    return Response.redirect(`${redirectBase}/?db_oauth_error=Token%20exchange%20failed`, 302)
                }

                const tokens = await tokenResponse.json()

                // Store tokens in the state record
                await supabaseAdmin.from('supabase_oauth_states').update({
                    access_token: tokens.access_token,
                    refresh_token: tokens.refresh_token,
                    expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString()
                }).eq('id', stateRecord.id)

                // Redirect back to frontend with success (using the origin URL from when flow started)
                return Response.redirect(`${redirectBase}/project/${stateRecord.project_id}?db_oauth_success=true`, 302)

            } catch (tokenError) {
                console.error('Token exchange error:', tokenError)
                return Response.redirect(`${redirectBase}/?db_oauth_error=Token%20exchange%20error`, 302)
            }
        }

        // Action: list_projects - Fetch user's Supabase projects
        if (action === 'list_projects') {
            const { data: { user } } = await supabase.auth.getUser()

            // Get the most recent OAuth state with tokens for this user
            const { data: stateRecord, error: stateError } = await supabaseAdmin
                .from('supabase_oauth_states')
                .select('*')
                .eq('user_id', user!.id)
                .not('access_token', 'is', null)
                .order('created_at', { ascending: false })
                .limit(1)
                .single()

            if (stateError || !stateRecord || !stateRecord.access_token) {
                return new Response(JSON.stringify({
                    success: false,
                    error: 'NO_TOKENS',
                    message: 'No OAuth tokens found. Please authorize first.'
                }), {
                    status: 401,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
            }

            // Check if token is expired
            if (stateRecord.expires_at && new Date(stateRecord.expires_at) < new Date()) {
                // TODO: Implement token refresh
                return new Response(JSON.stringify({
                    success: false,
                    error: 'TOKEN_EXPIRED',
                    message: 'OAuth token expired. Please authorize again.'
                }), {
                    status: 401,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
            }

            // Fetch projects from Supabase Management API
            const projectsResponse = await fetch('https://api.supabase.com/v1/projects', {
                headers: {
                    'Authorization': `Bearer ${stateRecord.access_token}`,
                },
            })

            if (!projectsResponse.ok) {
                const errorText = await projectsResponse.text()
                console.error('Projects fetch failed:', errorText)
                return new Response(JSON.stringify({
                    success: false,
                    error: 'FETCH_FAILED',
                    message: 'Failed to fetch projects from Supabase'
                }), {
                    status: 500,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
            }

            const projects = await projectsResponse.json()

            // Return simplified project list
            const simplifiedProjects = projects.map((p: any) => ({
                id: p.id,
                name: p.name,
                region: p.region,
                created_at: p.created_at,
                status: p.status
            }))

            return new Response(JSON.stringify({
                success: true,
                projects: simplifiedProjects
            }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        // Action: select_project - Store selected project credentials
        if (action === 'select_project') {
            const { data: { user } } = await supabase.auth.getUser()
            const body = await req.json()
            const { projectId, supabaseProjectRef } = body

            if (!projectId || !supabaseProjectRef) {
                throw new Error('projectId and supabaseProjectRef are required')
            }

            // Get the OAuth state with tokens
            const { data: stateRecord, error: stateError } = await supabaseAdmin
                .from('supabase_oauth_states')
                .select('*')
                .eq('user_id', user!.id)
                .not('access_token', 'is', null)
                .order('created_at', { ascending: false })
                .limit(1)
                .single()

            if (stateError || !stateRecord || !stateRecord.access_token) {
                throw new Error('No OAuth tokens found')
            }

            // Fetch API keys for the selected project
            const keysResponse = await fetch(`https://api.supabase.com/v1/projects/${supabaseProjectRef}/api-keys`, {
                headers: {
                    'Authorization': `Bearer ${stateRecord.access_token}`,
                },
            })

            if (!keysResponse.ok) {
                const errorText = await keysResponse.text()
                console.error('API keys fetch failed:', errorText)
                throw new Error('Failed to fetch API keys')
            }

            const keys = await keysResponse.json()

            // Find the anon key
            const anonKey = keys.find((k: any) => k.name === 'anon')?.api_key
            if (!anonKey) {
                throw new Error('Anon key not found')
            }

            // Construct project URL
            const projectUrl = `https://${supabaseProjectRef}.supabase.co`

            // Update the project with Supabase credentials
            const { error: updateError } = await supabaseAdmin
                .from('projects')
                .update({
                    supabase_project_url: projectUrl,
                    supabase_anon_key: anonKey,
                    supabase_connected_at: new Date().toISOString()
                })
                .eq('id', projectId)
                .eq('user_id', user!.id)

            if (updateError) {
                console.error('Project update failed:', updateError)
                throw new Error('Failed to update project')
            }

            // Clean up OAuth state records for this user (keep only the current one)
            await supabaseAdmin
                .from('supabase_oauth_states')
                .delete()
                .eq('user_id', user!.id)
                .neq('id', stateRecord.id)

            // Mark current state as completed
            await supabaseAdmin
                .from('supabase_oauth_states')
                .update({ completed_at: new Date().toISOString() })
                .eq('id', stateRecord.id)

            return new Response(JSON.stringify({
                success: true,
                projectUrl: projectUrl,
                anonKey: anonKey,
                message: 'Supabase project connected successfully'
            }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            })
        }

        // Action: disconnect - Remove Supabase connection
        if (action === 'disconnect') {
            const { data: { user } } = await supabase.auth.getUser()
            const body = await req.json()
            const { projectId } = body

            if (!projectId) {
                throw new Error('projectId is required')
            }

            await supabaseAdmin.from('projects').update({
                supabase_project_url: null,
                supabase_anon_key: null,
                supabase_connected_at: null
            }).eq('id', projectId).eq('user_id', user!.id)

            // Also clean up any OAuth states for this user
            await supabaseAdmin
                .from('supabase_oauth_states')
                .delete()
                .eq('user_id', user!.id)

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
        return new Response(JSON.stringify({
            success: false,
            error: error.message
        }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
        })
    }
})

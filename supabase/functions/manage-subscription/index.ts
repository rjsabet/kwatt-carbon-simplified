import { createClient } from 'jsr:@supabase/supabase-js@2'
import Stripe from 'npm:stripe@14'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Helper to get Stripe client based on environment
function getStripeClient(): Stripe {
    const useSandbox = Deno.env.get('USE_STRIPE_SANDBOX') === 'true';
    const secretKey = useSandbox
        ? Deno.env.get('STRIPE_SECRET_KEY_TEST')
        : Deno.env.get('STRIPE_SECRET_KEY');

    if (!secretKey) {
        throw new Error('Stripe secret key not configured');
    }

    return new Stripe(secretKey, {
        apiVersion: '2023-10-16',
    });
}

Deno.serve(async (req) => {
    // Handle CORS
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    if (req.method !== 'POST') {
        return new Response('Method not allowed', { status: 405, headers: corsHeaders });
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

        // Initialize Supabase client
        const supabase = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_ANON_KEY') ?? '',
            { global: { headers: { Authorization: authHeader } } }
        );

        // Verify user
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) {
            return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        // Parse request body
        const { action } = await req.json();

        // Get user's subscription
        const { data: subscription, error: subError } = await supabase
            .from('subscriptions')
            .select('*')
            .eq('user_id', user.id)
            .single();

        if (subError || !subscription) {
            return new Response(JSON.stringify({ error: 'No subscription found' }), {
                status: 404,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        if (!subscription.stripe_customer_id) {
            return new Response(JSON.stringify({ error: 'No Stripe customer associated' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        const stripe = getStripeClient();
        const siteUrl = Deno.env.get('SITE_URL') ?? 'http://localhost:5173';

        switch (action) {
            case 'get_portal_url': {
                // Create Stripe Customer Portal session
                const session = await stripe.billingPortal.sessions.create({
                    customer: subscription.stripe_customer_id,
                    return_url: `${siteUrl}/`,
                });

                return new Response(JSON.stringify({ url: session.url }), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            case 'cancel': {
                // Cancel subscription at period end
                if (!subscription.stripe_subscription_id) {
                    return new Response(JSON.stringify({ error: 'No active subscription' }), {
                        status: 400,
                        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                    });
                }

                await stripe.subscriptions.update(subscription.stripe_subscription_id, {
                    cancel_at_period_end: true,
                });

                // Update local record
                const supabaseAdmin = createClient(
                    Deno.env.get('SUPABASE_URL') ?? '',
                    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
                );

                await supabaseAdmin
                    .from('subscriptions')
                    .update({ cancel_at_period_end: true })
                    .eq('user_id', user.id);

                return new Response(JSON.stringify({ success: true, message: 'Subscription will cancel at period end' }), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            case 'reactivate': {
                // Remove cancel_at_period_end flag
                if (!subscription.stripe_subscription_id) {
                    return new Response(JSON.stringify({ error: 'No active subscription' }), {
                        status: 400,
                        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                    });
                }

                await stripe.subscriptions.update(subscription.stripe_subscription_id, {
                    cancel_at_period_end: false,
                });

                // Update local record
                const supabaseAdmin = createClient(
                    Deno.env.get('SUPABASE_URL') ?? '',
                    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
                );

                await supabaseAdmin
                    .from('subscriptions')
                    .update({ cancel_at_period_end: false })
                    .eq('user_id', user.id);

                return new Response(JSON.stringify({ success: true, message: 'Subscription reactivated' }), {
                    status: 200,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }

            default:
                return new Response(JSON.stringify({ error: 'Invalid action' }), {
                    status: 400,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
        }

    } catch (err) {
        console.error('Manage subscription error:', err);
        return new Response(JSON.stringify({ error: err.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }
});

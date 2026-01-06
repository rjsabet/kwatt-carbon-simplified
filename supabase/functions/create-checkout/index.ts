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

// Get price ID based on plan and environment
function getPriceId(plan: string): string {
    const useSandbox = Deno.env.get('USE_STRIPE_SANDBOX') === 'true';

    const priceIds: { [key: string]: { test: string; live: string } } = {
        basic: {
            test: Deno.env.get('STRIPE_PRICE_ID_BASIC_TEST') ?? '',
            live: Deno.env.get('STRIPE_PRICE_ID_BASIC') ?? '',
        },
        pro: {
            test: Deno.env.get('STRIPE_PRICE_ID_PRO_TEST') ?? '',
            live: Deno.env.get('STRIPE_PRICE_ID_PRO') ?? '',
        },
    };

    const planPrices = priceIds[plan];
    if (!planPrices) {
        throw new Error(`Invalid plan: ${plan}`);
    }

    const priceId = useSandbox ? planPrices.test : planPrices.live;
    if (!priceId) {
        throw new Error(`Price ID not configured for plan: ${plan}`);
    }

    return priceId;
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

        // Parse request body first
        let body;
        try {
            body = await req.json();
        } catch (e) {
            console.error('[create-checkout] Failed to parse JSON body:', e);
            return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        const { plan, userId } = body;
        console.log(`[create-checkout] Request received. Plan: "${plan}", UserId: "${userId}"`);

        // Verify user
        let { data: { user }, error: authError } = await supabase.auth.getUser();

        if (user) {
            console.log('[create-checkout] User authenticated via session:', user.id);
        } else {
            console.log('[create-checkout] No session user found. AuthError:', authError?.message);
        }

        // Prepare Admin Client
        const supabaseAdmin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        );

        if (authError || !user) {
            if (userId) {
                // If no session but userId provided (signup flow), fetch user via Admin
                const { data: userData, error: userError } = await supabaseAdmin.auth.admin.getUserById(userId);
                if (userError || !userData.user) {
                    console.error('[create-checkout] User not found via Admin:', userId, 'Error:', userError);
                    return new Response(JSON.stringify({ error: 'User not found (Admin lookup failed)' }), {
                        status: 400,
                        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                    });
                }
                user = userData.user;
                console.log('[create-checkout] Resolved user via Admin:', user.id);
            } else {
                console.error('[create-checkout] Unauthorized: No session and no userId provided');
                return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                    status: 401,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                });
            }
        }

        const targetUserId = userId || user.id;

        if (!plan || !['basic', 'pro'].includes(plan)) {
            console.error('[create-checkout] Invalid plan received:', plan);
            return new Response(JSON.stringify({ error: `Invalid plan: "${plan}". Must be "basic" or "pro"` }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        const stripe = getStripeClient();
        let priceId;
        try {
            priceId = getPriceId(plan);
        } catch (e) {
            console.error('[create-checkout] Price ID error:', e.message);
            throw e;
        }

        // Check if user already has a Stripe customer ID
        const { data: subscription } = await supabaseAdmin
            .from('subscriptions')
            .select('stripe_customer_id')
            .eq('user_id', targetUserId)
            .single();

        let customerId = subscription?.stripe_customer_id;

        // Verify existence on Stripe if we have an ID
        if (customerId) {
            try {
                const existingCustomer = await stripe.customers.retrieve(customerId);
                if (existingCustomer.deleted) {
                    console.log('[create-checkout] Customer deleted on Stripe, creating new one.');
                    customerId = null;
                }
            } catch (err) {
                console.warn('[create-checkout] Failed to retrieve customer from Stripe (likely env mismatch), creating new one:', err.message);
                customerId = null;
            }
        }

        // Create Stripe customer if not exists or invalid
        if (!customerId) {
            console.log('[create-checkout] Creating new Stripe customer for:', user.email);
            const customer = await stripe.customers.create({
                email: user.email,
                metadata: {
                    user_id: targetUserId,
                },
            });
            customerId = customer.id;

            // Update subscription/user record with new customer ID if needed
            // Ideally we should upsert into subscriptions or wherever stripe_customer_id is stored
            // But usually manage-subscription handles this via webhook. 
            // For now, checks are done so we proceed.
        }

        // Get the site URL for redirects
        let siteUrl = Deno.env.get('SITE_URL') ?? 'http://localhost:5173';
        if (siteUrl.endsWith('/')) {
            siteUrl = siteUrl.slice(0, -1);
        }

        // Create Checkout Session
        const session = await stripe.checkout.sessions.create({
            customer: customerId,
            payment_method_types: ['card'],
            line_items: [
                {
                    price: priceId,
                    quantity: 1,
                },
            ],
            mode: 'subscription',
            success_url: `${siteUrl}/auth?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${siteUrl}/auth?checkout=canceled`,
            subscription_data: {
                metadata: {
                    user_id: targetUserId,
                    plan: plan,
                },
            },
            // Pre-fill email if possible to simplify checkout
            customer_email: customerId ? undefined : user.email,
            metadata: {
                user_id: targetUserId,
                plan: plan,
                user_email: user.email,
                user_name: user.user_metadata?.display_name || '',
            },
        });

        console.log('Created checkout session:', session.id, 'for user:', targetUserId, 'plan:', plan);

        return new Response(JSON.stringify({
            sessionId: session.id,
            url: session.url,
        }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });

    } catch (err) {
        console.error('Checkout error:', err);
        return new Response(JSON.stringify({ error: err.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }
});

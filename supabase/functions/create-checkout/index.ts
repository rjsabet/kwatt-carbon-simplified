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

        // Verify user
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) {
            return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        // Parse request body
        const { plan, userId } = await req.json();

        // Use the provided userId (for signup) or authenticated user's ID
        const targetUserId = userId || user.id;

        if (!plan || !['basic', 'pro'].includes(plan)) {
            return new Response(JSON.stringify({ error: 'Invalid plan. Must be "basic" or "pro"' }), {
                status: 400,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
        }

        const stripe = getStripeClient();
        const priceId = getPriceId(plan);

        // Check if user already has a Stripe customer ID
        const supabaseAdmin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        );

        const { data: subscription } = await supabaseAdmin
            .from('subscriptions')
            .select('stripe_customer_id')
            .eq('user_id', targetUserId)
            .single();

        let customerId = subscription?.stripe_customer_id;

        // Create Stripe customer if not exists
        if (!customerId) {
            const customer = await stripe.customers.create({
                email: user.email,
                metadata: {
                    user_id: targetUserId,
                },
            });
            customerId = customer.id;
        }

        // Get the site URL for redirects
        const siteUrl = Deno.env.get('SITE_URL') ?? 'http://localhost:5173';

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
            metadata: {
                user_id: targetUserId,
                plan: plan,
            },
            subscription_data: {
                metadata: {
                    user_id: targetUserId,
                    plan: plan,
                },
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

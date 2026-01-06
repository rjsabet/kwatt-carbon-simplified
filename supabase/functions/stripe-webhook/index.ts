import { createClient } from 'jsr:@supabase/supabase-js@2'
import Stripe from 'npm:stripe@14'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, stripe-signature',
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

function getWebhookSecret(): string {
    const useSandbox = Deno.env.get('USE_STRIPE_SANDBOX') === 'true';
    console.log('[stripe-webhook] USE_STRIPE_SANDBOX:', Deno.env.get('USE_STRIPE_SANDBOX'), '-> useSandbox:', useSandbox);

    const secret = useSandbox
        ? Deno.env.get('STRIPE_WEBHOOK_SECRET_TEST')
        : Deno.env.get('STRIPE_WEBHOOK_SECRET');

    console.log('[stripe-webhook] Using webhook secret:', useSandbox ? 'STRIPE_WEBHOOK_SECRET_TEST' : 'STRIPE_WEBHOOK_SECRET', '-> exists:', !!secret);

    if (!secret) {
        throw new Error(`Stripe webhook secret not configured. Looking for: ${useSandbox ? 'STRIPE_WEBHOOK_SECRET_TEST' : 'STRIPE_WEBHOOK_SECRET'}`);
    }

    return secret;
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
        const stripe = getStripeClient();
        const webhookSecret = getWebhookSecret();

        // Get the signature from Stripe
        const signature = req.headers.get('stripe-signature');
        if (!signature) {
            console.error('Missing stripe-signature header');
            return new Response('Missing signature', { status: 400, headers: corsHeaders });
        }

        // Get raw body for signature verification
        const body = await req.text();

        // Verify webhook signature (must use async version in Deno)
        let event: Stripe.Event;
        try {
            event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
        } catch (err) {
            const useSandbox = Deno.env.get('USE_STRIPE_SANDBOX') === 'true';
            console.error('Webhook signature verification failed:', err.message);
            console.error('Debug info - USE_STRIPE_SANDBOX:', Deno.env.get('USE_STRIPE_SANDBOX'));
            console.error('Debug info - Using secret from:', useSandbox ? 'STRIPE_WEBHOOK_SECRET_TEST' : 'STRIPE_WEBHOOK_SECRET');
            console.error('Debug info - Secret starts with:', webhookSecret?.substring(0, 10) + '...');
            return new Response(`Webhook Error: ${err.message}`, { status: 400, headers: corsHeaders });
        }

        console.log('Received Stripe event:', event.type);

        // Initialize Supabase with service role for admin operations
        const supabase = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        );

        // Handle different event types
        switch (event.type) {
            case 'checkout.session.completed': {
                const session = event.data.object as Stripe.Checkout.Session;
                console.log('Checkout completed:', session.id);

                // Get metadata from session
                const userId = session.metadata?.user_id;
                const plan = session.metadata?.plan;
                const customerId = session.customer as string;
                const subscriptionId = session.subscription as string;

                const userEmail = session.metadata?.user_email;
                const userName = session.metadata?.user_name;

                if (!userId || !plan) {
                    console.error('Missing metadata in checkout session');
                    break;
                }

                // Create or update subscription
                const { error } = await supabase
                    .from('subscriptions')
                    .upsert({
                        user_id: userId,
                        plan: plan,
                        stripe_customer_id: customerId,
                        stripe_subscription_id: subscriptionId,
                        status: 'active',
                        current_period_start: new Date().toISOString(),
                        current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
                        user_email: userEmail,
                        user_name: userName,
                    }, {
                        onConflict: 'user_id'
                    });

                if (error) {
                    console.error('Error creating subscription:', error);
                } else {
                    console.log('Subscription created for user:', userId);
                }
                break;
            }

            case 'customer.subscription.updated': {
                const subscription = event.data.object as Stripe.Subscription;
                console.log('Subscription updated:', subscription.id);

                // Map Stripe status to our status
                const statusMap: { [key: string]: string } = {
                    'active': 'active',
                    'past_due': 'past_due',
                    'canceled': 'canceled',
                    'unpaid': 'past_due',
                    'trialing': 'trialing',
                    'incomplete': 'incomplete',
                    'incomplete_expired': 'canceled',
                };

                const status = statusMap[subscription.status] || 'active';

                // Update subscription in database
                const { error } = await supabase
                    .from('subscriptions')
                    .update({
                        status: status,
                        cancel_at_period_end: subscription.cancel_at_period_end,
                        current_period_start: new Date(subscription.current_period_start * 1000).toISOString(),
                        current_period_end: new Date(subscription.current_period_end * 1000).toISOString(),
                    })
                    .eq('stripe_subscription_id', subscription.id);

                if (error) {
                    console.error('Error updating subscription:', error);
                }
                break;
            }

            case 'customer.subscription.deleted': {
                const subscription = event.data.object as Stripe.Subscription;
                console.log('Subscription deleted:', subscription.id);

                // Downgrade to preview plan
                const { error } = await supabase
                    .from('subscriptions')
                    .update({
                        plan: 'preview',
                        status: 'canceled',
                        stripe_subscription_id: null,
                    })
                    .eq('stripe_subscription_id', subscription.id);

                if (error) {
                    console.error('Error handling subscription deletion:', error);
                }
                break;
            }

            case 'invoice.payment_succeeded': {
                const invoice = event.data.object as Stripe.Invoice;
                console.log('Invoice payment succeeded:', invoice.id);

                if (invoice.subscription) {
                    // Update period dates
                    const { error } = await supabase
                        .from('subscriptions')
                        .update({
                            status: 'active',
                            current_period_start: new Date(invoice.period_start * 1000).toISOString(),
                            current_period_end: new Date(invoice.period_end * 1000).toISOString(),
                        })
                        .eq('stripe_subscription_id', invoice.subscription);

                    if (error) {
                        console.error('Error updating subscription period:', error);
                    }
                }
                break;
            }

            case 'invoice.payment_failed': {
                const invoice = event.data.object as Stripe.Invoice;
                console.log('Invoice payment failed:', invoice.id);

                if (invoice.subscription) {
                    const { error } = await supabase
                        .from('subscriptions')
                        .update({
                            status: 'past_due',
                        })
                        .eq('stripe_subscription_id', invoice.subscription);

                    if (error) {
                        console.error('Error marking subscription as past_due:', error);
                    }
                }
                break;
            }

            default:
                console.log('Unhandled event type:', event.type);
        }

        return new Response(JSON.stringify({ received: true }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });

    } catch (err) {
        console.error('Webhook error:', err);
        return new Response(JSON.stringify({ error: err.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
    }
});

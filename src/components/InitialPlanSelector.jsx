import React, { useState } from 'react';
import { PlanSelector } from './PlanSelector';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthProvider';
import { Loader, AlertCircle } from 'lucide-react';
import { useSubscription } from '../hooks/useSubscription';

export function InitialPlanSelector({ onSuccess }) {
    const { session } = useAuth();
    const { createSubscription } = useSubscription();
    const [selectedPlan, setSelectedPlan] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handlePlanSelection = async () => {
        if (!selectedPlan) {
            setError('Please select a plan to continue.');
            return;
        }

        setLoading(true);
        setError('');

        try {
            // For free plan, create subscription directly
            if (selectedPlan === 'preview') {
                const { error: subError } = await createSubscription('preview');

                if (subError) {
                    throw new Error(subError);
                }

                // Success - refresh/callback handled by useSubscription or parent
                if (onSuccess) onSuccess();

            } else {
                // For paid plans, redirect to Stripe checkout
                const { data, error: checkoutError } = await supabase.functions.invoke('create-checkout', {
                    body: {
                        plan: selectedPlan,
                        userId: session?.user?.id
                    }
                });

                if (checkoutError) throw checkoutError;

                if (data?.url) {
                    window.location.href = data.url;
                } else {
                    throw new Error('Failed to create checkout session');
                }
            }

        } catch (err) {
            console.error('Plan selection error:', err);

            let message = err.message || 'An error occurred. Please try again.';

            // Try to extract more specific error from Supabase Edge Function response
            if (err && typeof err === 'object') {
                // Often context is in err.context if using functions-js
                // But invoke() returns error objects that might obscure the body
                // If it's a FunctionsHttpError, the body might not be easily accessible 
                // without custom fetch.
                // However, let's try to see if there's a JSON body attached.
                if (err.context && err.context.json) {
                    // speculative access
                    const json = await err.context.json().catch(() => null);
                    if (json && json.error) message = json.error;
                }
            }

            setError(message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'var(--bg-primary)',
            zIndex: 2000, // High z-index to block everything
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '2rem',
            overflowY: 'auto'
        }}>
            <div style={{ maxWidth: '800px', width: '100%', textAlign: 'center' }}>
                <h1 style={{
                    fontSize: '2rem',
                    fontWeight: 600,
                    marginBottom: '1rem',
                    color: 'var(--text-primary)'
                }}>
                    Welcome to Carbon
                </h1>
                <p style={{
                    color: 'var(--text-secondary)',
                    marginBottom: '3rem',
                    fontSize: '1.125rem'
                }}>
                    Please select a plan to activate your account and start building.
                </p>

                {error && (
                    <div style={{
                        maxWidth: '500px',
                        margin: '0 auto 2rem auto',
                        padding: '1rem',
                        background: 'rgba(255, 68, 68, 0.1)',
                        border: '1px solid #ff4444',
                        borderRadius: '0.5rem',
                        color: '#ff4444',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem'
                    }}>
                        <AlertCircle size={20} />
                        {error}
                    </div>
                )}

                <div style={{ marginBottom: '3rem' }}>
                    <PlanSelector
                        selectedPlan={selectedPlan}
                        onSelectPlan={setSelectedPlan}
                        loading={loading}
                        showFreePlan={true}
                    />
                </div>

                <button
                    onClick={handlePlanSelection}
                    disabled={loading || !selectedPlan}
                    className="btn btn-primary"
                    style={{
                        padding: '1rem 3rem',
                        fontSize: '1.125rem',
                        opacity: loading || !selectedPlan ? 0.5 : 1,
                        cursor: loading || !selectedPlan ? 'not-allowed' : 'pointer'
                    }}
                >
                    {loading ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Loader size={20} className="animate-spin" />
                            Processing...
                        </div>
                    ) : (
                        selectedPlan === 'preview' ? 'Get Started for Free' : 'Continue to Payment'
                    )}
                </button>
            </div>
            <style>{`
                .animate-spin {
                    animation: spin 1s linear infinite;
                }
                @keyframes spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
            `}</style>
        </div>
    );
}

import React, { useState } from 'react';
import { X, Zap, ArrowRight, Loader } from 'lucide-react';
import { PlanSelector, PLANS } from './PlanSelector';
import { supabase } from '../lib/supabase';

const UPGRADE_REASONS = {
    token_limit: {
        title: "You've reached your generation limit",
        description: "Upgrade your plan to continue building with AI assistance."
    },
    project_limit: {
        title: "Project limit reached",
        description: "Upgrade your plan to create more projects."
    },
    deploy_feature: {
        title: "Deployment feature unavailable",
        description: "This deployment option requires a higher plan."
    },
    deploy_download: {
        title: "Download requires Basic plan",
        description: "Upgrade to Basic or higher to download your project code."
    },
    deploy_domain: {
        title: "Custom domain requires Pro plan",
        description: "Upgrade to Pro to deploy with your own custom domain."
    }
};

export function UpgradeModal({
    isOpen,
    onClose,
    reason = 'token_limit',
    currentPlan = 'preview',
    suggestedPlan = null
}) {
    const [selectedPlan, setSelectedPlan] = useState(suggestedPlan);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const reasonInfo = UPGRADE_REASONS[reason] || UPGRADE_REASONS.token_limit;

    const handleUpgrade = async () => {
        if (!selectedPlan || selectedPlan === currentPlan) {
            setError('Please select a plan to upgrade to.');
            return;
        }

        setLoading(true);
        setError('');

        try {
            const { data, error: checkoutError } = await supabase.functions.invoke('create-checkout', {
                body: { plan: selectedPlan }
            });

            if (checkoutError) throw checkoutError;

            if (data?.url) {
                window.location.href = data.url;
            } else {
                throw new Error('Failed to create checkout session');
            }
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '1rem'
        }}>
            <div style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-primary)',
                width: '100%',
                maxWidth: '600px',
                maxHeight: '90vh',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column'
            }}>
                {/* Header */}
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '1.5rem',
                    borderBottom: '1px solid var(--border-primary)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <Zap size={24} style={{ color: 'var(--accent-primary)' }} />
                        <h2 style={{
                            fontSize: '1.25rem',
                            fontWeight: 600,
                            color: 'var(--text-primary)'
                        }}>
                            Upgrade Your Plan
                        </h2>
                    </div>
                    <button
                        onClick={onClose}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                            padding: '0.25rem'
                        }}
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Content */}
                <div style={{ padding: '1.5rem' }}>
                    {/* Reason Message */}
                    <div style={{
                        background: 'rgba(119, 123, 214, 0.1)',
                        border: '1px solid rgba(119, 123, 214, 0.3)',
                        padding: '1rem',
                        marginBottom: '1.5rem'
                    }}>
                        <h3 style={{
                            fontSize: '1rem',
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                            marginBottom: '0.5rem'
                        }}>
                            {reasonInfo.title}
                        </h3>
                        <p style={{
                            fontSize: '0.875rem',
                            color: 'var(--text-secondary)',
                            margin: 0
                        }}>
                            {reasonInfo.description}
                        </p>
                    </div>

                    {/* Error Message */}
                    {error && (
                        <div style={{
                            marginBottom: '1.5rem',
                            padding: '0.75rem',
                            border: '1px solid #ff4444',
                            color: '#ff4444',
                            fontSize: '0.75rem'
                        }}>
                            {error}
                        </div>
                    )}

                    {/* Plan Selector */}
                    <PlanSelector
                        selectedPlan={selectedPlan}
                        onSelectPlan={setSelectedPlan}
                        currentPlan={currentPlan}
                        showFreePlan={false}
                    />
                </div>

                {/* Footer */}
                <div style={{
                    padding: '1.5rem',
                    borderTop: '1px solid var(--border-primary)',
                    display: 'flex',
                    gap: '1rem'
                }}>
                    <button
                        onClick={onClose}
                        style={{
                            flex: 1,
                            padding: '0.75rem',
                            background: 'transparent',
                            border: '1px solid var(--border-primary)',
                            color: 'var(--text-primary)',
                            fontSize: '0.875rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textTransform: 'uppercase',
                            letterSpacing: '0.05em'
                        }}
                    >
                        Maybe Later
                    </button>
                    <button
                        onClick={handleUpgrade}
                        disabled={loading || !selectedPlan || selectedPlan === currentPlan}
                        style={{
                            flex: 1,
                            padding: '0.75rem',
                            background: 'var(--accent-primary)',
                            border: '1px solid var(--accent-primary)',
                            color: 'var(--bg-primary)',
                            fontSize: '0.875rem',
                            fontWeight: 600,
                            cursor: loading || !selectedPlan || selectedPlan === currentPlan ? 'not-allowed' : 'pointer',
                            opacity: loading || !selectedPlan || selectedPlan === currentPlan ? 0.5 : 1,
                            textTransform: 'uppercase',
                            letterSpacing: '0.05em',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.5rem'
                        }}
                    >
                        {loading ? (
                            <Loader size={18} style={{ animation: 'spin 1s linear infinite' }} />
                        ) : (
                            <>
                                Upgrade Now
                                <ArrowRight size={18} />
                            </>
                        )}
                    </button>
                </div>
            </div>

            <style>{`
                @keyframes spin {
                    to { transform: rotate(360deg); }
                }
            `}</style>
        </div>
    );
}

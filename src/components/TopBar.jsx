import React, { useState } from 'react';
import { LogOut, CreditCard, Loader } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useNavigate } from 'react-router-dom';
import { TokenUsageBar } from './TokenUsageBar';
import { useSubscription } from '../hooks/useSubscription';
import { supabase } from '../lib/supabase';

export function TopBar() {
    const { session, signOut } = useAuth();
    const navigate = useNavigate();
    const [showDropdown, setShowDropdown] = useState(false);
    const [portalLoading, setPortalLoading] = useState(false);
    const { planDisplayInfo, subscription } = useSubscription();

    const userInitial = session?.user?.email?.[0]?.toUpperCase() || 'U';

    const handleSignOut = async () => {
        await signOut();
        navigate('/auth');
    };

    const handleManageSubscription = async () => {
        // Only paid plans can manage subscription
        if (!subscription?.stripe_customer_id) {
            return;
        }

        setPortalLoading(true);
        try {
            const { data, error } = await supabase.functions.invoke('manage-subscription', {
                body: { action: 'get_portal_url' }
            });

            if (error) throw error;
            if (data?.url) {
                window.location.href = data.url;
            }
        } catch (err) {
            console.error('Failed to open billing portal:', err);
        } finally {
            setPortalLoading(false);
        }
    };

    return (
        <header style={{
            height: '60px',
            borderBottom: '1px solid var(--border-primary)',
            background: 'var(--bg-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 2rem',
            position: 'sticky',
            top: 0,
            zIndex: 100
        }}>
            {/* Logo Section */}
            <div
                style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }}
                onClick={() => navigate('/')}
            >
                <img src="/carbon-mvp-logo.png" alt="Carbon Logo" style={{ width: '28px', height: 'auto' }} />
                <span style={{
                    fontSize: '1.25rem',
                    fontWeight: 700,
                    fontFamily: 'Chillax-Variable, sans-serif',
                    letterSpacing: '0.02em',
                    color: 'var(--text-primary)'
                }}>
                    Carbon
                </span>
            </div>

            {/* User Section */}
            <div style={{ position: 'relative' }}>
                <button
                    onClick={() => setShowDropdown(!showDropdown)}
                    style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        background: 'var(--accent-primary)',
                        color: 'var(--bg-primary)',
                        border: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '1rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        transition: 'transform 0.2s',
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.05)'}
                    onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                >
                    {userInitial}
                </button>

                {showDropdown && (
                    <>
                        <div
                            style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                            onClick={() => setShowDropdown(false)}
                        />
                        <div style={{
                            position: 'absolute',
                            top: 'calc(100% + 0.5rem)',
                            right: 0,
                            width: '200px',
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-primary)',
                            borderRadius: '4px',
                            padding: '0.5rem',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                            zIndex: 100
                        }}>
                            <div style={{
                                padding: '0.75rem',
                                borderBottom: '1px solid var(--border-primary)'
                            }}>
                                <div style={{
                                    color: 'var(--text-secondary)',
                                    fontSize: '0.875rem',
                                    wordBreak: 'break-all',
                                    marginBottom: '0.25rem'
                                }}>
                                    {session?.user?.email}
                                </div>
                                {planDisplayInfo && (
                                    <div style={{
                                        display: 'inline-block',
                                        fontSize: '0.65rem',
                                        fontWeight: 600,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.05em',
                                        padding: '0.2rem 0.5rem',
                                        background: 'var(--accent-primary)',
                                        color: 'var(--bg-primary)',
                                        borderRadius: '2px'
                                    }}>
                                        {planDisplayInfo.name} Plan
                                    </div>
                                )}
                            </div>

                            <TokenUsageBar />

                            {/* Manage Subscription - only for paid plans */}
                            {subscription?.stripe_customer_id && (
                                <button
                                    onClick={handleManageSubscription}
                                    disabled={portalLoading}
                                    style={{
                                        width: '100%',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.5rem',
                                        padding: '0.5rem 0.75rem',
                                        background: 'transparent',
                                        border: 'none',
                                        color: 'var(--text-secondary)',
                                        cursor: portalLoading ? 'wait' : 'pointer',
                                        fontSize: '0.875rem',
                                        textAlign: 'left',
                                        borderRadius: '4px',
                                        borderBottom: '1px solid var(--border-primary)',
                                        marginBottom: '0.25rem'
                                    }}
                                    onMouseEnter={(e) => !portalLoading && (e.currentTarget.style.background = 'rgba(119, 123, 214, 0.1)')}
                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                >
                                    {portalLoading ? (
                                        <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
                                    ) : (
                                        <CreditCard size={16} />
                                    )}
                                    Manage Subscription
                                </button>
                            )}

                            <button
                                onClick={handleSignOut}
                                style={{
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    padding: '0.5rem 0.75rem',
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#ff4444',
                                    cursor: 'pointer',
                                    fontSize: '0.875rem',
                                    textAlign: 'left',
                                    borderRadius: '4px'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255, 68, 68, 0.1)'}
                                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                            >
                                <LogOut size={16} />
                                Sign Out
                            </button>
                        </div>
                    </>
                )}
            </div>
        </header>
    );
}

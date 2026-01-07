import React from 'react';
import { X, Clock, Calendar } from 'lucide-react';

export function LimitReachedModal({
    isOpen,
    onClose,
    resetDate,
    resetsMonthly = true
}) {
    if (!isOpen) return null;

    const formatDate = (date) => {
        if (!date) return 'your next billing cycle';
        const d = new Date(date);
        return d.toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric'
        });
    };

    const getDaysUntilReset = (date) => {
        if (!date) return null;
        const now = new Date();
        const reset = new Date(date);
        const diffTime = reset - now;
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays > 0 ? diffDays : 0;
    };

    const daysLeft = getDaysUntilReset(resetDate);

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
                maxWidth: '420px',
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
                        <Clock size={24} style={{ color: '#facc15' }} />
                        <h2 style={{
                            fontSize: '1.25rem',
                            fontWeight: 600,
                            color: 'var(--text-primary)'
                        }}>
                            {resetsMonthly ? 'Monthly Limit Reached' : 'Generation Limit Reached'}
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
                <div style={{ padding: '2rem 1.5rem', textAlign: 'center' }}>
                    {/* Icon */}
                    <div style={{
                        width: '4rem',
                        height: '4rem',
                        background: 'rgba(250, 204, 21, 0.1)',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '0 auto 1.5rem'
                    }}>
                        <Calendar size={32} style={{ color: '#facc15' }} />
                    </div>

                    <h3 style={{
                        fontSize: '1.125rem',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        marginBottom: '0.75rem'
                    }}>
                        {resetsMonthly
                            ? "You've used all your generations this month"
                            : "You've used all your available generations"}
                    </h3>

                    <p style={{
                        fontSize: '0.875rem',
                        color: 'var(--text-secondary)',
                        marginBottom: '1.5rem',
                        lineHeight: 1.6
                    }}>
                        {resetsMonthly ? (
                            <>
                                Your generation limit resets on <strong style={{ color: 'var(--text-primary)' }}>{formatDate(resetDate)}</strong>.
                                {daysLeft !== null && daysLeft > 0 && (
                                    <span> That's {daysLeft} day{daysLeft !== 1 ? 's' : ''} from now.</span>
                                )}
                            </>
                        ) : (
                            <>
                                Your free preview tokens have been fully used. Upgrade to a paid plan to continue generating.
                            </>
                        )}
                    </p>

                    {/* Info Box */}
                    <div style={{
                        background: 'var(--bg-tertiary)',
                        border: '1px solid var(--border-primary)',
                        padding: '1rem',
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary)',
                        textAlign: 'left'
                    }}>
                        <strong style={{ color: 'var(--text-primary)' }}>Pro Plan Benefits:</strong>
                        <ul style={{
                            margin: '0.5rem 0 0',
                            paddingLeft: '1.25rem'
                        }}>
                            <li>3 million tokens per month</li>
                            <li>Up to 5 projects</li>
                            <li>All deployment features</li>
                        </ul>
                    </div>
                </div>

                {/* Footer */}
                <div style={{
                    padding: '1.5rem',
                    borderTop: '1px solid var(--border-primary)'
                }}>
                    <button
                        onClick={onClose}
                        style={{
                            width: '100%',
                            padding: '0.75rem',
                            background: 'var(--accent-primary)',
                            border: '1px solid var(--accent-primary)',
                            color: 'var(--bg-primary)',
                            fontSize: '0.875rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textTransform: 'uppercase',
                            letterSpacing: '0.05em'
                        }}
                    >
                        OK, Got It
                    </button>
                </div>
            </div>
        </div>
    );
}

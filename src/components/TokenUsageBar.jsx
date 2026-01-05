import React from 'react';
import { useSubscription } from '../hooks/useSubscription';

/**
 * TokenUsageBar - Displays token usage as a thin progress bar with plan-based limits
 */
export function TokenUsageBar() {
    const {
        subscription,
        limits,
        usage,
        loading,
        planDisplayInfo,
        getTokensUsedPercentage,
        getTokensRemaining
    } = useSubscription();

    if (loading) {
        return (
            <div style={{
                padding: '0.5rem 0.75rem',
                borderTop: '1px solid var(--border-primary)',
                fontSize: '0.7rem',
                color: 'var(--text-muted)'
            }}>
                Loading usage...
            </div>
        );
    }

    // If no subscription, show a default state
    if (!subscription || !limits) {
        return (
            <div style={{
                padding: '0.5rem 0.75rem',
                borderTop: '1px solid var(--border-primary)',
                fontSize: '0.7rem',
                color: 'var(--text-muted)'
            }}>
                No subscription
            </div>
        );
    }

    const percentage = getTokensUsedPercentage();
    const remaining = getTokensRemaining();

    // Color coding based on usage
    let barColor = 'var(--accent-primary)'; // Purple - normal
    if (percentage >= 95) {
        barColor = '#ef4444'; // Red - critical
    } else if (percentage >= 80) {
        barColor = '#facc15'; // Yellow - warning
    }

    // Format token display
    const formatTokens = (tokens) => {
        if (tokens >= 1000000) {
            return `${(tokens / 1000000).toFixed(1)}M`;
        } else if (tokens >= 1000) {
            return `${(tokens / 1000).toFixed(0)}k`;
        }
        return tokens.toLocaleString();
    };

    return (
        <div style={{
            padding: '0.5rem 0.75rem',
            borderTop: '1px solid var(--border-primary)'
        }}>
            {/* Header with plan name and usage */}
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.7rem',
                color: 'var(--text-muted)',
                marginBottom: '0.25rem'
            }}>
                <span>Token Usage</span>
                <span>
                    {formatTokens(usage.currentTokens)} / {formatTokens(limits.monthly_tokens)}
                </span>
            </div>

            {/* Progress bar */}
            <div style={{
                height: '3px',
                background: 'var(--bg-tertiary)',
                overflow: 'hidden'
            }}>
                <div style={{
                    height: '100%',
                    width: `${percentage}%`,
                    background: barColor,
                    transition: 'width 0.3s ease, background 0.3s ease'
                }} />
            </div>

            {/* Remaining tokens */}
            <div style={{
                fontSize: '0.65rem',
                color: percentage >= 95 ? '#ef4444' : 'var(--text-muted)',
                marginTop: '0.25rem'
            }}>
                {percentage >= 100 ? (
                    <span style={{ color: '#ef4444' }}>Limit reached</span>
                ) : (
                    <span>{formatTokens(remaining)} remaining</span>
                )}
            </div>

            {/* Plan badge */}
            <div style={{
                fontSize: '0.6rem',
                color: 'var(--accent-primary)',
                marginTop: '0.25rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
            }}>
                <span>{planDisplayInfo?.name || 'Preview'} Plan</span>
                <span style={{ color: 'var(--text-muted)' }}>
                    {planDisplayInfo?.tokenDescription || 'Smaller limits'}
                </span>
            </div>
        </div>
    );
}

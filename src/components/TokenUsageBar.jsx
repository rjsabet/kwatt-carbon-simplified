import React from 'react';
import { useTokenUsage } from '../hooks/useTokenUsage';

/**
 * TokenUsageBar - Displays token usage as a thin progress bar
 */
export function TokenUsageBar() {
    const { usage, loading } = useTokenUsage();

    // Unlimited during development - show as informational only
    // Using 1M tokens as visual scale
    const DISPLAY_MAX = 1000000;
    const percentage = Math.min((usage.total / DISPLAY_MAX) * 100, 100);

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

    return (
        <div style={{
            padding: '0.5rem 0.75rem',
            borderTop: '1px solid var(--border-primary)'
        }}>
            {/* Header with total */}
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.7rem',
                color: 'var(--text-muted)',
                marginBottom: '0.25rem'
            }}>
                <span>Token Usage</span>
                <span>{usage.total.toLocaleString()} tokens</span>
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
                    background: 'var(--accent-primary)',
                    transition: 'width 0.3s ease'
                }} />
            </div>

            {/* Input/Output breakdown */}
            <div style={{
                fontSize: '0.65rem',
                color: 'var(--text-muted)',
                marginTop: '0.25rem',
                display: 'flex',
                gap: '0.75rem'
            }}>
                <span>In: {usage.input.toLocaleString()}</span>
                <span>Out: {usage.output.toLocaleString()}</span>
            </div>

            {/* Unlimited badge */}
            <div style={{
                fontSize: '0.6rem',
                color: 'var(--accent-primary)',
                marginTop: '0.25rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em'
            }}>
                Unlimited (Dev)
            </div>
        </div>
    );
}

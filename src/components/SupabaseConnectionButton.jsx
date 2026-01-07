import React from 'react';
import { Database, Lock, Check } from 'lucide-react';

/**
 * SupabaseConnectionButton - Allows users to connect their Supabase project
 *
 * Pro users can:
 * - Connect their existing Supabase project via OAuth
 * - Auto-populate VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
 * - Generate supabase/ folder structure for migrations and functions
 */
export function SupabaseConnectionButton({
    isConnected = false,
    onConnect,
    disabled = false,
    isPro = false
}) {
    const handleClick = () => {
        if (disabled) return;
        if (!isPro) {
            // Could trigger upgrade modal here
            return;
        }
        if (onConnect) {
            onConnect();
        }
    };

    // Determine tooltip text
    let tooltipText = null;
    if (!isPro) {
        tooltipText = 'Pro Plan Required';
    } else if (isConnected) {
        tooltipText = 'Click to manage database connection';
    }

    return (
        <div className="tooltip-trigger">
            <button
                onClick={handleClick}
                disabled={disabled}
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.75rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-primary)',
                    background: isConnected
                        ? 'rgba(34, 197, 94, 0.1)'
                        : 'var(--bg-secondary)',
                    color: disabled
                        ? 'var(--text-muted)'
                        : isConnected
                            ? '#22c55e'
                            : 'var(--text-primary)',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: disabled ? 0.5 : 1,
                    fontSize: '0.875rem',
                    fontWeight: 500,
                    transition: 'all 0.2s ease',
                }}
            >
                {isConnected ? (
                    <>
                        <Check size={16} />
                        <span>Database Connected</span>
                    </>
                ) : (
                    <>
                        <Database size={16} />
                        <span>Connect Database</span>
                        {!isPro && <Lock size={12} style={{ marginLeft: '0.25rem' }} />}
                    </>
                )}
            </button>

            {tooltipText && (
                <span className="tooltip tooltip-bottom">{tooltipText}</span>
            )}
        </div>
    );
}

export default SupabaseConnectionButton;

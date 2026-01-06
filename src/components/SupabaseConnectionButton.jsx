import React, { useState } from 'react';
import { Database, Lock, Check } from 'lucide-react';

/**
 * SupabaseConnectionButton - Allows users to connect their Supabase project
 *
 * Currently grayed out until Supabase Partner API access is approved.
 * When enabled, this will allow Pro users to:
 * - Connect their existing Supabase project via OAuth
 * - Auto-populate VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
 * - Generate supabase/ folder structure for migrations and functions
 */
export function SupabaseConnectionButton({
    isConnected = false,
    onConnect,
    disabled = true, // Grayed out by default until Partner API approved
    isPro = false
}) {
    const [showTooltip, setShowTooltip] = useState(false);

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

    return (
        <div
            style={{ position: 'relative', display: 'inline-block' }}
            onMouseEnter={() => setShowTooltip(true)}
            onMouseLeave={() => setShowTooltip(false)}
        >
            <button
                onClick={handleClick}
                disabled={disabled}
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.75rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-primary, #374151)',
                    background: isConnected
                        ? 'rgba(34, 197, 94, 0.1)'
                        : 'var(--bg-secondary, #1f2937)',
                    color: disabled
                        ? 'var(--text-muted, #6b7280)'
                        : isConnected
                            ? '#22c55e'
                            : 'var(--text-primary, #f3f4f6)',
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
                        <span>Supabase Connected</span>
                    </>
                ) : (
                    <>
                        <Database size={16} />
                        <span>Connect Supabase</span>
                        {disabled && <Lock size={12} style={{ marginLeft: '0.25rem' }} />}
                    </>
                )}
            </button>

            {/* Tooltip */}
            {showTooltip && disabled && (
                <div
                    style={{
                        position: 'absolute',
                        top: '100%',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        marginTop: '0.5rem',
                        padding: '0.5rem 0.75rem',
                        background: 'var(--bg-tertiary, #111827)',
                        border: '1px solid var(--border-primary, #374151)',
                        borderRadius: '6px',
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary, #9ca3af)',
                        whiteSpace: 'nowrap',
                        zIndex: 1000,
                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
                    }}
                >
                    Coming Soon - Database Connection via Supabase
                </div>
            )}

            {/* Pro badge tooltip */}
            {showTooltip && !disabled && !isPro && (
                <div
                    style={{
                        position: 'absolute',
                        top: '100%',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        marginTop: '0.5rem',
                        padding: '0.5rem 0.75rem',
                        background: 'var(--bg-tertiary, #111827)',
                        border: '1px solid var(--border-primary, #374151)',
                        borderRadius: '6px',
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary, #9ca3af)',
                        whiteSpace: 'nowrap',
                        zIndex: 1000,
                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
                    }}
                >
                    Pro Plan Required
                </div>
            )}
        </div>
    );
}

export default SupabaseConnectionButton;

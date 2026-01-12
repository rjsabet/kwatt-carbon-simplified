import React from 'react';
import { Check, X } from 'lucide-react';

const PLANS = [
    {
        id: 'preview',
        name: 'Preview',
        price: 'FREE',
        priceSubtext: '',
        features: [
            { text: '1 project', included: true },
            { text: 'Low generation limit', included: true },
            { text: 'Download project', included: false },
            { text: 'Custom domain deployment', included: false }
        ],
        recommended: false
    },
    {
        id: 'basic',
        name: 'Basic',
        price: '$7.99',
        priceSubtext: '/month',
        features: [
            { text: '1 project', included: true },
            { text: 'Higher generation limit', included: true },
            { text: 'Download project', included: true },
            { text: 'Custom domain deployment', included: false }
        ],
        recommended: false
    },
    {
        id: 'pro',
        name: 'Pro',
        price: '$15.99',
        priceSubtext: '/month',
        features: [
            { text: 'Up to 5 projects', included: true },
            { text: 'Very high generation limit', included: true },
            { text: 'Download project', included: true },
            { text: 'Custom domain deployment', included: true }
        ],
        recommended: false
    }
];

export function PlanSelector({
    selectedPlan,
    onSelectPlan,
    currentPlan = null,
    showFreePlan = true,
    loading = false,
    compact = false
}) {
    const plansToShow = showFreePlan ? PLANS : PLANS.filter(p => p.id !== 'preview');

    return (
        <>
        <style>{`
            .plan-selector-grid {
                display: ${compact ? 'flex' : 'grid'};
                grid-template-columns: repeat(${plansToShow.length}, 1fr);
                flex-direction: ${compact ? 'row' : 'initial'};
                overflow-x: ${compact ? 'auto' : 'visible'};
                padding-bottom: ${compact ? '1rem' : '0'};
                gap: 1rem;
                width: 100%;
                scroll-snap-type: ${compact ? 'x mandatory' : 'none'};
            }

            @media (max-width: 768px) {
                .plan-selector-grid {
                    grid-template-columns: 1fr !important;
                    max-height: 60vh;
                    overflow-y: auto;
                    padding: 0.5rem;
                }
            }
        `}</style>
        <div className="plan-selector-grid">
            {plansToShow.map((plan) => {
                const isSelected = selectedPlan === plan.id;
                const isCurrent = currentPlan === plan.id;
                const isDisabled = isCurrent || loading;

                return (
                    <div
                        key={plan.id}
                        onClick={() => !isDisabled && onSelectPlan(plan.id)}
                        style={{
                            padding: compact ? '1rem' : '1.5rem',
                            border: `1px solid ${isSelected ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                            background: isSelected ? 'rgba(119, 123, 214, 0.1)' : 'var(--bg-tertiary)',
                            cursor: isDisabled ? 'default' : 'pointer',
                            opacity: isDisabled && !isCurrent ? 0.5 : 1,
                            transition: 'all 0.2s',
                            position: 'relative',
                            minWidth: compact ? '280px' : 'auto',
                            scrollSnapAlign: compact ? 'start' : 'none'
                        }}
                    >
                        {/* Recommended Badge */}
                        {plan.recommended && !compact && (
                            <div style={{
                                position: 'absolute',
                                top: '-0.75rem',
                                left: '50%',
                                transform: 'translateX(-50%)',
                                background: 'var(--accent-primary)',
                                color: 'var(--bg-primary)',
                                padding: '0.25rem 0.75rem',
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                letterSpacing: '0.1em'
                            }}>
                                Recommended
                            </div>
                        )}

                        {/* Current Plan Badge */}
                        {isCurrent && (
                            <div style={{
                                position: 'absolute',
                                top: '-0.75rem',
                                left: '50%',
                                transform: 'translateX(-50%)',
                                background: 'var(--text-muted)',
                                color: 'var(--text-primary)',
                                padding: '0.25rem 0.75rem',
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                letterSpacing: '0.1em'
                            }}>
                                Current Plan
                            </div>
                        )}

                        {/* Plan Name */}
                        <h3 style={{
                            fontSize: compact ? '1rem' : '1.25rem',
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                            marginBottom: '0.5rem',
                            marginTop: (plan.recommended || isCurrent) && !compact ? '0.5rem' : 0
                        }}>
                            {plan.name}
                        </h3>

                        {/* Price */}
                        <div style={{
                            marginBottom: compact ? '0.75rem' : '1rem'
                        }}>
                            <span style={{
                                fontSize: compact ? '1.5rem' : '2rem',
                                fontWeight: 700,
                                color: 'var(--accent-primary)'
                            }}>
                                {plan.price}
                            </span>
                            <span style={{
                                fontSize: '0.875rem',
                                color: 'var(--text-secondary)',
                                marginLeft: '0.25rem'
                            }}>
                                {plan.priceSubtext}
                            </span>
                        </div>

                        {/* Features */}
                        <ul style={{
                            listStyle: 'none',
                            padding: 0,
                            margin: 0,
                            marginBottom: compact ? '0.75rem' : '1.5rem'
                        }}>
                            {plan.features.map((feature, idx) => (
                                <li key={idx} style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    marginBottom: '0.5rem',
                                    fontSize: compact ? '0.75rem' : '0.875rem',
                                    color: feature.included ? 'var(--text-secondary)' : 'var(--text-muted)'
                                }}>
                                    {feature.included ? (
                                        <Check size={14} style={{ color: 'var(--accent-secondary)', flexShrink: 0 }} />
                                    ) : (
                                        <X size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                                    )}
                                    <span style={{ textDecoration: feature.included ? 'none' : 'line-through' }}>
                                        {feature.text}
                                    </span>
                                </li>
                            ))}
                        </ul>

                        {/* Select Button */}
                        {!isCurrent && (
                            <button
                                disabled={isDisabled}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (!isDisabled) onSelectPlan(plan.id);
                                }}
                                style={{
                                    width: '100%',
                                    padding: compact ? '0.5rem' : '0.75rem',
                                    background: isSelected ? 'var(--accent-primary)' : 'transparent',
                                    border: `1px solid ${isSelected ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                                    color: isSelected ? 'var(--bg-primary)' : 'var(--text-primary)',
                                    fontSize: '0.875rem',
                                    fontWeight: 600,
                                    cursor: isDisabled ? 'not-allowed' : 'pointer',
                                    transition: 'all 0.2s',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.05em'
                                }}
                            >
                                {isSelected ? 'Selected' : 'Select Plan'}
                            </button>
                        )}

                        {isCurrent && (
                            <div style={{
                                width: '100%',
                                padding: compact ? '0.5rem' : '0.75rem',
                                background: 'var(--bg-secondary)',
                                border: '1px solid var(--border-primary)',
                                color: 'var(--text-muted)',
                                fontSize: '0.875rem',
                                fontWeight: 600,
                                textAlign: 'center',
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em'
                            }}>
                                Current Plan
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
        </>
    );
}

// Export plan data for use elsewhere
export { PLANS };

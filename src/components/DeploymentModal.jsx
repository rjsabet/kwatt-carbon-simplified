import React, { useState, useEffect } from 'react';
import { X, Globe, Download, CreditCard, CheckCircle, Loader, Copy, AlertCircle, ArrowRight, Lock } from 'lucide-react';
import { initiateHosting, checkDeploymentStatus, finalizeDeployment, RateLimitError } from '../utils/deployment';
import JSZip from 'jszip';
import './DeploymentModal.css';
import { useSubscription } from '../hooks/useSubscription';
import { UpgradeModal } from './UpgradeModal';
import { mergeWithTemplate } from '../utils/viteProjectTemplate';

export function DeploymentModal({ isOpen, onClose, projectId, files, projectName, supabaseConfig }) {
    const [step, setStep] = useState('DOMAIN_SELECTION'); // DOMAIN_SELECTION, HOSTING_INPUT, PROVISIONING, INSTRUCTIONS, POLLING, SUCCESS
    const [plan, setPlan] = useState(null);
    const [domain, setDomain] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [awsData, setAwsData] = useState(null); // { nameservers, validationRecord }
    const [pollStatus, setPollStatus] = useState(null);
    const [deployedUrl, setDeployedUrl] = useState(null);
    const [furthestStepReachedIndex, setFurthestStepReachedIndex] = useState(0);
    const [pollStartTime, setPollStartTime] = useState(null);
    const [showUpgradeModal, setShowUpgradeModal] = useState(false);
    const [upgradeReason, setUpgradeReason] = useState('deploy_feature');
    const [rateLimitInfo, setRateLimitInfo] = useState(null);

    const { subscription, canDeploy } = useSubscription();

    const STEPS = [
        { id: 'DOMAIN_SELECTION', label: 'Domain/Hosting' },
        { id: 'DNS_CONFIG', label: 'DNS/Config' },
        { id: 'POLLING', label: 'Verify' },
    ];
    // Add success as a "virtual" completion state or keep pending?
    // Let's map steps to index.

    const getCurrentStepIndex = () => {
        if (step === 'SUCCESS') return STEPS.length;
        if (step === 'FINALIZING') return 2; // Treat as Verify
        if (step === 'INSTRUCTIONS') return 1; // Map INSTRUCTIONS to DNS/Config (index 1)
        if (step === 'HOSTING_INPUT') return 1; // Map HOSTING_INPUT to DNS/Config (index 1)
        if (step === 'POLLING' || step === 'POLLING_TIMEOUT' || step === 'DNS_MISMATCH') return 2;
        return 0; // DOMAIN_SELECTION
    };

    const currentStepIndex = getCurrentStepIndex();

    // Update furthest step reached
    useEffect(() => {
        if (currentStepIndex > furthestStepReachedIndex) {
            setFurthestStepReachedIndex(currentStepIndex);
        }
    }, [currentStepIndex, furthestStepReachedIndex]);

    const handleStepClick = (index) => {
        // Allow navigation if step is within reached range
        if (index <= furthestStepReachedIndex) {
            const targetStepId = STEPS[index].id;

            // Special handling for shared steps (HOSTING_INPUT/INSTRUCTIONS are both DNS_CONFIG)
            if (targetStepId === 'DNS_CONFIG') {
                // Determine which sub-step to go to
                if (awsData) {
                    setStep('INSTRUCTIONS');
                } else {
                    setStep('HOSTING_INPUT');
                }
            } else {
                setStep(targetStepId);
            }
        }
    };

    // Download Handler - creates a complete Vite React project
    const handleDownload = async () => {
        // Check if user can download
        if (!canDeploy('download')) {
            setUpgradeReason('deploy_download');
            setShowUpgradeModal(true);
            return;
        }

        try {
            const zip = new JSZip();

            // Merge user files with Vite template for a complete project
            const allFiles = mergeWithTemplate(files, projectName, supabaseConfig);

            // Add all files to zip
            Object.entries(allFiles).forEach(([path, content]) => {
                zip.file(path, content);
            });

            const content = await zip.generateAsync({ type: "blob" });

            // Trigger download
            const url = window.URL.createObjectURL(content);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${(projectName || 'project').toLowerCase().replace(/\s+/g, '-')}.zip`;
            a.click();
            window.URL.revokeObjectURL(url);
            onClose();
        } catch (err) {
            console.error("Download failed", err);
            setError("Failed to create zip file.");
        }
    };

    // Handle domain selection with permission check
    const handleDomainSelection = () => {
        if (!canDeploy('domain')) {
            setUpgradeReason('deploy_domain');
            setShowUpgradeModal(true);
            return;
        }
        setStep('HOSTING_INPUT');
    };

    const handleHostingSubmit = async () => {
        if (!domain) return setError("Domain is required");
        setLoading(true);
        setError(null);
        setRateLimitInfo(null);
        try {
            // 1. Initiate Hosting (Mock Payment + S3/ACM/Zone)
            const result = await initiateHosting(projectId, domain, plan, files);
            setAwsData(result);
            setStep('INSTRUCTIONS');
        } catch (err) {
            console.error(err);

            // Handle rate limit errors
            if (err instanceof RateLimitError) {
                setError(`${err.message} (${err.used}/${err.dailyLimit} used today)`);
                setRateLimitInfo({
                    used: err.used,
                    limit: err.dailyLimit,
                    resetAt: err.resetAt
                });
            } else if (err.message?.includes('PLAN_LIMIT') || err.message?.includes('Pro subscription')) {
                setUpgradeReason('deploy_domain');
                setShowUpgradeModal(true);
            } else {
                setError(err.message || "Failed to initiate hosting");
            }
        } finally {
            setLoading(false);
        }
    };

    // Polling Effect
    useEffect(() => {
        let interval;
        if (step === 'POLLING') {
            interval = setInterval(async () => {
                try {
                    const statusData = await checkDeploymentStatus(projectId);
                    setPollStatus(statusData);

                    // If we get validation record late
                    if (statusData.validationRecord && !awsData.validationRecord) {
                        setAwsData(prev => ({ ...prev, validationRecord: statusData.validationRecord }));
                    }

                    if (statusData.status === 'dns_mismatch') {
                        clearInterval(interval);
                        setStep('DNS_MISMATCH');
                    }
                    if (statusData.status === 'ready_to_finalize') {
                        clearInterval(interval);
                        // Trigger Finalize
                        setStep('FINALIZING');
                    }
                    if (statusData.status === 'live') { // Already live
                        clearInterval(interval);
                        setDeployedUrl(`https://${domain}`);
                        setStep('SUCCESS');
                    }
                } catch (err) {
                    console.error("Polling error", err);
                }
            }, 5000);
        } else {
            setPollStartTime(null);
        }
        return () => clearInterval(interval);
    }, [step, projectId, domain, awsData, pollStartTime]);

    // Timeout Check
    useEffect(() => {
        let timeoutInterval;
        if (step === 'POLLING') {
            if (!pollStartTime) setPollStartTime(Date.now());

            timeoutInterval = setInterval(() => {
                if (pollStartTime && (Date.now() - pollStartTime > 180000)) { // 3 minutes
                    setStep('POLLING_TIMEOUT');
                }
            }, 1000);
        }
        return () => clearInterval(timeoutInterval);
    }, [step, pollStartTime]);

    const handleFinalize = async () => {
        setLoading(true);
        try {
            const result = await finalizeDeployment(projectId);
            setDeployedUrl(result.url);
            setStep('SUCCESS');
        } catch (err) {
            console.error(err);
            setError("Finalization failed: " + err.message);
            // Go back to polling?
            setStep('POLLING');
        } finally {
            setLoading(false);
        }
    };

    // Trigger Finalize automatically when entering FINALIZING state
    useEffect(() => {
        if (step === 'FINALIZING') {
            handleFinalize();
        }
    }, [step]);


    if (!isOpen) return null;

    return (
        <div className="deploy-modal-overlay">
            <div className="deploy-modal-container">

                {/* Header */}
                <div className="deploy-modal-header">
                    <h2 className="deploy-modal-title">Deploy Application</h2>
                    <button onClick={onClose} className="deploy-close-btn">
                        <X size={20} />
                    </button>
                </div>

                {/* Stepper */}
                <div className="deploy-stepper">
                    <div className="deploy-progress-bg">
                        <div
                            className="deploy-progress-fill"
                            style={{ width: `${(currentStepIndex / (STEPS.length - 1)) * 100}%` }}
                        ></div>
                    </div>
                    {STEPS.map((s, index) => {
                        const isCompleted = index < currentStepIndex;
                        const isActive = index === currentStepIndex;
                        const isClickable = index <= furthestStepReachedIndex;
                        return (
                            <div
                                key={s.id}
                                className={`deploy-step ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}`}
                                onClick={() => isClickable && handleStepClick(index)}
                                style={{ cursor: isClickable ? 'pointer' : 'default' }}
                            >
                                <div className="deploy-step-circle">
                                    {isCompleted ? <CheckCircle size={14} /> : (index + 1)}
                                </div>
                                <span className="deploy-step-label">{s.label}</span>
                            </div>
                        );
                    })}
                </div>

                {/* Content */}
                <div className="deploy-modal-content">
                    {error && (
                        <div className="deploy-error-box">
                            <AlertCircle size={20} />
                            {error}
                        </div>
                    )}

                    {rateLimitInfo && (
                        <div className="deploy-rate-limit-banner" style={{
                            background: 'rgba(239, 68, 68, 0.1)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            borderRadius: '8px',
                            padding: '1rem',
                            marginBottom: '1rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem'
                        }}>
                            <AlertCircle style={{ color: '#ef4444', flexShrink: 0 }} size={20} />
                            <div>
                                <p style={{ fontWeight: 500, color: '#fecaca', marginBottom: '0.25rem' }}>
                                    Daily Deployment Limit Reached
                                </p>
                                <p style={{ fontSize: '0.875rem', color: '#9ca3af' }}>
                                    You've used {rateLimitInfo.used} of {rateLimitInfo.limit} deployments today.
                                    {rateLimitInfo.resetAt && ` Limit resets ${new Date(rateLimitInfo.resetAt).toLocaleString()}.`}
                                </p>
                            </div>
                        </div>
                    )}

                    {step === 'DOMAIN_SELECTION' && (
                        <div className="deploy-grid">
                            {/* Existing Domain */}
                            <SelectionCard
                                title="Use Existing Domain"
                                subtitle={canDeploy('domain') ? "Configure your DNS" : "Pro Plan Required"}
                                description="I already own a domain name."
                                icon={<Globe size={32} style={{ color: canDeploy('domain') ? 'var(--accent-primary)' : 'var(--text-muted)', marginBottom: '1rem' }} />}
                                onClick={handleDomainSelection}
                                locked={!canDeploy('domain')}
                            />
                            {/* Need a Domain - Coming Soon, domain brokering under development
                            <SelectionCard
                                title="Get a New Domain"
                                subtitle="Coming Soon"
                                description="I need to buy a domain name."
                                disabled={true}
                                icon={<CreditCard size={32} style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }} />}
                                onClick={() => {}}
                            />
                            */}
                            {/* Download Project */}
                            <SelectionCard
                                title="Download Project"
                                subtitle={canDeploy('download') ? "Self-Host" : "Basic Plan Required"}
                                description="Download zip and host yourself."
                                icon={<Download size={32} style={{ color: canDeploy('download') ? 'var(--text-secondary)' : 'var(--text-muted)', marginBottom: '1rem' }} />}
                                onClick={handleDownload}
                                locked={!canDeploy('download')}
                            />
                        </div>
                    )}

                    {step === 'HOSTING_INPUT' && (
                        <div className="deploy-step-container">
                            <div className="deploy-input-group">
                                <label className="deploy-label">Custom Domain</label>
                                <input
                                    type="text"
                                    placeholder="example.com"
                                    value={domain}
                                    onChange={e => setDomain(e.target.value)}
                                    className="deploy-input"
                                />
                            </div>

                            {/* Removed Payment UI */}

                            <button
                                onClick={handleHostingSubmit}
                                disabled={loading}
                                className="deploy-btn-primary"
                                style={{ marginBottom: '1rem' }}
                            >
                                {loading ? <Loader className="animate-spin" size={20} /> : <>Continue to DNS <ArrowRight size={18} /></>}
                            </button>

                            <p className="deploy-center-text" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                By continuing, you agree to our <a href="#" className="underline hover:text-white">Privacy Policy</a> and <a href="#" className="underline hover:text-white">Terms of Usage</a>.
                            </p>
                        </div>
                    )}

                    {step === 'INSTRUCTIONS' && awsData && (
                        <div className="deploy-step-container" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                            <div className="deploy-center-text">
                                <h3 className="deploy-modal-title" style={{ fontSize: '1.1rem' }}>Configure Your Domain</h3>
                                <p className="plan-desc" style={{ marginBottom: '1rem' }}>
                                    Head to where you've purchased your domain name and update the name servers. We've provided quick links below to how to do it for popular domain providers.
                                </p>

                                <div style={{ display: 'flex', justifyContent: 'center', gap: '1.5rem', marginBottom: '0.5rem' }}>
                                    {[
                                        { name: 'GoDaddy', url: 'https://www.godaddy.com/help/change-nameservers-for-my-domains-664', domain: 'godaddy.com' },
                                        { name: 'Namecheap', url: 'https://www.namecheap.com/support/knowledgebase/article.aspx/767/10/how-to-change-dns-for-a-domain/', domain: 'namecheap.com' },
                                        { name: 'Squarespace', url: 'https://support.squarespace.com/hc/en-us/articles/206542058', domain: 'squarespace.com' },
                                        { name: 'Cloudflare', url: 'https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/', domain: 'cloudflare.com' },
                                    ].map(r => (
                                        <a
                                            key={r.name}
                                            href={r.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={`How to update DNS on ${r.name}`}
                                            className="opacity-70 hover:opacity-100 transition-opacity"
                                            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', textDecoration: 'none' }}
                                        >
                                            <img src={`https://www.google.com/s2/favicons?domain=${r.domain}&sz=32`} alt={r.name} style={{ width: '24px', height: '24px', borderRadius: '4px' }} />
                                            <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 500 }}>{r.name}</span>
                                        </a>
                                    ))}
                                </div>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                <InstructionBox title="1. Update Name Servers" copyValue={awsData.nameservers?.join('\n')}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
                                        {awsData.nameservers?.map((ns, i) => (
                                            <code key={i} className="deploy-code-block">{ns}</code>
                                        ))}
                                    </div>
                                </InstructionBox>

                                {awsData.validationRecord ? (
                                    <InstructionBox title="2. Add CNAME Record" copyValue={`${awsData.validationRecord.Name}\n${awsData.validationRecord.Value}`}>
                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '0.5rem' }}>
                                            <div>
                                                <span className="deploy-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>NAME</span>
                                                <code className="deploy-code-block" style={{ color: '#86efac' }}>{awsData.validationRecord.Name}</code>
                                            </div>
                                            <div>
                                                <span className="deploy-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>VALUE</span>
                                                <code className="deploy-code-block" style={{ color: '#86efac' }}>{awsData.validationRecord.Value}</code>
                                            </div>
                                        </div>
                                    </InstructionBox>
                                ) : (
                                    <div className="deploy-error-box" style={{ borderColor: 'rgba(234, 179, 8, 0.3)', backgroundColor: 'rgba(234, 179, 8, 0.1)', color: '#fde047' }}>
                                        <Loader size={14} className="animate-spin" /> Fetching SSL Validation Record...
                                    </div>
                                )}
                            </div>

                            <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                                <button
                                    onClick={() => setStep('HOSTING_INPUT')}
                                    className="deploy-btn-secondary"
                                    style={{ flex: 1 }}
                                >
                                    Back
                                </button>
                                <button
                                    onClick={() => setStep('POLLING')}
                                    className="deploy-btn-primary"
                                    style={{ flex: 1 }}
                                >
                                    I've updated my DNS records
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 'POLLING' && (
                        <div className="deploy-spinner-container">
                            <div style={{ position: 'relative', display: 'inline-block', marginBottom: '1.5rem' }}>
                                <div className="deploy-spinner"></div>
                                <Globe style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', color: '#3b82f6' }} size={24} />
                            </div>
                            <h3 className="deploy-modal-title" style={{ marginBottom: '0.5rem' }}>Verifying Configuration...</h3>
                            <p className="plan-desc" style={{ marginBottom: '1.5rem', maxWidth: '300px', margin: '0 auto 1.5rem' }}>
                                We are checking your DNS propagation and SSL certificate status. This can take a few minutes.
                            </p>

                            {/* Debug Status View */}
                            <div style={{ textAlign: 'left', backgroundColor: 'rgba(0,0,0,0.5)', padding: '1rem', borderRadius: '8px', fontSize: '0.75rem', fontFamily: 'monospace', color: '#9ca3af', maxWidth: '300px', margin: '0 auto' }}>
                                <p>Certificate: <span style={{ color: pollStatus?.certStatus === 'ISSUED' ? '#4ade80' : '#facc15' }}>{pollStatus?.certStatus || 'PENDING'}</span></p>
                                <p>DNS: <span>Waiting...</span></p>
                            </div>

                            <button
                                onClick={() => setStep('INSTRUCTIONS')}
                                className="deploy-btn-secondary"
                                style={{ marginTop: '1.5rem', width: 'auto', padding: '0.5rem 1.5rem', fontSize: '0.875rem' }}
                            >
                                Review DNS Settings
                            </button>
                        </div>
                    )}

                    {step === 'POLLING_TIMEOUT' && (
                        <div className="deploy-spinner-container">
                            <div className="deploy-error-box" style={{ justifyContent: 'center', backgroundColor: 'rgba(239, 68, 68, 0.1)', borderColor: 'rgba(239, 68, 68, 0.5)', color: '#fecaca' }}>
                                <AlertCircle size={20} /> Verification Timed Out
                            </div>

                            <h3 className="deploy-modal-title" style={{ marginBottom: '0.5rem' }}>Still Verifying...</h3>
                            <p className="plan-desc" style={{ marginBottom: '1.5rem', maxWidth: '300px', margin: '0 auto' }}>
                                It's taking longer than expected to verify your DNS settings. This usually means there is a typo in the records or propagation is slow.
                            </p>

                            <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center' }}>
                                <button
                                    onClick={() => setStep('INSTRUCTIONS')}
                                    className="deploy-btn-secondary"
                                    style={{ width: 'auto' }}
                                >
                                    Check Settings
                                </button>
                                <button
                                    onClick={() => { setPollStartTime(Date.now()); setStep('POLLING'); }}
                                    className="deploy-btn-primary"
                                    style={{ width: 'auto' }}
                                >
                                    Keep Waiting
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 'DNS_MISMATCH' && (
                        <div className="deploy-spinner-container">
                            <div className="deploy-error-box" style={{ justifyContent: 'center', backgroundColor: 'rgba(239, 68, 68, 0.1)', borderColor: 'rgba(239, 68, 68, 0.5)', color: '#fecaca' }}>
                                <AlertCircle size={20} /> DNS Record Mismatch
                            </div>

                            <h3 className="deploy-modal-title" style={{ marginBottom: '0.5rem' }}>Incorrect Configuration Detected</h3>
                            <p className="plan-desc" style={{ marginBottom: '1rem', maxWidth: '300px', margin: '0 auto 1.5rem' }}>
                                We found a CNAME record, but it doesn't match the required value.
                            </p>

                            <div style={{ backgroundColor: 'rgba(0,0,0,0.3)', padding: '1rem', borderRadius: '8px', marginBottom: '1.5rem', textAlign: 'left', fontSize: '0.8rem' }}>
                                <div style={{ marginBottom: '0.5rem' }}>
                                    <span style={{ color: '#9ca3af', display: 'block', fontSize: '0.7rem' }}>EXPECTED:</span>
                                    <code className="deploy-code-block" style={{ color: '#86efac', wordBreak: 'break-all' }}>{pollStatus?.expectedValue}</code>
                                </div>
                                <div>
                                    <span style={{ color: '#9ca3af', display: 'block', fontSize: '0.7rem' }}>FOUND:</span>
                                    <code className="deploy-code-block" style={{ color: '#f87171', wordBreak: 'break-all' }}>{pollStatus?.resolvedValue}</code>
                                </div>
                            </div>

                            <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center' }}>
                                <button
                                    onClick={() => setStep('INSTRUCTIONS')}
                                    className="deploy-btn-secondary"
                                    style={{ width: 'auto' }}
                                >
                                    Fix Settings
                                </button>
                                <button
                                    onClick={() => { setPollStartTime(Date.now()); setStep('POLLING'); }}
                                    className="deploy-btn-primary"
                                    style={{ width: 'auto' }}
                                >
                                    Retry
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 'FINALIZING' && (
                        <div className="deploy-spinner-container">
                            <Loader className="animate-spin" style={{ margin: '0 auto 1rem', color: '#a855f7' }} size={48} />
                            <h3 className="deploy-modal-title" style={{ marginBottom: '0.5rem' }}>Finalizing Deployment...</h3>
                            <p className="plan-desc">Creating CloudFront Distribution. This is the final step.</p>
                        </div>
                    )}


                    {step === 'SUCCESS' && (
                        <div className="deploy-spinner-container">
                            <div style={{ width: '5rem', height: '5rem', backgroundColor: 'rgba(34, 197, 94, 0.2)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                                <CheckCircle style={{ color: '#22c55e' }} size={40} />
                            </div>
                            <h3 className="deploy-modal-title" style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>Deployment Successful!</h3>
                            <p className="plan-desc" style={{ marginBottom: '2rem' }}>Your website is now live globally.</p>

                            <a
                                href={deployedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="deploy-link-btn"
                            >
                                Visit Website <ArrowRight size={18} />
                            </a>
                        </div>
                    )}

                </div>
            </div>

            {/* Upgrade Modal */}
            <UpgradeModal
                isOpen={showUpgradeModal}
                onClose={() => setShowUpgradeModal(false)}
                reason={upgradeReason}
                currentPlan={subscription?.plan || 'preview'}
                suggestedPlan={upgradeReason === 'deploy_domain' ? 'pro' : 'basic'}
            />
        </div>
    );
}

function SelectionCard({ title, subtitle, description, disabled, icon, onClick, locked }) {
    const isDisabled = disabled || locked;

    return (
        <div
            onClick={!isDisabled ? onClick : onClick} // Still call onClick for locked items to show upgrade modal
            className={`plan-card ${isDisabled && !locked ? 'opacity-50 cursor-not-allowed' : ''}`}
            style={{
                opacity: isDisabled && !locked ? 0.5 : 1,
                cursor: isDisabled && !locked ? 'not-allowed' : 'pointer',
                position: 'relative'
            }}
        >
            {locked && (
                <div style={{
                    position: 'absolute',
                    top: '0.75rem',
                    right: '0.75rem',
                    background: 'var(--accent-primary)',
                    padding: '0.25rem 0.5rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    fontSize: '0.625rem',
                    fontWeight: 600,
                    textTransform: 'uppercase'
                }}>
                    <Lock size={10} />
                    Upgrade
                </div>
            )}
            {icon}
            <h3 style={{ fontSize: '1.125rem', fontWeight: 600, color: locked ? 'var(--text-muted)' : 'var(--text-primary)', marginBottom: '0.25rem' }}>{title}</h3>
            <div className="plan-price" style={{ fontSize: '0.875rem', fontWeight: 500, color: locked ? 'var(--text-muted)' : 'var(--accent-primary)', marginBottom: '0.5rem' }}>{subtitle}</div>
            <p className="plan-desc">{description}</p>
        </div>
    );
}

function InstructionBox({ title, children, copyValue }) {
    const [copied, setCopied] = useState(false);
    const handleCopy = () => {
        if (copyValue) {
            navigator.clipboard.writeText(copyValue);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    return (
        <div className="deploy-instruction-box">
            <div className="deploy-instruction-header">
                <span style={{ fontSize: '0.875rem', fontWeight: 500, color: '#d1d5db' }}>{title}</span>
                {copyValue && (
                    <button onClick={handleCopy} className="deploy-copy-btn">
                        {copied ? <CheckCircle size={12} /> : <Copy size={12} />}
                        {copied ? 'Copied' : 'Copy'}
                    </button>
                )}
            </div>
            <div style={{ padding: '1rem' }}>
                {children}
            </div>
        </div>
    );
}

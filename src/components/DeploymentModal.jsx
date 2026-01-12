import React, { useState, useEffect } from 'react';
import { X, Globe, Download, CreditCard, CheckCircle, Loader, Copy, AlertCircle, ArrowRight, Lock, ExternalLink, Trash2 } from 'lucide-react';
import { initiateHosting, checkDeploymentStatus, finalizeDeployment, undeployProject, updateDeployment, getDeploymentStats, getRateLimitStatus, RateLimitError } from '../utils/deployment';
import JSZip from 'jszip';
import './DeploymentModal.css';
import { useSubscription } from '../hooks/useSubscription';
import { UpgradeModal } from './UpgradeModal';
import { mergeWithTemplate } from '../utils/viteProjectTemplate';
import { supabase } from '../lib/supabase';

export function DeploymentModal({ isOpen, onClose, projectId, files, projectName, supabaseConfig, project, onProjectUpdate }) {
    const [step, setStep] = useState('PACKAGING'); // PACKAGING, DOMAIN_SELECTION, HOSTING_INPUT, PROVISIONING, INSTRUCTIONS, POLLING, SUCCESS, STATS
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

    // New state for live project features
    const [packagingProgress, setPackagingProgress] = useState('idle'); // idle, validating, preparing, ready
    const [isLiveProject, setIsLiveProject] = useState(false);
    const [liveStats, setLiveStats] = useState(null);
    const [isUndeploying, setIsUndeploying] = useState(false);
    const [hasPendingChanges, setHasPendingChanges] = useState(false);
    const [showConfirmDeployChanges, setShowConfirmDeployChanges] = useState(false);
    const [isUpdatingDeployment, setIsUpdatingDeployment] = useState(false);
    const [existingLiveProject, setExistingLiveProject] = useState(null);
    const [rateLimitStatus, setRateLimitStatus] = useState(null);

    // Email service records state
    const [hasEmailService, setHasEmailService] = useState(null); // null = not answered, true/false
    const [emailRecords, setEmailRecords] = useState({
        mx: [{ priority: '', value: '' }],
        spf: '',
        dkim: [{ selector: '', value: '' }]
    });
    const [emailValidationErrors, setEmailValidationErrors] = useState({});
    const [showSkipEmailWarning, setShowSkipEmailWarning] = useState(false);

    const { subscription, canDeploy } = useSubscription();

    // Email records validation - all fields are optional
    // Only validates format when user provides data
    const validateEmailRecords = () => {
        const errors = {};

        // Validate MX records - only check format if BOTH priority and value are provided
        emailRecords.mx.forEach((mx, i) => {
            const hasPriority = mx.priority !== '' && mx.priority !== undefined;
            const hasValue = mx.value && mx.value.trim() !== '';

            // Only validate if user is trying to add a record (has both fields)
            if (hasPriority && hasValue) {
                if (isNaN(Number(mx.priority)) || Number(mx.priority) < 0 || Number(mx.priority) > 100) {
                    errors[`mx_${i}_priority`] = 'Priority must be 0-100';
                }
                if (!mx.value.includes('.')) {
                    errors[`mx_${i}_value`] = 'Invalid mail server';
                }
            }
            // Warn if only one field is filled (incomplete record)
            else if (hasPriority && !hasValue) {
                errors[`mx_${i}_value`] = 'Add mail server or clear priority';
            }
            else if (!hasPriority && hasValue) {
                errors[`mx_${i}_priority`] = 'Add priority or clear value';
            }
        });

        // Validate SPF format (if provided)
        if (emailRecords.spf && emailRecords.spf.trim() && !emailRecords.spf.trim().startsWith('v=spf1')) {
            errors.spf = 'SPF must start with "v=spf1"';
        }

        // Validate DKIM - only check if BOTH selector and value are provided
        emailRecords.dkim.forEach((dkim, i) => {
            const hasSelector = dkim.selector && dkim.selector.trim() !== '';
            const hasValue = dkim.value && dkim.value.trim() !== '';

            if (hasValue && !hasSelector) {
                errors[`dkim_${i}_selector`] = 'Add selector or clear value';
            }
            if (hasSelector && !hasValue) {
                errors[`dkim_${i}_value`] = 'Add value or clear selector';
            }
        });

        setEmailValidationErrors(errors);
        return Object.keys(errors).length === 0;
    };

    // Check if email records have any meaningful data
    const hasEmailRecordsData = () => {
        const hasMx = emailRecords.mx.some(mx => mx.priority && mx.value);
        const hasSpf = emailRecords.spf.trim().length > 0;
        const hasDkim = emailRecords.dkim.some(dkim => dkim.selector && dkim.value);
        return hasMx || hasSpf || hasDkim;
    };

    // Different step configurations for new deployment vs live project
    // Pro users skip the PACKAGING step entirely
    const isPro = subscription?.plan === 'pro';
    const STEPS = isLiveProject ? [
        { id: 'STATS', label: 'Web App Stats' },
    ] : isPro ? [
        { id: 'DOMAIN_SELECTION', label: 'Domain/Hosting' },
        { id: 'EMAIL_CONFIG', label: 'Email' },
        { id: 'DNS_CONFIG', label: 'DNS/Config' },
        { id: 'POLLING', label: 'Verify' },
    ] : [
        { id: 'PACKAGING', label: 'Package' },
        { id: 'DOMAIN_SELECTION', label: 'Domain/Hosting' },
        { id: 'EMAIL_CONFIG', label: 'Email' },
        { id: 'DNS_CONFIG', label: 'DNS/Config' },
        { id: 'POLLING', label: 'Verify' },
    ];
    // Add success as a "virtual" completion state or keep pending?
    // Let's map steps to index.

    const getCurrentStepIndex = () => {
        if (isLiveProject) {
            return 0; // STATS is the only step for live projects
        }
        if (step === 'SUCCESS') return STEPS.length;

        // Pro users have different step indices (no PACKAGING step)
        // DOMAIN_SELECTION(0) → EMAIL_CONFIG(1) → DNS_CONFIG(2) → POLLING(3)
        if (isPro) {
            if (step === 'DOMAIN_SELECTION' || step === 'HOSTING_INPUT') return 0;
            if (step === 'EMAIL_CHECK' || step === 'EMAIL_RECORDS') return 1;
            if (step === 'INSTRUCTIONS') return 2;
            if (step === 'POLLING' || step === 'POLLING_TIMEOUT' || step === 'DNS_MISMATCH' || step === 'FINALIZING') return 3;
            return 0;
        }

        // Non-Pro users have PACKAGING as first step
        // PACKAGING(0) → DOMAIN_SELECTION(1) → EMAIL_CONFIG(2) → DNS_CONFIG(3) → POLLING(4)
        if (step === 'PACKAGING') return 0;
        if (step === 'DOMAIN_SELECTION' || step === 'HOSTING_INPUT') return 1;
        if (step === 'EMAIL_CHECK' || step === 'EMAIL_RECORDS') return 2;
        if (step === 'INSTRUCTIONS') return 3;
        if (step === 'POLLING' || step === 'POLLING_TIMEOUT' || step === 'DNS_MISMATCH' || step === 'FINALIZING') return 4;
        return 0;
    };

    const currentStepIndex = getCurrentStepIndex();

    // Update furthest step reached
    useEffect(() => {
        if (currentStepIndex > furthestStepReachedIndex) {
            setFurthestStepReachedIndex(currentStepIndex);
        }
    }, [currentStepIndex, furthestStepReachedIndex]);

    // Fetch rate limit status when modal opens
    useEffect(() => {
        const fetchRateLimitStatus = async () => {
            if (!isOpen) return;
            try {
                const status = await getRateLimitStatus();
                setRateLimitStatus(status);
            } catch (err) {
                console.error('Failed to fetch rate limit status:', err);
            }
        };
        fetchRateLimitStatus();
    }, [isOpen]);

    // Check if project is live when modal opens
    useEffect(() => {
        const checkProjectStatus = async () => {
            if (!isOpen || !projectId) return;

            // Check if this project is live
            if (project?.deployment_status === 'live') {
                setIsLiveProject(true);
                setHasPendingChanges(project.has_pending_changes || false);
                setStep('STATS');

                // Fetch live stats
                try {
                    const result = await getDeploymentStats(projectId);
                    if (result.success) {
                        setLiveStats(result.stats);
                    }
                } catch (err) {
                    console.error('Failed to fetch deployment stats:', err);
                }
            } else {
                setIsLiveProject(false);
                // Pro users skip PACKAGING and go directly to deployment options
                setStep(subscription?.plan === 'pro' ? 'DOMAIN_SELECTION' : 'PACKAGING');

                // Check if user has another live project (Pro limit)
                if (subscription?.plan === 'pro') {
                    try {
                        const { data: session } = await supabase.auth.getSession();
                        if (session?.session?.user) {
                            const { data: liveProject } = await supabase
                                .from('projects')
                                .select('id, name')
                                .eq('user_id', session.session.user.id)
                                .eq('deployment_status', 'live')
                                .neq('id', projectId)
                                .maybeSingle();

                            if (liveProject) {
                                setExistingLiveProject(liveProject);
                            }
                        }
                    } catch (err) {
                        // No existing live project found
                        setExistingLiveProject(null);
                    }
                }
            }
        };

        checkProjectStatus();
    }, [isOpen, projectId, project?.deployment_status, project?.has_pending_changes, subscription?.plan]);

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

        // Check if user has another live project
        if (existingLiveProject) {
            setError(`You must undeploy "${existingLiveProject.name}" first!`);
            return;
        }

        // Quick validation for Pro users (since they skip packaging step)
        if (isPro) {
            const hasAppJsx = files.some(f =>
                f.path.includes('App.jsx') || f.path.includes('App.js')
            );
            if (!hasAppJsx) {
                setError('Missing App.jsx file - required for deployment');
                return;
            }
        }

        setStep('HOSTING_INPUT');
    };

    // Packaging step - validates files and prepares for deployment
    const handlePackaging = async () => {
        setError(null);
        setPackagingProgress('validating');

        // Simulate validation delay
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Quick validation: check App.jsx exists
        const hasAppJsx = files.some(f =>
            f.path.includes('App.jsx') || f.path.includes('App.js')
        );

        if (!hasAppJsx) {
            setError('Missing App.jsx file - required for deployment');
            setPackagingProgress('idle');
            return;
        }

        setPackagingProgress('preparing');
        await new Promise(resolve => setTimeout(resolve, 1000));

        setPackagingProgress('ready');
        await new Promise(resolve => setTimeout(resolve, 500));

        setStep('DOMAIN_SELECTION');
    };

    // Undeploy handler - removes all AWS resources
    const handleUndeploy = async () => {
        if (!window.confirm('Are you sure you want to undeploy? This will remove your website from the internet and delete all hosting resources.')) {
            return;
        }

        setIsUndeploying(true);
        setError(null);

        try {
            await undeployProject(projectId);

            // Update local state
            if (onProjectUpdate) {
                onProjectUpdate({
                    deployment_status: 'idle',
                    status: 'draft',
                    custom_domain: null,
                    deployed_url: null,
                    has_pending_changes: false
                });
            }

            // Close modal after successful undeploy
            onClose();
        } catch (err) {
            console.error('Undeploy failed:', err);
            setError(err.message || 'Failed to undeploy project');
        } finally {
            setIsUndeploying(false);
        }
    };

    // Deploy changes handler - updates existing deployment
    const handleDeployChanges = async () => {
        setShowConfirmDeployChanges(false);
        setIsUpdatingDeployment(true);
        setError(null);

        try {
            await updateDeployment(projectId, files);

            // Update local state
            setHasPendingChanges(false);
            if (onProjectUpdate) {
                onProjectUpdate({
                    has_pending_changes: false,
                    deployed_at: new Date().toISOString()
                });
            }

            // Refresh stats
            const result = await getDeploymentStats(projectId);
            if (result.success) {
                setLiveStats(result.stats);
            }
        } catch (err) {
            console.error('Deploy changes failed:', err);
            if (err instanceof RateLimitError) {
                setError(`${err.message} (${err.used}/${err.dailyLimit} used today)`);
            } else {
                setError(err.message || 'Failed to deploy changes');
            }
        } finally {
            setIsUpdatingDeployment(false);
        }
    };

    const handleHostingSubmit = async (withEmailRecords = null) => {
        if (!domain) return setError("Domain is required");
        setLoading(true);
        setError(null);
        setRateLimitInfo(null);
        try {
            // 1. Initiate Hosting (Mock Payment + S3/ACM/Zone + Email Records)
            const emailData = withEmailRecords && hasEmailRecordsData() ? withEmailRecords : null;
            const result = await initiateHosting(projectId, domain, plan, files, emailData);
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

    // Poll for validation record on INSTRUCTIONS step (CNAME may not be ready immediately)
    useEffect(() => {
        let interval;
        let retryCount = 0;
        const maxRetries = 20; // Stop after ~2 minutes

        if (step === 'INSTRUCTIONS' && awsData && !awsData.validationRecord) {
            // Poll every 6 seconds until we get the validation record (reduced frequency to avoid rate limits)
            interval = setInterval(async () => {
                retryCount++;
                if (retryCount > maxRetries) {
                    clearInterval(interval);
                    return;
                }
                try {
                    const statusData = await checkDeploymentStatus(projectId);
                    if (statusData.validationRecord) {
                        setAwsData(prev => ({ ...prev, validationRecord: statusData.validationRecord }));
                        clearInterval(interval);
                    }
                } catch (err) {
                    // If rate limited, slow down
                    if (err.message?.includes('429') || err.name === 'FunctionsHttpError') {
                        console.warn("Rate limited, slowing down polling...");
                        clearInterval(interval);
                        // Retry after 30 seconds
                        setTimeout(() => {
                            if (step === 'INSTRUCTIONS' && !awsData?.validationRecord) {
                                checkDeploymentStatus(projectId).then(statusData => {
                                    if (statusData.validationRecord) {
                                        setAwsData(prev => ({ ...prev, validationRecord: statusData.validationRecord }));
                                    }
                                }).catch(console.error);
                            }
                        }, 30000);
                    } else {
                        console.error("Error fetching validation record:", err);
                    }
                }
            }, 6000);
        }
        return () => clearInterval(interval);
    }, [step, projectId, awsData?.validationRecord]);

    // Polling Effect for DNS verification
    useEffect(() => {
        let interval;
        let pollInterval = 10000; // Start with 10 seconds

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
                    // If rate limited, slow down significantly
                    if (err.message?.includes('429') || err.name === 'FunctionsHttpError') {
                        console.warn("Rate limited during DNS polling, slowing down...");
                        clearInterval(interval);
                        pollInterval = 30000; // Slow to 30 seconds
                        interval = setInterval(arguments.callee, pollInterval);
                    } else {
                        console.error("Polling error", err);
                    }
                }
            }, pollInterval);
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
                if (pollStartTime && (Date.now() - pollStartTime > 600000)) { // 10 minutes (DNS propagation can be slow)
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

                    {/* Rate Limit Status Banner */}
                    {rateLimitStatus && (rateLimitStatus.isLockedOut || rateLimitStatus.dailyRemaining === 0) && (
                        <div style={{
                            background: 'rgba(239, 68, 68, 0.1)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            borderRadius: '8px',
                            padding: '1rem',
                            marginBottom: '1rem',
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '0.75rem'
                        }}>
                            <AlertCircle style={{ color: '#ef4444', flexShrink: 0, marginTop: '2px' }} size={20} />
                            <div>
                                <p style={{ fontWeight: 600, color: '#fecaca', marginBottom: '0.25rem' }}>
                                    {rateLimitStatus.isLockedOut ? 'Deployment Locked' : 'Daily Limit Reached'}
                                </p>
                                <p style={{ fontSize: '0.8rem', color: '#9ca3af', marginBottom: '0.5rem' }}>
                                    {rateLimitStatus.isLockedOut
                                        ? 'You deployed 3+ times within an hour, triggering a 24-hour cooldown.'
                                        : `You've used all ${rateLimitStatus.dailyLimit} deployments for today.`}
                                </p>
                                <p style={{ fontSize: '0.85rem', color: '#fbbf24', fontWeight: 500 }}>
                                    You can deploy again: {new Date(rateLimitStatus.isLockedOut ? rateLimitStatus.lockoutEndsAt : rateLimitStatus.resetAt).toLocaleString('en-US', {
                                        timeZone: 'America/New_York',
                                        weekday: 'short',
                                        month: 'short',
                                        day: 'numeric',
                                        hour: 'numeric',
                                        minute: '2-digit',
                                        hour12: true
                                    })} EDT
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Rate Limit Info (when not blocked) */}
                    {rateLimitStatus && !rateLimitStatus.isLockedOut && rateLimitStatus.dailyRemaining > 0 && (
                        <div style={{
                            background: 'rgba(34, 197, 94, 0.1)',
                            border: '1px solid rgba(34, 197, 94, 0.2)',
                            borderRadius: '8px',
                            padding: '0.75rem 1rem',
                            marginBottom: '1rem',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '0.8rem'
                        }}>
                            <span style={{ color: 'var(--text-secondary)' }}>
                                Deployments remaining today:
                            </span>
                            <span style={{ color: '#4ade80', fontWeight: 600 }}>
                                {rateLimitStatus.dailyRemaining} / {rateLimitStatus.dailyLimit}
                            </span>
                        </div>
                    )}

                    {/* PACKAGING Step - New first step */}
                    {step === 'PACKAGING' && !isLiveProject && (
                        <div className="deploy-packaging-container">
                            <div className="deploy-packaging-progress">
                                <div className="deploy-packaging-icon">
                                    {packagingProgress === 'idle' ? (
                                        <Globe size={48} style={{ color: 'var(--accent-primary)' }} />
                                    ) : packagingProgress === 'ready' ? (
                                        <CheckCircle size={48} style={{ color: '#22c55e' }} />
                                    ) : (
                                        <Loader className="animate-spin" size={48} style={{ color: 'var(--accent-primary)' }} />
                                    )}
                                </div>

                                <h3 className="deploy-modal-title" style={{ marginBottom: '0.5rem' }}>
                                    {packagingProgress === 'idle' && 'Ready to Package'}
                                    {packagingProgress === 'validating' && 'Validating Files...'}
                                    {packagingProgress === 'preparing' && 'Preparing Template...'}
                                    {packagingProgress === 'ready' && 'Package Ready!'}
                                </h3>

                                <p className="plan-desc" style={{ marginBottom: '1.5rem', textAlign: 'center' }}>
                                    {packagingProgress === 'idle' && 'Click below to validate your project and prepare it for deployment.'}
                                    {packagingProgress === 'validating' && 'Checking required files and project structure...'}
                                    {packagingProgress === 'preparing' && 'Merging your code with the deployment template...'}
                                    {packagingProgress === 'ready' && 'Your project is ready for deployment!'}
                                </p>

                                {/* Progress stages indicator */}
                                <div className="deploy-packaging-stages">
                                    <div className={`deploy-packaging-stage ${packagingProgress !== 'idle' ? 'active' : ''} ${['preparing', 'ready'].includes(packagingProgress) ? 'completed' : ''}`}>
                                        <div className="deploy-stage-dot">
                                            {['preparing', 'ready'].includes(packagingProgress) ? <CheckCircle size={12} /> : '1'}
                                        </div>
                                        <span>Validate</span>
                                    </div>
                                    <div className={`deploy-packaging-stage ${['preparing', 'ready'].includes(packagingProgress) ? 'active' : ''} ${packagingProgress === 'ready' ? 'completed' : ''}`}>
                                        <div className="deploy-stage-dot">
                                            {packagingProgress === 'ready' ? <CheckCircle size={12} /> : '2'}
                                        </div>
                                        <span>Prepare</span>
                                    </div>
                                    <div className={`deploy-packaging-stage ${packagingProgress === 'ready' ? 'active completed' : ''}`}>
                                        <div className="deploy-stage-dot">
                                            {packagingProgress === 'ready' ? <CheckCircle size={12} /> : '3'}
                                        </div>
                                        <span>Ready</span>
                                    </div>
                                </div>

                                {packagingProgress === 'idle' && (
                                    <button
                                        onClick={handlePackaging}
                                        className="deploy-btn-primary"
                                        style={{ marginTop: '1.5rem' }}
                                        disabled={rateLimitStatus?.isLockedOut || rateLimitStatus?.dailyRemaining === 0}
                                    >
                                        {rateLimitStatus?.isLockedOut || rateLimitStatus?.dailyRemaining === 0
                                            ? 'Deployment Limit Reached'
                                            : <>Package Project <ArrowRight size={18} /></>}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* STATS Step - For live projects */}
                    {step === 'STATS' && isLiveProject && (
                        <div className="deploy-stats-view">
                            {/* Pending changes banner with shimmer */}
                            {hasPendingChanges && (
                                <div className="deploy-changes-banner shimmer">
                                    <AlertCircle size={20} />
                                    <span>Changes detected since last deployment</span>
                                </div>
                            )}

                            <h3 className="deploy-modal-title" style={{ marginBottom: '1.5rem', textAlign: 'center' }}>
                                Web App Stats
                            </h3>

                            <div className="deploy-stats-container">
                                <div className="deploy-stat-row">
                                    <span className="deploy-stat-label">SSL Status</span>
                                    <span className="deploy-stat-value" style={{ color: liveStats?.sslStatus === 'active' ? '#22c55e' : '#facc15' }}>
                                        {liveStats?.sslStatus === 'active' ? <><CheckCircle size={16} /> Active</> : <><Loader size={16} className="animate-spin" /> Pending</>}
                                    </span>
                                </div>
                                <div className="deploy-stat-row">
                                    <span className="deploy-stat-label">Host</span>
                                    <span className="deploy-stat-value">
                                        {liveStats?.host || 'Kilowatt Engineering and Design, Inc'}
                                    </span>
                                </div>
                                <div className="deploy-stat-row">
                                    <span className="deploy-stat-label">Domain</span>
                                    <span className="deploy-stat-value">
                                        {liveStats?.domain || project?.custom_domain}
                                    </span>
                                </div>
                                <div className="deploy-stat-row">
                                    <span className="deploy-stat-label">Deployed</span>
                                    <span className="deploy-stat-value">
                                        {liveStats?.deployedAt ? new Date(liveStats.deployedAt).toLocaleDateString() : 'N/A'}
                                    </span>
                                </div>
                            </div>

                            {/* Visit Website link */}
                            {(liveStats?.deployedUrl || project?.deployed_url) && (
                                <a
                                    href={liveStats?.deployedUrl || project?.deployed_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="deploy-link-btn"
                                    style={{ marginTop: '1rem' }}
                                >
                                    Visit Website <ExternalLink size={18} />
                                </a>
                            )}

                            {/* Deploy Changes button (shimmer when pending) */}
                            {hasPendingChanges && (
                                <button
                                    onClick={() => setShowConfirmDeployChanges(true)}
                                    disabled={isUpdatingDeployment}
                                    className={`deploy-btn-primary shimmer ${isUpdatingDeployment ? 'disabled' : ''}`}
                                    style={{ marginTop: '1rem' }}
                                >
                                    {isUpdatingDeployment ? (
                                        <><Loader className="animate-spin" size={18} /> Deploying Changes...</>
                                    ) : (
                                        <>Deploy Changes <ArrowRight size={18} /></>
                                    )}
                                </button>
                            )}

                            {/* Undeploy button */}
                            <button
                                onClick={handleUndeploy}
                                disabled={isUndeploying}
                                className="deploy-btn-danger"
                                style={{ marginTop: '1rem' }}
                            >
                                {isUndeploying ? (
                                    <><Loader className="animate-spin" size={18} /> Undeploying...</>
                                ) : (
                                    <><Trash2 size={18} /> Undeploy Project</>
                                )}
                            </button>

                            {/* Deploy changes confirmation dialog */}
                            {showConfirmDeployChanges && (
                                <div className="deploy-confirm-overlay">
                                    <div className="deploy-confirm-dialog">
                                        <h4>Deploy Changes?</h4>
                                        <p>This will update your live website with the latest changes.</p>
                                        <div className="deploy-confirm-actions">
                                            <button
                                                onClick={() => setShowConfirmDeployChanges(false)}
                                                className="deploy-btn-secondary"
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                onClick={handleDeployChanges}
                                                className="deploy-btn-primary"
                                            >
                                                Deploy Changes
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {step === 'DOMAIN_SELECTION' && !isLiveProject && (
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
                                onClick={() => {
                                    if (!domain) {
                                        setError("Domain is required");
                                        return;
                                    }
                                    setError(null);
                                    setStep('EMAIL_CHECK');
                                }}
                                disabled={loading}
                                className="deploy-btn-primary"
                                style={{ marginBottom: '1rem' }}
                            >
                                {loading ? <Loader className="animate-spin" size={20} /> : <>Continue <ArrowRight size={18} /></>}
                            </button>

                            <p className="deploy-center-text" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                By continuing, you agree to our <a href="#" className="underline hover:text-white">Privacy Policy</a> and <a href="#" className="underline hover:text-white">Terms of Usage</a>.
                            </p>
                        </div>
                    )}

                    {/* EMAIL_CHECK Step - Ask if user has email on domain */}
                    {step === 'EMAIL_CHECK' && (
                        <div className="deploy-step-container" style={{ textAlign: 'center' }}>
                            {!showSkipEmailWarning ? (
                                <>
                                    <h3 className="deploy-modal-title" style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>
                                        Do you have email connected to this domain?
                                    </h3>
                                    <p className="plan-desc" style={{ marginBottom: '1.5rem', maxWidth: '400px', margin: '0 auto 1.5rem' }}>
                                        If you use email with <strong>{domain}</strong> (like you@{domain}), you'll need to transfer your email records to keep it working after changing nameservers.
                                    </p>

                                    <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', marginBottom: '1.5rem' }}>
                                        <button
                                            onClick={() => {
                                                setHasEmailService(true);
                                                setStep('EMAIL_RECORDS');
                                            }}
                                            className="deploy-btn-secondary"
                                            style={{ padding: '1rem 1.5rem', flex: '0 0 auto' }}
                                        >
                                            Yes, I have email
                                        </button>
                                        <button
                                            onClick={() => setShowSkipEmailWarning(true)}
                                            className="deploy-btn-primary"
                                            style={{ padding: '1rem 1.5rem', flex: '0 0 auto' }}
                                        >
                                            No, skip this
                                        </button>
                                    </div>

                                    <button
                                        onClick={() => setStep('HOSTING_INPUT')}
                                        style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.875rem' }}
                                    >
                                        ← Back to domain
                                    </button>
                                </>
                            ) : (
                                <>
                                    <div style={{
                                        background: 'rgba(234, 179, 8, 0.1)',
                                        border: '1px solid rgba(234, 179, 8, 0.3)',
                                        borderRadius: '8px',
                                        padding: '1.25rem',
                                        marginBottom: '1.5rem'
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem', justifyContent: 'center' }}>
                                            <AlertCircle size={20} style={{ color: '#eab308' }} />
                                            <h3 style={{ fontSize: '1rem', fontWeight: 600, color: '#fde047', margin: 0 }}>
                                                Are you sure?
                                            </h3>
                                        </div>
                                        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
                                            If <strong>{domain}</strong> has an email service connected (like Google Workspace, Microsoft 365, or any email provider) and you don't enter your email records, <strong style={{ color: '#fde047' }}>you may stop receiving emails</strong> after changing nameservers.
                                        </p>
                                    </div>

                                    <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center' }}>
                                        <button
                                            onClick={() => setShowSkipEmailWarning(false)}
                                            className="deploy-btn-secondary"
                                            style={{ padding: '0.75rem 1.25rem', flex: '0 0 auto' }}
                                        >
                                            Go back
                                        </button>
                                        <button
                                            onClick={() => {
                                                setShowSkipEmailWarning(false);
                                                setHasEmailService(false);
                                                handleHostingSubmit(null);
                                            }}
                                            className="deploy-btn-primary"
                                            style={{ padding: '0.75rem 1.25rem', flex: '0 0 auto', background: 'rgba(234, 179, 8, 0.2)', borderColor: 'rgba(234, 179, 8, 0.4)' }}
                                            disabled={loading}
                                        >
                                            {loading ? <Loader className="animate-spin" size={18} /> : "I understand, skip anyway"}
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {/* EMAIL_RECORDS Step - Collect MX, SPF, DKIM records */}
                    {step === 'EMAIL_RECORDS' && (
                        <div className="deploy-step-container" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                            <div className="deploy-center-text">
                                <h3 className="deploy-modal-title" style={{ fontSize: '1.1rem' }}>Transfer Your Email Records</h3>
                                <p className="plan-desc" style={{ marginBottom: '0.5rem' }}>
                                    Copy your existing email records from your current domain provider. <strong>Only add the records you have</strong> — not all providers use every type.
                                </p>
                                <p className="plan-desc" style={{ marginBottom: '1rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                    Leave any section empty if you don't have that record type.
                                </p>

                                <div style={{ display: 'flex', justifyContent: 'center', gap: '1.5rem', marginBottom: '0.5rem' }}>
                                    {[
                                        { name: 'GoDaddy', url: 'https://www.godaddy.com/help/view-my-dns-settings-19182', domain: 'godaddy.com' },
                                        { name: 'Namecheap', url: 'https://www.namecheap.com/support/knowledgebase/article.aspx/767/10/how-to-change-dns-for-a-domain/', domain: 'namecheap.com' },
                                        { name: 'Squarespace', url: 'https://support.squarespace.com/hc/en-us/articles/360002101888', domain: 'squarespace.com' },
                                        { name: 'Cloudflare', url: 'https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/', domain: 'cloudflare.com' },
                                    ].map(r => (
                                        <a
                                            key={r.name}
                                            href={r.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={`View DNS records on ${r.name}`}
                                            className="opacity-70 hover:opacity-100 transition-opacity"
                                            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', textDecoration: 'none' }}
                                        >
                                            <img src={`https://www.google.com/s2/favicons?domain=${r.domain}&sz=32`} alt={r.name} style={{ width: '24px', height: '24px', borderRadius: '4px' }} />
                                            <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 500 }}>{r.name}</span>
                                        </a>
                                    ))}
                                </div>
                            </div>

                            {/* MX Records */}
                            <div style={{ background: 'var(--bg-tertiary)', borderRadius: '8px', padding: '1rem', border: '1px solid var(--border-primary)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                                    <label className="deploy-label" style={{ margin: 0 }}>MX Records <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.7rem' }}>(Optional)</span></label>
                                </div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                                    Example: Priority <code style={{ background: 'rgba(0,0,0,0.3)', padding: '2px 6px', borderRadius: '4px' }}>10</code>, Value <code style={{ background: 'rgba(0,0,0,0.3)', padding: '2px 6px', borderRadius: '4px' }}>aspmx.l.google.com</code>
                                </p>
                                {emailRecords.mx.map((mx, i) => (
                                    <div key={i} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', alignItems: 'flex-start' }}>
                                        <div style={{ flex: '0 0 80px' }}>
                                            <input
                                                type="number"
                                                placeholder="10"
                                                value={mx.priority}
                                                onChange={e => {
                                                    const newMx = [...emailRecords.mx];
                                                    newMx[i].priority = e.target.value;
                                                    setEmailRecords({ ...emailRecords, mx: newMx });
                                                }}
                                                className="deploy-input"
                                                style={{ padding: '0.5rem', fontSize: '0.875rem' }}
                                            />
                                            {emailValidationErrors[`mx_${i}_priority`] && (
                                                <span style={{ fontSize: '0.65rem', color: '#ef4444' }}>{emailValidationErrors[`mx_${i}_priority`]}</span>
                                            )}
                                        </div>
                                        <div style={{ flex: 1 }}>
                                            <input
                                                type="text"
                                                placeholder="mail.example.com"
                                                value={mx.value}
                                                onChange={e => {
                                                    const newMx = [...emailRecords.mx];
                                                    newMx[i].value = e.target.value;
                                                    setEmailRecords({ ...emailRecords, mx: newMx });
                                                }}
                                                className="deploy-input"
                                                style={{ padding: '0.5rem', fontSize: '0.875rem' }}
                                            />
                                            {emailValidationErrors[`mx_${i}_value`] && (
                                                <span style={{ fontSize: '0.65rem', color: '#ef4444' }}>{emailValidationErrors[`mx_${i}_value`]}</span>
                                            )}
                                        </div>
                                        {emailRecords.mx.length > 1 && (
                                            <button
                                                onClick={() => {
                                                    const newMx = emailRecords.mx.filter((_, idx) => idx !== i);
                                                    setEmailRecords({ ...emailRecords, mx: newMx });
                                                }}
                                                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.5rem' }}
                                            >
                                                <X size={16} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                                <button
                                    onClick={() => setEmailRecords({ ...emailRecords, mx: [...emailRecords.mx, { priority: '', value: '' }] })}
                                    style={{ background: 'transparent', border: '1px dashed var(--border-primary)', borderRadius: '6px', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.5rem', width: '100%', fontSize: '0.75rem' }}
                                >
                                    + Add another MX record
                                </button>
                            </div>

                            {/* SPF Record */}
                            <div style={{ background: 'var(--bg-tertiary)', borderRadius: '8px', padding: '1rem', border: '1px solid var(--border-primary)' }}>
                                <label className="deploy-label">SPF Record <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.7rem' }}>(Optional)</span></label>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                                    Example: <code style={{ background: 'rgba(0,0,0,0.3)', padding: '2px 6px', borderRadius: '4px' }}>v=spf1 include:_spf.google.com ~all</code>
                                </p>
                                <input
                                    type="text"
                                    placeholder="v=spf1 include:_spf.google.com ~all"
                                    value={emailRecords.spf}
                                    onChange={e => setEmailRecords({ ...emailRecords, spf: e.target.value })}
                                    className="deploy-input"
                                    style={{ fontSize: '0.875rem' }}
                                />
                                {emailValidationErrors.spf && (
                                    <span style={{ fontSize: '0.65rem', color: '#ef4444', display: 'block', marginTop: '0.25rem' }}>{emailValidationErrors.spf}</span>
                                )}
                            </div>

                            {/* DKIM Records */}
                            <div style={{ background: 'var(--bg-tertiary)', borderRadius: '8px', padding: '1rem', border: '1px solid var(--border-primary)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                                    <label className="deploy-label" style={{ margin: 0 }}>DKIM Records <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.7rem' }}>(Optional)</span></label>
                                </div>
                                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                                    Example: Selector <code style={{ background: 'rgba(0,0,0,0.3)', padding: '2px 6px', borderRadius: '4px' }}>google</code>, Value <code style={{ background: 'rgba(0,0,0,0.3)', padding: '2px 6px', borderRadius: '4px' }}>google._domainkey.example.com</code>
                                </p>
                                {emailRecords.dkim.map((dkim, i) => (
                                    <div key={i} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', alignItems: 'flex-start' }}>
                                        <div style={{ flex: '0 0 100px' }}>
                                            <input
                                                type="text"
                                                placeholder="selector"
                                                value={dkim.selector}
                                                onChange={e => {
                                                    const newDkim = [...emailRecords.dkim];
                                                    newDkim[i].selector = e.target.value;
                                                    setEmailRecords({ ...emailRecords, dkim: newDkim });
                                                }}
                                                className="deploy-input"
                                                style={{ padding: '0.5rem', fontSize: '0.875rem' }}
                                            />
                                            {emailValidationErrors[`dkim_${i}_selector`] && (
                                                <span style={{ fontSize: '0.65rem', color: '#ef4444' }}>{emailValidationErrors[`dkim_${i}_selector`]}</span>
                                            )}
                                        </div>
                                        <div style={{ flex: 1 }}>
                                            <input
                                                type="text"
                                                placeholder="dkim-value.example.com"
                                                value={dkim.value}
                                                onChange={e => {
                                                    const newDkim = [...emailRecords.dkim];
                                                    newDkim[i].value = e.target.value;
                                                    setEmailRecords({ ...emailRecords, dkim: newDkim });
                                                }}
                                                className="deploy-input"
                                                style={{ padding: '0.5rem', fontSize: '0.875rem' }}
                                            />
                                            {emailValidationErrors[`dkim_${i}_value`] && (
                                                <span style={{ fontSize: '0.65rem', color: '#ef4444' }}>{emailValidationErrors[`dkim_${i}_value`]}</span>
                                            )}
                                        </div>
                                        {emailRecords.dkim.length > 1 && (
                                            <button
                                                onClick={() => {
                                                    const newDkim = emailRecords.dkim.filter((_, idx) => idx !== i);
                                                    setEmailRecords({ ...emailRecords, dkim: newDkim });
                                                }}
                                                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.5rem' }}
                                            >
                                                <X size={16} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                                <button
                                    onClick={() => setEmailRecords({ ...emailRecords, dkim: [...emailRecords.dkim, { selector: '', value: '' }] })}
                                    style={{ background: 'transparent', border: '1px dashed var(--border-primary)', borderRadius: '6px', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.5rem', width: '100%', fontSize: '0.75rem' }}
                                >
                                    + Add another DKIM record
                                </button>
                            </div>

                            {error && (
                                <div className="deploy-error-box">
                                    <AlertCircle size={16} />
                                    <span>{error}</span>
                                </div>
                            )}

                            <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
                                <button
                                    onClick={() => setStep('EMAIL_CHECK')}
                                    className="deploy-btn-secondary"
                                    style={{ flex: 1 }}
                                >
                                    Back
                                </button>
                                <button
                                    onClick={() => {
                                        if (validateEmailRecords()) {
                                            handleHostingSubmit(emailRecords);
                                        }
                                    }}
                                    disabled={loading}
                                    className="deploy-btn-primary"
                                    style={{ flex: 1 }}
                                >
                                    {loading ? <Loader className="animate-spin" size={20} /> : <>Continue to DNS <ArrowRight size={18} /></>}
                                </button>
                            </div>
                            <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                                Only the records you provide will be added. You can leave all fields empty if unsure.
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
                                    <div className="deploy-error-box" style={{ borderColor: 'rgba(234, 179, 8, 0.3)', backgroundColor: 'rgba(234, 179, 8, 0.1)', color: '#fde047', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                            <Loader size={14} className="animate-spin" /> Fetching SSL Validation Record...
                                        </div>
                                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                                            AWS is generating your SSL certificate. This usually takes 10-30 seconds.
                                        </span>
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
                                    disabled={!awsData.validationRecord}
                                    title={!awsData.validationRecord ? 'Please wait for the CNAME record to load' : ''}
                                >
                                    {!awsData.validationRecord ? 'Waiting for CNAME...' : "I've updated BOTH records"}
                                </button>
                            </div>
                            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: '0.75rem' }}>
                                You must add BOTH the nameservers AND the CNAME record for SSL to work.
                            </p>
                        </div>
                    )}

                    {step === 'POLLING' && (
                        <div className="deploy-spinner-container">
                            <div style={{ position: 'relative', display: 'inline-block', marginBottom: '1.5rem' }}>
                                <div className="deploy-spinner"></div>
                                <Globe style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', color: '#3b82f6' }} size={24} />
                            </div>
                            <h3 className="deploy-modal-title" style={{ marginBottom: '0.5rem' }}>Verifying Configuration...</h3>
                            <p className="plan-desc" style={{ marginBottom: '1.5rem', maxWidth: '340px', margin: '0 auto 1.5rem' }}>
                                Waiting for DNS propagation and SSL certificate validation. This typically takes 5-15 minutes, but can take up to 48 hours in some cases.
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
                            <div className="deploy-error-box" style={{ justifyContent: 'center', backgroundColor: 'rgba(234, 179, 8, 0.1)', borderColor: 'rgba(234, 179, 8, 0.5)', color: '#fde047' }}>
                                <AlertCircle size={20} /> Still Waiting for DNS
                            </div>

                            <h3 className="deploy-modal-title" style={{ marginBottom: '0.5rem' }}>DNS Propagation in Progress</h3>
                            <p className="plan-desc" style={{ marginBottom: '1rem', maxWidth: '340px', margin: '0 auto 1rem' }}>
                                DNS changes can take up to 48 hours to propagate globally. Please verify:
                            </p>
                            <ul style={{ textAlign: 'left', fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: '300px', margin: '0 auto 1.5rem', paddingLeft: '1.5rem' }}>
                                <li>Nameservers are correctly set</li>
                                <li>CNAME validation record is added</li>
                                <li>No typos in the record values</li>
                            </ul>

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

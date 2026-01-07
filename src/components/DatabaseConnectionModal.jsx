import React, { useState, useEffect, useCallback } from 'react';
import { X, Database, Loader, CheckCircle, ArrowRight, ExternalLink, AlertCircle, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import './DatabaseConnectionModal.css';

/**
 * DatabaseConnectionModal - Multi-step wizard for connecting a Supabase database
 *
 * Flow:
 * 1. SETUP - Instructions for creating Supabase account
 * 2. AUTHORIZING - OAuth redirect to Supabase
 * 3. PROJECT_SELECT - Choose which project to connect
 * 4. SUCCESS - Connection confirmed
 */
export function DatabaseConnectionModal({
    isOpen,
    onClose,
    projectId,
    onConnectionSuccess
}) {
    const [step, setStep] = useState('SETUP'); // SETUP, AUTHORIZING, PROJECT_SELECT, SUCCESS
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [supabaseProjects, setSupabaseProjects] = useState([]);
    const [selectedProject, setSelectedProject] = useState(null);
    const [connectedProjectInfo, setConnectedProjectInfo] = useState(null);

    const STEPS = [
        { id: 'SETUP', label: 'Setup' },
        { id: 'AUTHORIZE', label: 'Authorize' },
        { id: 'SELECT', label: 'Select' },
        { id: 'SUCCESS', label: 'Connected' }
    ];

    const getCurrentStepIndex = () => {
        if (step === 'SETUP') return 0;
        if (step === 'AUTHORIZING') return 1;
        if (step === 'PROJECT_SELECT') return 2;
        if (step === 'SUCCESS') return 3;
        return 0;
    };

    const currentStepIndex = getCurrentStepIndex();

    // Check for OAuth callback on mount
    useEffect(() => {
        if (!isOpen) return;

        const urlParams = new URLSearchParams(window.location.search);
        const oauthSuccess = urlParams.get('db_oauth_success');
        const oauthError = urlParams.get('db_oauth_error');

        if (oauthSuccess === 'true') {
            // Clear URL params
            window.history.replaceState({}, '', window.location.pathname);
            // Move to project selection
            setStep('PROJECT_SELECT');
            fetchProjects();
        } else if (oauthError) {
            setError(decodeURIComponent(oauthError));
            window.history.replaceState({}, '', window.location.pathname);
        }
    }, [isOpen]);

    // Fetch user's Supabase projects
    const fetchProjects = async () => {
        setLoading(true);
        setError(null);
        try {
            const { data: session } = await supabase.auth.getSession();
            if (!session?.session) {
                throw new Error('Not authenticated');
            }

            const response = await fetch(
                `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/supabase-oauth?action=list_projects`,
                {
                    method: 'GET',
                    headers: {
                        'Authorization': `Bearer ${session.session.access_token}`,
                        'Content-Type': 'application/json'
                    }
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || data.message || 'Failed to fetch projects');
            }

            setSupabaseProjects(data.projects || []);
        } catch (err) {
            console.error('Failed to fetch projects:', err);
            setError(err.message || 'Failed to fetch Supabase projects');
        } finally {
            setLoading(false);
        }
    };

    // Initiate OAuth flow
    const handleAuthorize = async () => {
        setLoading(true);
        setError(null);
        try {
            const { data: session } = await supabase.auth.getSession();
            if (!session?.session) {
                throw new Error('Not authenticated');
            }

            const response = await fetch(
                `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/supabase-oauth?action=initiate&project_id=${projectId}`,
                {
                    method: 'GET',
                    headers: {
                        'Authorization': `Bearer ${session.session.access_token}`,
                        'Content-Type': 'application/json'
                    }
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || data.message || 'Failed to initiate OAuth');
            }

            if (data.authorizeUrl) {
                setStep('AUTHORIZING');
                // Redirect to Supabase OAuth
                window.location.href = data.authorizeUrl;
            } else {
                throw new Error('No authorization URL returned');
            }
        } catch (err) {
            console.error('OAuth initiation failed:', err);
            setError(err.message || 'Failed to start authorization');
            setLoading(false);
        }
    };

    // Connect selected project
    const handleConnectProject = async () => {
        if (!selectedProject) {
            setError('Please select a project');
            return;
        }

        setLoading(true);
        setError(null);
        try {
            const { data: session } = await supabase.auth.getSession();
            if (!session?.session) {
                throw new Error('Not authenticated');
            }

            const response = await fetch(
                `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/supabase-oauth?action=select_project`,
                {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${session.session.access_token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        projectId: projectId,
                        supabaseProjectRef: selectedProject.id
                    })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || data.message || 'Failed to connect project');
            }

            setConnectedProjectInfo({
                name: selectedProject.name,
                projectUrl: data.projectUrl,
                region: selectedProject.region
            });
            setStep('SUCCESS');

            // Notify parent component
            if (onConnectionSuccess) {
                onConnectionSuccess({
                    projectUrl: data.projectUrl,
                    anonKey: data.anonKey
                });
            }
        } catch (err) {
            console.error('Project connection failed:', err);
            setError(err.message || 'Failed to connect project');
        } finally {
            setLoading(false);
        }
    };

    // Reset modal state when closed
    const handleClose = () => {
        setStep('SETUP');
        setError(null);
        setSupabaseProjects([]);
        setSelectedProject(null);
        setConnectedProjectInfo(null);
        setLoading(false);
        onClose();
    };

    if (!isOpen) return null;

    return (
        <div className="db-modal-overlay">
            <div className="db-modal-container">
                {/* Header */}
                <div className="db-modal-header">
                    <h2 className="db-modal-title">Connect Database</h2>
                    <button onClick={handleClose} className="db-close-btn">
                        <X size={20} />
                    </button>
                </div>

                {/* Stepper */}
                <div className="db-stepper">
                    <div className="db-progress-bg">
                        <div
                            className="db-progress-fill"
                            style={{ width: `${(currentStepIndex / (STEPS.length - 1)) * 100}%` }}
                        />
                    </div>
                    {STEPS.map((s, index) => {
                        const isCompleted = index < currentStepIndex;
                        const isActive = index === currentStepIndex;
                        return (
                            <div
                                key={s.id}
                                className={`db-step ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}`}
                            >
                                <div className="db-step-circle">
                                    {isCompleted ? <CheckCircle size={14} /> : (index + 1)}
                                </div>
                                <span className="db-step-label">{s.label}</span>
                            </div>
                        );
                    })}
                </div>

                {/* Content */}
                <div className="db-modal-content">
                    {error && (
                        <div className="db-error-box">
                            <AlertCircle size={20} />
                            {error}
                        </div>
                    )}

                    {/* SETUP Step */}
                    {step === 'SETUP' && (
                        <div className="db-setup-container">
                            <div className="db-setup-icon">
                                <Database size={48} />
                            </div>

                            <h3 className="db-setup-title">Connect Your Supabase Database</h3>

                            <p className="db-setup-description">
                                Connect your Supabase project to automatically configure your database credentials
                                and enable backend features like authentication, storage, and real-time subscriptions.
                            </p>

                            <div className="db-setup-instructions">
                                <h4>Don't have a Supabase account?</h4>
                                <ol>
                                    <li>
                                        <a href="https://supabase.com" target="_blank" rel="noopener noreferrer">
                                            Create a free Supabase account <ExternalLink size={14} />
                                        </a>
                                    </li>
                                    <li>Create a new project (or use an existing one)</li>
                                    <li>Come back here and click "Continue" to authorize</li>
                                </ol>
                            </div>

                            <div className="db-setup-benefits">
                                <div className="db-benefit">
                                    <CheckCircle size={16} />
                                    <span>Auto-populate environment variables</span>
                                </div>
                                <div className="db-benefit">
                                    <CheckCircle size={16} />
                                    <span>Generate Supabase client configuration</span>
                                </div>
                                <div className="db-benefit">
                                    <CheckCircle size={16} />
                                    <span>Enable migrations and edge functions</span>
                                </div>
                            </div>

                            <button
                                onClick={handleAuthorize}
                                disabled={loading}
                                className="db-btn-primary"
                            >
                                {loading ? (
                                    <><Loader className="animate-spin" size={18} /> Connecting...</>
                                ) : (
                                    <>Continue to Authorization <ArrowRight size={18} /></>
                                )}
                            </button>
                        </div>
                    )}

                    {/* AUTHORIZING Step */}
                    {step === 'AUTHORIZING' && (
                        <div className="db-authorizing-container">
                            <div className="db-spinner-wrapper">
                                <div className="db-spinner" />
                                <Database size={24} className="db-spinner-icon" />
                            </div>
                            <h3 className="db-modal-title">Redirecting to Supabase...</h3>
                            <p className="db-setup-description">
                                Please authorize access to your Supabase projects.
                                You'll be redirected back here once complete.
                            </p>
                        </div>
                    )}

                    {/* PROJECT_SELECT Step */}
                    {step === 'PROJECT_SELECT' && (
                        <div className="db-select-container">
                            <h3 className="db-modal-title" style={{ marginBottom: '0.5rem' }}>
                                Select a Project
                            </h3>
                            <p className="db-setup-description" style={{ marginBottom: '1.5rem' }}>
                                Choose which Supabase project to connect to this app.
                            </p>

                            {loading ? (
                                <div className="db-loading-projects">
                                    <Loader className="animate-spin" size={24} />
                                    <span>Loading your projects...</span>
                                </div>
                            ) : supabaseProjects.length === 0 ? (
                                <div className="db-no-projects">
                                    <AlertCircle size={24} />
                                    <p>No Supabase projects found.</p>
                                    <p className="db-setup-description">
                                        Create a project in your Supabase dashboard first.
                                    </p>
                                    <button
                                        onClick={fetchProjects}
                                        className="db-btn-secondary"
                                        style={{ marginTop: '1rem' }}
                                    >
                                        <RefreshCw size={16} /> Refresh
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <div className="db-project-list">
                                        {supabaseProjects.map((proj) => (
                                            <div
                                                key={proj.id}
                                                className={`db-project-card ${selectedProject?.id === proj.id ? 'selected' : ''}`}
                                                onClick={() => setSelectedProject(proj)}
                                            >
                                                <div className="db-project-radio">
                                                    <div className={`db-radio-dot ${selectedProject?.id === proj.id ? 'active' : ''}`} />
                                                </div>
                                                <div className="db-project-info">
                                                    <span className="db-project-name">{proj.name}</span>
                                                    <span className="db-project-region">{proj.region}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <button
                                        onClick={handleConnectProject}
                                        disabled={!selectedProject || loading}
                                        className="db-btn-primary"
                                        style={{ marginTop: '1.5rem' }}
                                    >
                                        {loading ? (
                                            <><Loader className="animate-spin" size={18} /> Connecting...</>
                                        ) : (
                                            <>Connect Project <ArrowRight size={18} /></>
                                        )}
                                    </button>
                                </>
                            )}
                        </div>
                    )}

                    {/* SUCCESS Step */}
                    {step === 'SUCCESS' && (
                        <div className="db-success-container">
                            <div className="db-success-icon">
                                <CheckCircle size={48} />
                            </div>

                            <h3 className="db-success-title">Database Connected!</h3>

                            <p className="db-setup-description">
                                Your Supabase project has been successfully connected.
                            </p>

                            {connectedProjectInfo && (
                                <div className="db-connected-info">
                                    <div className="db-info-row">
                                        <span className="db-info-label">Project</span>
                                        <span className="db-info-value">{connectedProjectInfo.name}</span>
                                    </div>
                                    <div className="db-info-row">
                                        <span className="db-info-label">Region</span>
                                        <span className="db-info-value">{connectedProjectInfo.region}</span>
                                    </div>
                                </div>
                            )}

                            <button
                                onClick={handleClose}
                                className="db-btn-primary"
                                style={{ marginTop: '1.5rem' }}
                            >
                                Done
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default DatabaseConnectionModal;

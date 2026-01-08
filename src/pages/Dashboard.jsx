import React, { useState, useEffect } from 'react';
import { Plus, Folder, Code, ShoppingCart, Table, Database, ArrowRight, Loader } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';
import { useSubscription } from '../hooks/useSubscription';
import { UpgradeModal } from '../components/UpgradeModal';
import { Modal } from '../components/Modal';
import { InitialPlanSelector } from '../components/InitialPlanSelector';

export function Dashboard() {
    const navigate = useNavigate();
    const { session } = useAuth();
    const { subscription, limits, usage, canCreateProject, refreshSubscription } = useSubscription();
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [showUpgradeModal, setShowUpgradeModal] = useState(false);
    const [alertModal, setAlertModal] = useState({ isOpen: false, title: '', content: '' });
    const [showSuccessModal, setShowSuccessModal] = useState(false);
    const [showWelcomeModal, setShowWelcomeModal] = useState(false);

    // Modal States
    const [createModal, setCreateModal] = useState({ isOpen: false, name: '', type: 'web' });
    const [renameModal, setRenameModal] = useState({ isOpen: false, project: null, name: '' });
    const [deleteModal, setDeleteModal] = useState({ isOpen: false, project: null });

    useEffect(() => {
        let pollInterval;

        if (session) {
            fetchProjects();

            // Check for checkout success
            const params = new URLSearchParams(window.location.search);
            if (params.get('checkout') === 'success') {
                setShowSuccessModal(true);

                // Refresh subscription immediately
                refreshSubscription();

                // Start polling for subscription (in case webhook is slow)
                // Poll every 2 seconds for 30 seconds max
                let attempts = 0;
                pollInterval = setInterval(async () => {
                    attempts++;
                    await refreshSubscription();

                    // We can't easily check the result of refreshSubscription here since it updates state
                    // But if subscription becomes non-null, the component re-renders.
                    // We can stop polling if we see subscription in the component scope? 
                    // No, the closure captures the initial scope.
                    // So we just run it for a while.

                    if (attempts >= 15) {
                        clearInterval(pollInterval);
                    }
                }, 2000);

                // Clear the query param to prevent showing it again on reload?
                // Left it for now as per previous logic.
            }
        }

        return () => {
            if (pollInterval) clearInterval(pollInterval);
        };
    }, [session]);

    // Effect to stop polling if subscription is found? 
    // Implementation detail: The polling interval in the previous effect triggers the hook's fetch.
    useEffect(() => {
        if (subscription && showSuccessModal) {
            // Optional: could stop polling here if we had access to the interval ID, 
            // but the interval is local to the other effect.
            // The extra calls won't hurt much.
        }
    }, [subscription, showSuccessModal]);

    const fetchProjects = async () => {
        try {
            const { data, error } = await supabase
                .from('projects')
                .select('*')
                .order('created_at', { ascending: false });

            if (error) throw error;
            setProjects(data || []);
        } catch (err) {
            console.error('Error fetching projects:', err);
        } finally {
            setLoading(false);
        }
    };

    const handleCreateProject = (type = 'web') => {
        // Check project limit before creating
        if (!canCreateProject()) {
            setShowUpgradeModal(true);
            return;
        }
        setCreateModal({ isOpen: true, name: '', type });
    };

    const performCreateProject = async () => {
        const { name, type } = createModal;
        if (!name) return;

        setCreating(true);
        try {
            const { data, error } = await supabase
                .from('projects')
                .insert([{
                    user_id: session.user.id,
                    name,
                    type: type.toLowerCase(),
                    status: 'draft'
                }])
                .select()
                .single();

            if (error) throw error;

            // Seed the project with starter files
            const starterFiles = [
                {
                    project_id: data.id,
                    path: '/src/App.jsx',
                    content: `import React from 'react';\nexport default function App() {\n  return (\n    <div style={{ \n      height: '100vh', \n      width: '100vw', \n      display: 'flex', \n      alignItems: 'center', \n      justifyContent: 'center', \n      backgroundColor: '#2D2D2D', \n      color: '#888', \n      fontFamily: 'sans-serif' \n    }}>\n      <h1>Waiting for user...</h1>\n    </div>\n  );\n}`,
                    version: 1
                },
                {
                    project_id: data.id,
                    path: '/src/index.css',
                    content: `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\nbody {\n  margin: 0;\n  font-family: system-ui, -apple-system, sans-serif;\n  background: #111;\n  color: #fff;\n}`,
                    version: 1
                }
            ];

            const { error: seedError } = await supabase
                .from('project_files')
                .insert(starterFiles);

            if (seedError) console.error('Error seeding files:', seedError);

            setCreateModal({ isOpen: false, name: '', type: 'web' });
            navigate(`/project/${data.id}`);
        } catch (err) {
            console.error('Error creating project:', err);
            setAlertModal({
                isOpen: true,
                title: 'Creation Failed',
                content: 'Failed to create project. Please try again.'
            });
        } finally {
            setCreating(false);
        }
    };

    const performRenameProject = async () => {
        const { project, name } = renameModal;
        if (!project || !name || name === project.name) {
            setRenameModal({ isOpen: false, project: null, name: '' });
            return;
        }

        const { error } = await supabase.from('projects')
            .update({ name })
            .eq('id', project.id);

        if (error) {
            console.error('Error updating project:', error);
            setAlertModal({
                isOpen: true,
                title: 'Rename Failed',
                content: 'Failed to rename project. Please try again.'
            });
        } else {
            fetchProjects();
        }
        setRenameModal({ isOpen: false, project: null, name: '' });
    };

    const performDeleteProject = async () => {
        const { project } = deleteModal;
        if (!project) return;

        const { error } = await supabase.from('projects')
            .delete()
            .eq('id', project.id);

        if (error) {
            console.error('Error deleting project:', error);
            setAlertModal({
                isOpen: true,
                title: 'Deletion Failed',
                content: 'Failed to delete project. Please try again.'
            });
        } else {
            fetchProjects();
        }
        setDeleteModal({ isOpen: false, project: null });
    };

    const getTypeIcon = (type) => {
        switch (type) {
            case 'web': return <Code size={20} />;
            case 'ecommerce': return <ShoppingCart size={20} />;
            case 'spreadsheet': return <Table size={20} />;
            case 'database': return <Database size={20} />;
            default: return <Folder size={20} />;
        }
    };

    if (loading) return (
        <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-primary)' }}>
            <Loader className="animate-spin" size={32} />
        </div>

    );

    // Determine if at project limit
    const atProjectLimit = limits && usage.projectCount >= limits.max_projects;

    return (
        <div style={{ height: '100%', overflowY: 'auto' }}>
            <div className="container" style={{ padding: '2rem' }}>
                <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3rem', borderBottom: '1px solid var(--border-primary)', paddingBottom: '2rem' }}>
                    <div>
                        <h1 style={{ fontSize: '1.5rem', fontWeight: 400, letterSpacing: '0.05em' }}>MY PROJECTS</h1>
                        <p style={{ color: 'var(--text-secondary)', marginTop: '0.5rem', fontSize: '0.875rem' }}>
                            Manage and deploy your applications
                            {limits && (
                                <span style={{ marginLeft: '0.5rem', color: 'var(--text-muted)' }}>
                                    ({usage.projectCount}/{limits.max_projects} projects)
                                </span>
                            )}
                        </p>
                    </div>

                    <button
                        className="btn btn-primary"
                        onClick={() => handleCreateProject()}
                        disabled={creating}
                        style={{
                            opacity: atProjectLimit ? 0.7 : 1
                        }}
                    >
                        <Plus size={16} style={{ marginRight: '0.5rem' }} />
                        {creating ? 'Creating...' : 'New Project'}
                    </button>
                </header>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: '1.5rem' }}>
                    {projects.map(project => (
                        <div
                            key={project.id}
                            onClick={() => navigate(`/project/${project.id}`)}
                            style={{
                                border: '1px solid var(--border-primary)',
                                padding: '1.5rem',
                                background: 'var(--bg-secondary)',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '1rem',
                                transition: 'border-color 0.2s'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.borderColor = 'var(--accent-primary)'}
                            onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--border-primary)'}
                        >
                            {/* Header: Icon + Actions */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <div style={{ padding: '0.5rem', background: 'var(--bg-tertiary)', border: '1px solid var(--border-primary)' }}>
                                        {getTypeIcon(project.type)}
                                    </div>
                                    {/* Database connected indicator */}
                                    {project.supabase_connected_at && (
                                        <div
                                            style={{
                                                padding: '0.5rem',
                                                background: 'rgba(34, 197, 94, 0.1)',
                                                border: '1px solid rgba(34, 197, 94, 0.3)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.25rem'
                                            }}
                                            title="Database connected"
                                        >
                                            <Database size={16} style={{ color: '#22c55e' }} />
                                        </div>
                                    )}
                                </div>

                                {/* Actions & Status Row */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <span style={{
                                        fontSize: '0.75rem',
                                        textTransform: 'uppercase',
                                        padding: '0.25rem 0.5rem',
                                        border: '1px solid var(--border-primary)',
                                        color: (project.deployment_status === 'live' && project.has_pending_changes)
                                            ? '#93c5fd'
                                            : project.deployment_status === 'live'
                                                ? 'var(--accent-primary)'
                                                : 'var(--text-muted)',
                                        marginRight: '0.5rem',
                                        ...((project.deployment_status === 'live' && project.has_pending_changes) ? {
                                            background: 'linear-gradient(90deg, var(--bg-tertiary) 0%, rgba(59, 130, 246, 0.3) 50%, var(--bg-tertiary) 100%)',
                                            backgroundSize: '200% 100%',
                                            animation: 'shimmer 2s infinite',
                                            borderColor: 'rgba(59, 130, 246, 0.3)'
                                        } : {})
                                    }}>
                                        {(project.deployment_status === 'live' && project.has_pending_changes)
                                            ? 'Deploy Changes'
                                            : project.deployment_status === 'live'
                                                ? 'Live'
                                                : project.status}
                                    </span>

                                    {/* Rename Button */}
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setRenameModal({ isOpen: true, project, name: project.name });
                                        }}
                                        style={{
                                            background: 'transparent',
                                            border: 'none',
                                            color: 'var(--text-muted)',
                                            cursor: 'pointer',
                                            padding: '0.25rem',
                                            display: 'flex',
                                            alignItems: 'center'
                                        }}
                                        title="Rename Project"
                                    >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path></svg>
                                    </button>

                                    {/* Delete Button */}
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setDeleteModal({ isOpen: true, project });
                                        }}
                                        style={{
                                            background: 'transparent',
                                            border: 'none',
                                            color: 'var(--text-muted)',
                                            cursor: 'pointer',
                                            padding: '0.25rem',
                                            display: 'flex',
                                            alignItems: 'center'
                                        }}
                                        title="Delete Project"
                                        onMouseEnter={(e) => e.currentTarget.style.color = '#ff4444'}
                                        onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                                    >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                    </button>
                                </div>
                            </div>

                            <div>
                                <h3 style={{ fontSize: '1.125rem', fontWeight: 500, marginBottom: '0.25rem' }}>{project.name}</h3>
                                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Created: {new Date(project.created_at).toLocaleDateString()}</p>
                            </div>

                            <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', color: 'var(--accent-primary)', fontSize: '0.875rem' }}>
                                OPEN WORKSPACE <ArrowRight size={16} style={{ marginLeft: '0.5rem' }} />
                            </div>
                        </div>
                    ))}

                    {/* New Project Placeholder */}
                    <button
                        onClick={() => handleCreateProject()}
                        style={{
                            border: `1px dashed ${atProjectLimit ? 'var(--border-primary)' : 'var(--text-muted)'}`,
                            height: '100%',
                            minHeight: '250px',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: atProjectLimit ? 'var(--text-muted)' : 'var(--text-primary)',
                            background: 'transparent',
                            cursor: atProjectLimit ? 'not-allowed' : 'pointer',
                            opacity: atProjectLimit ? 0.5 : 1
                        }}
                        onMouseEnter={(e) => {
                            if (!atProjectLimit) {
                                e.currentTarget.style.borderColor = 'var(--accent-primary)';
                                e.currentTarget.style.color = 'var(--accent-primary)';
                            }
                        }}
                        onMouseLeave={(e) => {
                            if (!atProjectLimit) {
                                e.currentTarget.style.borderColor = 'var(--text-muted)';
                                e.currentTarget.style.color = 'var(--text-primary)';
                            }
                        }}
                    >
                        <Plus size={32} style={{ marginBottom: '1rem' }} />
                        <span style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                            {atProjectLimit ? 'Project Limit Reached' : 'Create New Project'}
                        </span>
                        {atProjectLimit && (
                            <span style={{ fontSize: '0.75rem', marginTop: '0.5rem', color: 'var(--accent-primary)' }}>
                                Upgrade to create more
                            </span>
                        )}
                    </button>
                </div>
            </div>

            <UpgradeModal
                isOpen={showUpgradeModal}
                onClose={() => setShowUpgradeModal(false)}
                reason="project_limit"
                currentPlan={subscription?.plan || 'preview'}
                suggestedPlan={subscription?.plan === 'basic' ? 'pro' : 'basic'}
            />

            {/* General Alert Modal */}
            <Modal
                isOpen={alertModal.isOpen}
                onClose={() => setAlertModal({ ...alertModal, isOpen: false })}
                title={alertModal.title}
                footer={
                    <button
                        onClick={() => setAlertModal({ ...alertModal, isOpen: false })}
                        className="btn btn-primary"
                    >
                        OK
                    </button>
                }
            >
                <p>{alertModal.content}</p>
            </Modal>

            {/* Blocking Initial Plan Selector */}
            {/* Show only if: not loading, no subscription, and not currently showing success/welcome modals (to prevent overlap during transition) */}
            {(!loading && !subscription && !showSuccessModal && !showWelcomeModal) && (
                <InitialPlanSelector
                    onSuccess={() => {
                        // Instead of reload, refresh subscription internally (already done in component)
                        // and show welcome modal
                        refreshSubscription();
                        setShowWelcomeModal(true);
                    }}
                />
            )}

            {/* Subscription Success Modal (Paid Plans) */}
            <Modal
                isOpen={showSuccessModal}
                onClose={() => { }} // Force user to use the button
                title="Subscription Successful!"
                footer={
                    <button
                        onClick={() => {
                            setShowSuccessModal(false);
                            setShowWelcomeModal(true);
                            // Clear query params
                            window.history.replaceState({}, document.title, window.location.pathname);
                        }}
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                    >
                        Continue to Projects
                    </button>
                }
            >
                <div style={{ textAlign: 'center', padding: '1rem' }}>
                    <div style={{
                        width: '64px', height: '64px',
                        background: 'rgba(16, 185, 129, 0.1)',
                        borderRadius: '50%',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        margin: '0 auto 1rem auto'
                    }}>
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
                    </div>
                    <p style={{ fontSize: '1.125rem', color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                        Thank you for subscribing!
                    </p>
                    <p style={{ color: 'var(--text-secondary)' }}>
                        Your account has been upgraded. You can now start building with Carbon.
                    </p>
                </div>
            </Modal>

            {/* Welcome Modal (All Users) */}
            <Modal
                isOpen={showWelcomeModal}
                onClose={() => setShowWelcomeModal(false)}
                title="Welcome to Carbon"
                footer={
                    <button
                        onClick={() => setShowWelcomeModal(false)}
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                    >
                        Let's Build!
                    </button>
                }
            >
                <div style={{ padding: '0.5rem' }}>
                    <p style={{ marginBottom: '1.5rem', color: 'var(--text-secondary)' }}>
                        Here are a few quick tips to help you get the most out of Carbon:
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        <div style={{ display: 'flex', gap: '1rem' }}>
                            <div style={{
                                background: 'var(--bg-tertiary)', width: '32px', height: '32px',
                                borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                flexShrink: 0
                            }}>1</div>
                            <div>
                                <h4 style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>Create a Project</h4>
                                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                                    Start by creating a new project from the dashboard. Choose "Web" for React apps.
                                </p>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '1rem' }}>
                            <div style={{
                                background: 'var(--bg-tertiary)', width: '32px', height: '32px',
                                borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                flexShrink: 0
                            }}>2</div>
                            <div>
                                <h4 style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>Chat with AI</h4>
                                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                                    Use the chat interface to describe what you want to build. Be specific!
                                </p>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '1rem' }}>
                            <div style={{
                                background: 'var(--bg-tertiary)', width: '32px', height: '32px',
                                borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                flexShrink: 0
                            }}>3</div>
                            <div>
                                <h4 style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>Iterate & Deploy</h4>
                                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                                    Refine your app with follow-up prompts, then deploy it to share with the world.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </Modal>

            {/* Create Project Modal */}
            <Modal
                isOpen={createModal.isOpen}
                onClose={() => setCreateModal({ ...createModal, isOpen: false })}
                title="Create New Project"
                footer={
                    <>
                        <button
                            onClick={() => setCreateModal({ ...createModal, isOpen: false })}
                            className="btn"
                            style={{ background: 'transparent', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
                        >
                            Cancel
                        </button>
                        <button
                            onClick={performCreateProject}
                            className="btn btn-primary"
                            disabled={!createModal.name.trim() || creating}
                        >
                            {creating ? 'Creating...' : 'Create Project'}
                        </button>
                    </>
                }
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem', fontWeight: 500 }}>Project Name</label>
                        <input
                            type="text"
                            value={createModal.name}
                            onChange={(e) => setCreateModal({ ...createModal, name: e.target.value })}
                            placeholder="My Awesome Project"
                            style={{
                                width: '100%',
                                padding: '0.75rem',
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-primary)',
                                borderRadius: '6px',
                                color: 'var(--text-primary)',
                                outline: 'none'
                            }}
                            autoFocus
                            onKeyDown={(e) => e.key === 'Enter' && performCreateProject()}
                        />
                    </div>
                </div>
            </Modal>

            {/* Rename Project Modal */}
            <Modal
                isOpen={renameModal.isOpen}
                onClose={() => setRenameModal({ ...renameModal, isOpen: false })}
                title="Rename Project"
                footer={
                    <>
                        <button
                            onClick={() => setRenameModal({ ...renameModal, isOpen: false })}
                            className="btn"
                            style={{ background: 'transparent', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
                        >
                            Cancel
                        </button>
                        <button
                            onClick={performRenameProject}
                            className="btn btn-primary"
                            disabled={!renameModal.name.trim()}
                        >
                            Save Changes
                        </button>
                    </>
                }
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.875rem', fontWeight: 500 }}>Project Name</label>
                        <input
                            type="text"
                            value={renameModal.name}
                            onChange={(e) => setRenameModal({ ...renameModal, name: e.target.value })}
                            style={{
                                width: '100%',
                                padding: '0.75rem',
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-primary)',
                                borderRadius: '6px',
                                color: 'var(--text-primary)',
                                outline: 'none'
                            }}
                            autoFocus
                            onKeyDown={(e) => e.key === 'Enter' && performRenameProject()}
                        />
                    </div>
                </div>
            </Modal>

            {/* Delete Project Modal */}
            <Modal
                isOpen={deleteModal.isOpen}
                onClose={() => setDeleteModal({ ...deleteModal, isOpen: false })}
                title="Delete Project"
                footer={
                    <>
                        <button
                            onClick={() => setDeleteModal({ ...deleteModal, isOpen: false })}
                            className="btn"
                            style={{ background: 'transparent', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)' }}
                        >
                            Cancel
                        </button>
                        <button
                            onClick={performDeleteProject}
                            className="btn"
                            style={{
                                background: '#dc2626',
                                color: 'white',
                                border: 'none'
                            }}
                        >
                            Delete Project
                        </button>
                    </>
                }
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <p style={{ color: 'var(--text-secondary)' }}>
                        Are you sure you want to delete <strong style={{ color: 'var(--text-primary)' }}>{deleteModal.project?.name}</strong>?
                        This action cannot be undone.
                    </p>
                </div>
            </Modal>

            {/* Shimmer animation for pending changes status */}
            <style>{`
                @keyframes shimmer {
                    0% { background-position: -200% 0; }
                    100% { background-position: 200% 0; }
                }
            `}</style>
        </div>

    );
}

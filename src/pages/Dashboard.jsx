import React, { useState, useEffect } from 'react';
import { Plus, Folder, Code, ShoppingCart, Table, Database, ArrowRight, Loader } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';
import { useSubscription } from '../hooks/useSubscription';
import { UpgradeModal } from '../components/UpgradeModal';

export function Dashboard() {
    const navigate = useNavigate();
    const { session } = useAuth();
    const { subscription, limits, usage, canCreateProject } = useSubscription();
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [showUpgradeModal, setShowUpgradeModal] = useState(false);

    useEffect(() => {
        if (session) {
            fetchProjects();
        }
    }, [session]);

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

    const handleCreateProject = async (type = 'web') => {
        // Check project limit before creating
        if (!canCreateProject()) {
            setShowUpgradeModal(true);
            return;
        }

        setCreating(true);
        try {
            const name = prompt('Enter Project Name:');
            if (!name) {
                setCreating(false);
                return;
            }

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

            navigate(`/project/${data.id}`);
        } catch (err) {
            console.error('Error creating project:', err);
            alert('Failed to create project');
        } finally {
            setCreating(false);
        }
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
                            Manage and deploy your agentic applications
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
                                <div style={{ padding: '0.5rem', background: 'var(--bg-tertiary)', border: '1px solid var(--border-primary)' }}>
                                    {getTypeIcon(project.type)}
                                </div>

                                {/* Actions & Status Row */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <span style={{
                                        fontSize: '0.75rem',
                                        textTransform: 'uppercase',
                                        padding: '0.25rem 0.5rem',
                                        border: '1px solid var(--border-primary)',
                                        color: project.status === 'live' ? 'var(--accent-primary)' : 'var(--text-muted)',
                                        marginRight: '0.5rem'
                                    }}>
                                        {project.status}
                                    </span>

                                    {/* Rename Button */}
                                    <button
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            const newName = prompt('Rename Project:', project.name);
                                            if (newName && newName !== project.name) {
                                                const { error } = await supabase.from('projects')
                                                    .update({ name: newName })
                                                    .eq('id', project.id);

                                                if (error) {
                                                    console.error('Error updating project:', error);
                                                    alert('Failed to rename project');
                                                } else {
                                                    fetchProjects();
                                                }
                                            }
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
                                        onClick={async (e) => {
                                            e.stopPropagation();
                                            if (window.confirm('Are you sure you want to delete this project? This action cannot be undone.')) {
                                                const { error } = await supabase.from('projects')
                                                    .delete()
                                                    .eq('id', project.id);

                                                if (error) {
                                                    console.error('Error deleting project:', error);
                                                    alert('Failed to delete project');
                                                } else {
                                                    fetchProjects();
                                                }
                                            }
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

            {/* Upgrade Modal */}
            <UpgradeModal
                isOpen={showUpgradeModal}
                onClose={() => setShowUpgradeModal(false)}
                reason="project_limit"
                currentPlan={subscription?.plan || 'preview'}
                suggestedPlan={subscription?.plan === 'basic' ? 'pro' : 'basic'}
            />
        </div>

    );
}

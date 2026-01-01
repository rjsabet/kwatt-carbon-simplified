import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronRight, CheckCircle, XCircle, Loader, Terminal } from 'lucide-react';

const TOOL_MAPPINGS = {
    'list_dir': 'Scanning directory',
    'view_file': 'Reading file',
    'write_to_file': 'Writing code',
    'replace_file_content': 'Updating file',
    'grep_search': 'Searching codebase',
    'find_by_name': 'Finding file',
    'run_command': 'Running command',
    'codebase_search': 'Analyzing codebase'
};

export const ProgressUpdates = ({ actions = [] }) => {
    // Auto-open if there is active loading
    const [isOpen, setIsOpen] = useState(true);
    const hasActive = actions.some(a => a.status === 'calling');

    useEffect(() => {
        if (hasActive) setIsOpen(true);
    }, [hasActive]);

    if (!actions.length) return null;

    // Grouping logic (optional, but requested to fix "long list")
    // For now, let's just make it look better with mappings. 
    // If list is too long, we scroll it.

    return (
        <div style={{
            margin: '0.5rem 0',
            border: '1px solid var(--border-primary)',
            borderRadius: '8px',
            background: 'var(--bg-tertiary)',
            overflow: 'hidden'
        }}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.5rem 0.75rem',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    fontSize: '0.75rem'
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span style={{ fontWeight: 600 }}>Progress Updates</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    {hasActive && <Loader size={12} className="animate-spin" />}
                    <span style={{ opacity: 0.7 }}>{actions.length} steps</span>
                </div>
            </button>

            {isOpen && (
                <div className="custom-scrollbar" style={{
                    padding: '0.5rem',
                    borderTop: '1px solid var(--border-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.25rem',
                    maxHeight: '200px', // Limit height
                    overflowY: 'auto'
                }}>
                    {actions.map((action, idx) => (
                        <div key={idx} style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '0.5rem',
                            padding: '0.25rem 0.5rem',
                            fontSize: '0.75rem',
                            color: 'var(--text-secondary)'
                        }}>
                            <div style={{ marginTop: '2px' }}>
                                {action.status === 'calling' && <Loader size={12} className="animate-spin" style={{ color: 'var(--accent-primary)' }} />}
                                {action.status === 'success' && <CheckCircle size={12} style={{ color: 'var(--accent-secondary)' }} />}
                                {action.status === 'error' && <XCircle size={12} style={{ color: '#ef4444' }} />}
                            </div>
                            <div style={{ flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <span style={{ fontFamily: 'monospace', color: 'var(--text-primary)' }}>
                                        {TOOL_MAPPINGS[action.tool] || action.tool}
                                    </span>
                                    {/* Optional: Show filename if available in tool input? 
                                        We don't have input here easily without parsing. 
                                        Let's keep it simple for now. */}
                                    {action.status === 'calling' && <span style={{ fontStyle: 'italic', opacity: 0.7 }}>Running...</span>}
                                </div>
                                {action.error && (
                                    <div style={{ color: '#ef4444', marginTop: '0.1rem' }}>{action.error}</div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

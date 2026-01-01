import React from 'react';
import { FileCode, FileJson, FileType, File } from 'lucide-react';

const getFileIcon = (filename) => {
    if (filename.endsWith('.jsx') || filename.endsWith('.js') || filename.endsWith('.ts') || filename.endsWith('.tsx')) {
        return <FileCode size={14} color="#6366f1" />;
    }
    if (filename.endsWith('.json')) {
        return <FileJson size={14} color="#f59e0b" />;
    }
    if (filename.endsWith('.css')) {
        return <FileType size={14} color="#3b82f6" />; // Using FileType for style files
    }
    return <File size={14} color="#9ca3af" />;
};

const getFileTypeLabel = (filename) => {
    const ext = filename.split('.').pop()?.toUpperCase() || 'FILE';
    return ext;
};

export const FileEditsList = ({ files = [] }) => {
    if (!files.length) return null;

    return (
        <div style={{
            marginTop: '1rem',
            padding: '1rem',
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-primary)',
            borderRadius: '12px',
        }}>
            <h4 style={{
                margin: '0 0 0.75rem 0',
                fontSize: '0.875rem',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.05em'
            }}>
                Files Edited
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {files.map((file, idx) => (
                    <div key={idx} style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.5rem 0.75rem',
                        background: 'var(--bg-secondary)',
                        borderRadius: '6px',
                        border: '1px solid var(--border-primary)'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            {getFileIcon(file)}
                            <span style={{
                                fontFamily: 'monospace',
                                fontSize: '0.85rem',
                                color: 'var(--text-primary)'
                            }}>
                                {file.startsWith('/') ? file.slice(1) : file}
                            </span>
                        </div>
                        <span style={{
                            fontSize: '0.7rem',
                            color: 'var(--text-muted)',
                            fontWeight: 500,
                            padding: '0.1rem 0.4rem',
                            background: 'rgba(255,255,255,0.05)',
                            borderRadius: '4px'
                        }}>
                            {getFileTypeLabel(file)}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};

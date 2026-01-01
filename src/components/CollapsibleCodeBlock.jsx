import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { CodeHighlighter, detectLanguage } from './CodeHighlighter';

/**
 * CollapsibleCodeBlock - Expandable code block for streaming AI responses
 *
 * Props:
 * - path: file path being updated
 * - code: the code content
 * - isStreaming: whether the content is still streaming
 * - isNewFile: whether this is a new file or modification
 */
export function CollapsibleCodeBlock({ path, code, isStreaming, isNewFile }) {
    const [isExpanded, setIsExpanded] = useState(false);
    const codeContainerRef = useRef(null);

    // Auto-scroll to bottom when streaming and expanded
    useEffect(() => {
        if (isExpanded && isStreaming && codeContainerRef.current) {
            codeContainerRef.current.scrollTop = codeContainerRef.current.scrollHeight;
        }
    }, [code, isExpanded, isStreaming]);

    // Generate summary text
    const filename = path?.split('/').pop() || 'file';
    const summary = isNewFile ? `Added ${filename}` : `Modified ${filename}`;
    const language = detectLanguage(path);

    return (
        <div style={{
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-primary)',
            margin: '0.5rem 0',
            overflow: 'hidden'
        }}>
            {/* Header - always visible */}
            <div
                onClick={() => setIsExpanded(!isExpanded)}
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.75rem',
                    cursor: 'pointer',
                    background: 'var(--bg-secondary)',
                    borderBottom: isExpanded ? '1px solid var(--border-primary)' : 'none',
                    userSelect: 'none'
                }}
            >
                {/* Chevron */}
                {isExpanded ? (
                    <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                ) : (
                    <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                )}

                {/* Status indicator */}
                <div style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: isStreaming ? '#ffaa00' : 'var(--accent-primary)',
                    animation: isStreaming ? 'pulse 1.5s infinite' : 'none'
                }} />

                {/* Text */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                        {filename}
                    </span>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        {isStreaming ? 'Generating...' : (isNewFile ? 'New File' : 'Updated')}
                    </span>
                </div>
            </div>

            {/* Expandable content */}
            {isExpanded && (
                <div>
                    {/* Code block with scroll */}
                    <div
                        ref={codeContainerRef}
                        style={{
                            maxHeight: '300px',
                            overflow: 'auto'
                        }}
                    >
                        <CodeHighlighter code={code} language={language} maxHeight="none" />
                    </div>

                    {/* File path footer */}
                    <div style={{
                        padding: '0.5rem 0.75rem',
                        borderTop: '1px solid var(--border-primary)',
                        background: 'var(--bg-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem'
                    }}>
                        <div style={{
                            width: '6px',
                            height: '6px',
                            borderRadius: '50%',
                            background: 'var(--accent-primary)'
                        }} />
                        <span style={{
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)'
                        }}>
                            Updated File: <span style={{
                                fontFamily: 'monospace',
                                color: 'var(--text-primary)'
                            }}>{path}</span>
                        </span>
                    </div>
                </div>
            )}

            {/* CSS for pulse animation */}
            <style>{`
                @keyframes pulse {
                    0%, 100% { opacity: 1; }
                    50% { opacity: 0.4; }
                }
            `}</style>
        </div>
    );
}

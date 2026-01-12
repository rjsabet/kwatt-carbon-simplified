import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronRight, Lock } from 'lucide-react';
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
export function CollapsibleCodeBlock({ path, code, changes, isStreaming, isNewFile, type, canExpand = true, isComplete = false }) {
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
    const summary = isNewFile ? `Added ${filename}` : (type === 'UPDATE' ? `Modified ${filename}` : `Updated ${filename}`);

    // Determine if this specific file block is still being written
    const isFileStreaming = isStreaming && !isComplete;

    // Generate streaming status text
    const streamingText = type === 'UPDATE' ? `Modifying ${filename}...` : `Writing ${filename}...`;
    const language = detectLanguage(path);

    return (
        <div style={{
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-primary)',
            margin: '0.5rem 0',
            overflow: 'hidden',
            borderRadius: '6px' // Added rounded corners to blocks
        }}>
            {/* Header - always visible */}
            <div
                onClick={() => canExpand && setIsExpanded(!isExpanded)}
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.75rem',
                    cursor: canExpand ? 'pointer' : 'default',
                    background: 'var(--bg-secondary)',
                    borderBottom: isExpanded ? '1px solid var(--border-primary)' : 'none',
                    userSelect: 'none'
                }}
            >
                {/* Chevron or Lock icon */}
                {canExpand ? (
                    isExpanded ? (
                        <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                    ) : (
                        <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                    )
                ) : (
                    <Lock size={14} style={{ color: 'var(--text-muted)' }} />
                )}

                {/* Status indicator - turns green when file is complete */}
                <div style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: isFileStreaming ? '#ffaa00' : 'var(--accent-primary)',
                    animation: isFileStreaming ? 'pulse 1.5s infinite' : 'none'
                }} />

                {/* Text - shows specific action during streaming */}
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {isFileStreaming ? streamingText : summary}
                </span>
            </div>

            {/* Expandable content */}
            {isExpanded && (
                <div>
                    {/* Content Area */}
                    <div
                        ref={codeContainerRef}
                        style={{
                            maxHeight: '300px',
                            overflow: 'auto',
                            background: '#1e1e1e' // Ensure dark bg for code
                        }}
                    >
                        {changes ? (
                            // Render Diff View
                            <div style={{ padding: '0.75rem', fontSize: '0.8rem' }}>
                                {changes.map((change, j) => (
                                    <div key={j} style={{ marginBottom: j < changes.length - 1 ? '0.75rem' : 0 }}>
                                        <div style={{
                                            background: 'rgba(255, 100, 100, 0.1)',
                                            borderLeft: '3px solid #ff6b6b',
                                            padding: '0.5rem',
                                            marginBottom: '0.25rem',
                                            fontFamily: 'monospace',
                                            fontSize: '0.75rem',
                                            whiteSpace: 'pre-wrap',
                                            color: '#ff8a8a',
                                            overflowWrap: 'anywhere'
                                        }}>
                                            {change.from}
                                        </div>
                                        <div style={{
                                            background: 'rgba(100, 255, 100, 0.1)',
                                            borderLeft: '3px solid #69db7c',
                                            padding: '0.5rem',
                                            fontFamily: 'monospace',
                                            fontSize: '0.75rem',
                                            whiteSpace: 'pre-wrap',
                                            color: '#8ce99a',
                                            overflowWrap: 'anywhere'
                                        }}>
                                            {change.to}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            // Render Full Code
                            <CodeHighlighter code={code} language={language} maxHeight="none" />
                        )}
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
                            {changes ? 'Modifying: ' : 'File: '} <span style={{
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

import React from 'react';
import { MessageCircle, Loader } from 'lucide-react';

export function FloatingChatButton({
    onClick,
    unreadCount = 0,
    isStreaming = false
}) {
    return (
        <button
            onClick={onClick}
            className={isStreaming ? 'chat-fab-streaming' : ''}
            style={{
                position: 'fixed',
                bottom: '24px',
                left: '24px',
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                background: 'var(--accent-primary)',
                border: 'none',
                boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 1000,
                transition: 'transform 0.2s, box-shadow 0.2s'
            }}
            onMouseEnter={e => {
                e.currentTarget.style.transform = 'scale(1.05)';
                e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.4)';
            }}
            onMouseLeave={e => {
                e.currentTarget.style.transform = 'scale(1)';
                e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
            }}
        >
            {isStreaming ? (
                <Loader
                    size={24}
                    color="white"
                    style={{ animation: 'spin 1s linear infinite' }}
                />
            ) : (
                <MessageCircle size={24} color="white" />
            )}

            {/* Unread Badge */}
            {unreadCount > 0 && !isStreaming && (
                <span style={{
                    position: 'absolute',
                    top: '-4px',
                    right: '-4px',
                    background: '#ff4444',
                    color: 'white',
                    borderRadius: '50%',
                    width: '22px',
                    height: '22px',
                    fontSize: '0.75rem',
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '2px solid var(--bg-primary)'
                }}>
                    {unreadCount > 9 ? '9+' : unreadCount}
                </span>
            )}

            {/* Typing Indicator Label (when streaming) */}
            {isStreaming && (
                <span style={{
                    position: 'absolute',
                    bottom: '-8px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    background: 'var(--bg-secondary)',
                    padding: '2px 8px',
                    borderRadius: '8px',
                    fontSize: '0.65rem',
                    color: 'var(--accent-primary)',
                    whiteSpace: 'nowrap',
                    border: '1px solid var(--border-primary)'
                }}>
                    typing...
                </span>
            )}
        </button>
    );
}

import React, { useEffect, useRef } from 'react';
import { useSandpack } from "@codesandbox/sandpack-react";

const MAX_AUTO_LOOPS = 5; // Allow 5 consecutive auto-fixes before asking user

// Bundler Error Listener - captures Sandpack build errors
export const BundlerErrorListener = ({
    isStreaming,
    autoLoopCount,
    setAutoLoopCount,
    triggerAutoFix,
    setMessages,
    autoFixStoppedRef,
    autoLoopTimeoutRef,
    onBundlerStart // Callback to reset parent error state
}) => {
    const { sandpack, listen } = useSandpack();
    const lastBundlerErrorRef = useRef('');
    const wasStreamingRef = useRef(false);
    const shownPromptsRef = useRef(new Set());

    // Log mount for debugging
    useEffect(() => {
        // console.log('[AutoFix] BundlerErrorListener mounted');

        // Poll for errors as a backup mechanism
        const pollInterval = setInterval(() => {
            if (sandpack.error) {
                // console.log('[AutoFix] Poll detected error:', sandpack.error);
            }
        }, 2000);

        return () => {
            // console.log('[AutoFix] BundlerErrorListener unmounted');
            clearInterval(pollInterval);
        };
    }, [sandpack]);

    // Listen to Sandpack messages for more comprehensive error detection
    useEffect(() => {
        const handleSandpackError = (errorMessage) => {
            if (!errorMessage) return;
            if (lastBundlerErrorRef.current === errorMessage) return;
            if (autoFixStoppedRef.current || isStreaming) return;

            // Show helpful message if at max loops
            if (autoLoopCount >= MAX_AUTO_LOOPS) {
                if (!shownPromptsRef.current.has(errorMessage)) {
                    shownPromptsRef.current.add(errorMessage);
                    setMessages(prev => [...prev, {
                        role: 'assistant',
                        content: `I've tried to fix this error several times but it's still occurring:\n\n**Error:** \`${errorMessage}\`\n\n**Would you like me to:**\n1. **Keep trying** - I'll make 5 more attempts to fix this\n2. **Rollback** - Use the "Rollback to here" button on a previous message to restore a working version, then try your request again with more details\n\nJust reply "keep trying" or use the rollback button above.`,
                        isAutoFixPrompt: true,
                        errorToFix: errorMessage
                    }]);
                }
                return;
            }

            lastBundlerErrorRef.current = errorMessage;
            console.log('[AutoFix] Triggering fix for:', errorMessage);

            if (!autoLoopTimeoutRef.current) {
                autoLoopTimeoutRef.current = setTimeout(() => {
                    autoLoopTimeoutRef.current = null;
                    if (autoFixStoppedRef.current) return;
                    setAutoLoopCount(prev => prev + 1);
                    triggerAutoFix(`Fix this build error: "${errorMessage}". Check for syntax errors like missing semicolons, brackets, or typos.`);
                }, 2000);
            }
        };

        // console.log('[AutoFix] Setting up Sandpack listener');
        const unsubscribe = listen((msg) => {
            // Catch compile/transform errors from the bundler
            if (msg.type === 'action' && msg.action === 'show-error') {
                handleSandpackError(msg.message || msg.title || 'Unknown build error');
            }

            // Catch console errors
            if (msg.type === 'console' && msg.log?.some(l => l.method === 'error')) {
                const errorLog = msg.log.find(l => l.method === 'error');
                if (errorLog?.data?.[0]) {
                    const errorText = String(errorLog.data[0]);
                    // Skip React DevTools and other noise
                    if (!errorText.includes('DevTools') && !errorText.includes('ResizeObserver')) {
                        handleSandpackError(errorText.substring(0, 500));
                    }
                }
            }

            // Catch bundler state errors
            if (msg.type === 'state' && msg.state?.bundlerState?.errorMessage) {
                handleSandpackError(msg.state.bundlerState.errorMessage);
            }

            // Catch compile errors
            if (msg.type === 'compile-error' || msg.type === 'transform-error') {
                handleSandpackError(msg.message || msg.error || 'Compilation error');
            }
        });
        return () => unsubscribe();
    }, [listen, isStreaming, autoLoopCount, autoFixStoppedRef, setAutoLoopCount, triggerAutoFix, setMessages, autoLoopTimeoutRef]);

    // Reset last error when bundling starts, allowing retries for persistent errors
    useEffect(() => {
        if (sandpack.status === 'running') {
            lastBundlerErrorRef.current = ''; // Reset local bundler error ref
            if (onBundlerStart) onBundlerStart(); // Reset parent error ref
        }
    }, [sandpack.status, onBundlerStart]);

    // Reset the last error when streaming completes so same error can re-trigger
    useEffect(() => {
        if (wasStreamingRef.current && !isStreaming) {
            // Streaming just finished - reset so errors can be re-detected
            lastBundlerErrorRef.current = '';
            shownPromptsRef.current.clear();
            console.log('[AutoFix] Streaming finished, reset error detection');
        }
        wasStreamingRef.current = isStreaming;
    }, [isStreaming]);

    useEffect(() => {
        // Check for bundler errors - status can be 'idle' with error, or explicit error state
        const hasError = sandpack.error && (sandpack.status === 'idle' || sandpack.status === 'error');

        if (hasError) {
            const errorMessage = sandpack.error.message || String(sandpack.error);

            // Avoid duplicate errors within same cycle
            if (lastBundlerErrorRef.current === errorMessage) return;
            lastBundlerErrorRef.current = errorMessage;

            // Don't auto-fix if stopped or streaming
            if (autoFixStoppedRef.current || isStreaming) return;

            // Don't trigger if already at max loops - show helpful message instead
            if (autoLoopCount >= MAX_AUTO_LOOPS) {
                // Only show the message once per error (use ref to avoid stale closure)
                if (!shownPromptsRef.current.has(errorMessage)) {
                    shownPromptsRef.current.add(errorMessage);
                    setMessages(prev => [...prev, {
                        role: 'assistant',
                        content: `I've tried to fix this error several times but it's still occurring:\n\n**Error:** \`${errorMessage}\`\n\n**Would you like me to:**\n1. **Keep trying** - I'll make 5 more attempts to fix this\n2. **Rollback** - Use the "Rollback to here" button on a previous message to restore a working version, then try your request again with more details\n\nJust reply "keep trying" or use the rollback button above.`,
                        isAutoFixPrompt: true,
                        errorToFix: errorMessage
                    }]);
                }
                return;
            }

            // Schedule auto-fix for bundler error
            if (!autoLoopTimeoutRef.current) {
                console.log('[AutoFix] Bundler error detected:', errorMessage);
                autoLoopTimeoutRef.current = setTimeout(() => {
                    autoLoopTimeoutRef.current = null;
                    if (autoFixStoppedRef.current) return;

                    setAutoLoopCount(prev => prev + 1);
                    const errorMsg = `Fix this bundler/build error: "${errorMessage}". This is likely a syntax error (missing semicolon, bracket, etc.) or incorrect code.`;
                    triggerAutoFix(errorMsg);
                }, 2000); // 2s delay for error to stabilize
            }
        }
    }, [sandpack.status, sandpack.error, isStreaming, autoLoopCount, autoFixStoppedRef, setAutoLoopCount, triggerAutoFix, setMessages, autoLoopTimeoutRef]);

    return null;
};

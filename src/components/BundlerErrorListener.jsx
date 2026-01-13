import React, { useEffect, useRef } from 'react';
import { useSandpack } from "@codesandbox/sandpack-react";

const MAX_AUTO_LOOPS = 5; // Allow 5 consecutive auto-fixes before asking user

// Helper to extract package name from import resolution errors
const extractMissingPackage = (errorMessage) => {
    // Pattern: Failed to resolve import "package-name" or 'package-name'
    const importMatch = errorMessage.match(/Failed to resolve import ["']([^"']+)["']/i);
    if (importMatch) {
        const importPath = importMatch[1];
        // Get the package name (first part before any slash for scoped packages, or split path)
        // Handle scoped packages (@org/package) and regular packages
        if (importPath.startsWith('@')) {
            const parts = importPath.split('/');
            return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : importPath;
        }
        return importPath.split('/')[0];
    }

    // Pattern: Cannot find module 'package-name'
    const moduleMatch = errorMessage.match(/Cannot find module ["']([^"']+)["']/i);
    if (moduleMatch) {
        const modulePath = moduleMatch[1];
        if (modulePath.startsWith('@')) {
            const parts = modulePath.split('/');
            return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : modulePath;
        }
        return modulePath.split('/')[0];
    }

    // Pattern: Module not found: Error: Can't resolve 'package-name'
    const resolveMatch = errorMessage.match(/Can't resolve ["']([^"']+)["']/i);
    if (resolveMatch) {
        const resolvePath = resolveMatch[1];
        if (resolvePath.startsWith('@')) {
            const parts = resolvePath.split('/');
            return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : resolvePath;
        }
        return resolvePath.split('/')[0];
    }

    return null;
};

// Check if error is a Vite-specific error
const isViteError = (errorMessage) => {
    return errorMessage.includes('[plugin:vite') ||
        errorMessage.includes('vite:') ||
        errorMessage.includes('Failed to resolve import') ||
        errorMessage.includes('[vite]');
};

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

    // Generate the appropriate auto-fix message based on error type
    const generateAutoFixMessage = (errorMessage) => {
        const missingPackage = extractMissingPackage(errorMessage);

        if (missingPackage) {
            // Skip common built-in or React packages that shouldn't need manual addition
            const skipPackages = ['react', 'react-dom', 'react/jsx-runtime'];
            if (skipPackages.includes(missingPackage)) {
                return `Fix this import error: "${errorMessage}". Check if the import path is correct.`;
            }

            return `Fix this import error: "${errorMessage}"

**CRITICAL: Missing Package "${missingPackage}"**
1. First, check if "${missingPackage}" exists in the package.json dependencies
2. If NOT present, you MUST add it to package.json dependencies with an appropriate version
3. Use the package documentation tool if you need to check the correct usage: [TOOL_USE:lookup_package_docs:{"packageName":"${missingPackage}"}]
4. Then verify all imports of "${missingPackage}" use the correct syntax

Example fix for package.json:
[UPDATE: /package.json]
<<<< SEARCH
  "dependencies": {
====
  "dependencies": {
    "${missingPackage}": "latest",
>>>>
[END]`;
        }

        // Check if it's a Vite-specific error
        if (isViteError(errorMessage)) {
            return `Fix this Vite build error: "${errorMessage}". 

This is a Vite bundler error. Check:
1. All imports use correct paths (relative paths start with ./ or ../)
2. All external packages are listed in package.json dependencies
3. No circular imports exist
4. All imported files exist`;
        }

        // Default error message
        return `Fix this build error: "${errorMessage}". Check for syntax errors like missing semicolons, brackets, or typos.`;
    };

    // Log mount for debugging
    useEffect(() => {
        // Poll for errors as a backup mechanism
        const pollInterval = setInterval(() => {
            if (sandpack.error) {
                // console.log('[AutoFix] Poll detected error:', sandpack.error);
            }
        }, 2000);

        return () => {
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

                    const missingPackage = extractMissingPackage(errorMessage);
                    const packageHint = missingPackage
                        ? `\n\n**Hint:** This appears to be a missing package error for "${missingPackage}". Make sure it's added to package.json dependencies.`
                        : '';

                    setMessages(prev => [...prev, {
                        role: 'assistant',
                        content: `I've tried to fix this error several times but it's still occurring:\n\n**Error:** \`${errorMessage}\`${packageHint}\n\n**Would you like me to:**\n1. **Keep trying** - I'll make 5 more attempts to fix this\n2. **Rollback** - Use the "Rollback to here" button on a previous message to restore a working version, then try your request again with more details\n\nJust reply "keep trying" or use the rollback button above.`,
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

                    const fixMessage = generateAutoFixMessage(errorMessage);
                    triggerAutoFix(fixMessage);
                }, 2000);
            }
        };

        const unsubscribe = listen((msg) => {
            // Catch compile/transform errors from the bundler
            if (msg.type === 'action' && msg.action === 'show-error') {
                handleSandpackError(msg.message || msg.title || 'Unknown build error');
            }

            // Catch console errors (including Vite overlay errors)
            if (msg.type === 'console' && msg.log?.some(l => l.method === 'error')) {
                const errorLog = msg.log.find(l => l.method === 'error');
                if (errorLog?.data?.[0]) {
                    const errorText = String(errorLog.data[0]);
                    // Skip infrastructure noise that can't be fixed by code changes
                    const isInfrastructureNoise =
                        errorText.includes('DevTools') ||
                        errorText.includes('ResizeObserver') ||
                        errorText.includes('favicon.ico') ||
                        errorText.includes('BroadcastChannel') ||
                        errorText.includes('no response received') ||
                        errorText.includes('worker communication') ||
                        errorText.includes('Process.exit') ||
                        errorText.includes('FetchEvent.respondWith') ||
                        errorText.includes('hmr') && errorText.includes('reload');

                    if (!isInfrastructureNoise) {
                        handleSandpackError(errorText.substring(0, 500));
                    }
                }
            }

            // Catch Vite/module errors from warnings or logs
            if (msg.type === 'console' && msg.log?.some(l => l.method === 'warn' || l.method === 'log')) {
                const warnLog = msg.log.find(l =>
                    (l.method === 'warn' || l.method === 'log') &&
                    l.data?.[0] &&
                    (String(l.data[0]).includes('[vite]') ||
                        String(l.data[0]).includes('Failed to resolve') ||
                        String(l.data[0]).includes('Failed to load') ||
                        String(l.data[0]).includes('Module not found'))
                );
                if (warnLog?.data?.[0]) {
                    handleSandpackError(String(warnLog.data[0]).substring(0, 500));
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

            // Catch Vite-specific error messages
            if (msg.type === 'error' || msg.type === 'overlay-error') {
                const errorMsg = msg.message || msg.error || '';
                // Skip infrastructure errors
                if (!errorMsg.includes('BroadcastChannel') && !errorMsg.includes('worker')) {
                    handleSandpackError(errorMsg || String(msg));
                }
            }

            // Catch start errors (bundler failed to start)
            if (msg.type === 'start' && msg.error) {
                handleSandpackError(String(msg.error));
            }

            // Catch any message that has an error property (but filter noise)
            if (msg.error && typeof msg.error === 'string') {
                const errorStr = msg.error;
                if (!errorStr.includes('BroadcastChannel') && !errorStr.includes('timeout')) {
                    handleSandpackError(errorStr);
                }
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

                    const missingPackage = extractMissingPackage(errorMessage);
                    const packageHint = missingPackage
                        ? `\n\n**Hint:** This appears to be a missing package error for "${missingPackage}". Make sure it's added to package.json dependencies.`
                        : '';

                    setMessages(prev => [...prev, {
                        role: 'assistant',
                        content: `I've tried to fix this error several times but it's still occurring:\n\n**Error:** \`${errorMessage}\`${packageHint}\n\n**Would you like me to:**\n1. **Keep trying** - I'll make 5 more attempts to fix this\n2. **Rollback** - Use the "Rollback to here" button on a previous message to restore a working version, then try your request again with more details\n\nJust reply "keep trying" or use the rollback button above.`,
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
                    const fixMessage = generateAutoFixMessage(errorMessage);
                    triggerAutoFix(fixMessage);
                }, 2000); // 2s delay for error to stabilize
            }
        }
    }, [sandpack.status, sandpack.error, isStreaming, autoLoopCount, autoFixStoppedRef, setAutoLoopCount, triggerAutoFix, setMessages, autoLoopTimeoutRef]);

    return null;
};

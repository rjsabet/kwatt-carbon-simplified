
import React, { useState, useEffect, useRef } from 'react';
import { Send, Play, RotateCcw, RotateCw, Upload, Download, Loader, Monitor, Tablet, Smartphone, AlertTriangle, AlertCircle, StopCircle, Undo, ThumbsUp, ThumbsDown, Image as ImageIcon, ChevronDown, ChevronRight, X, Layers, Crosshair, Copy, AlignLeft } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';
import { SandpackProvider, SandpackLayout, SandpackPreview, useSandpack } from "@codesandbox/sandpack-react";
import { scanForInjection, getWarningMessage } from '../lib/promptInjectionScanner';
import { CollapsibleCodeBlock } from '../components/CollapsibleCodeBlock';
import { useTokenUsage } from '../hooks/useTokenUsage';
import { useSubscription } from '../hooks/useSubscription';
import { useResponsive } from '../hooks/useResponsive';
import { DeploymentModal } from '../components/DeploymentModal';
import { Modal } from '../components/Modal';
import { FloatingChatButton } from '../components/FloatingChatButton';
import { ChatOverlay } from '../components/ChatOverlay';
import { SupabaseConnectionButton } from '../components/SupabaseConnectionButton';
import { DatabaseConnectionModal } from '../components/DatabaseConnectionModal';

// INJECTED SCRIPT FOR PREVIEW INTERACTIVITY
const getPreviewToolsCode = (enabled) => `
    (function() {
        // Prevent duplicate injection
        if (window.__PREVIEW_TOOLS_INJECTED) {
             // If injection happened, checking if we need to update highlights is tricky.
             // But our logic separates core and highlights. 
             // Ideally we run the highlight part every time.
        } else {
             window.__PREVIEW_TOOLS_INJECTED = true;
        }

        // Helper to safely serialize
        function safeStringify(value) {
            try {
                if (value === null) return 'null';
                if (value === undefined) return 'undefined';
                if (typeof value === 'string') return value;
                if (typeof value === 'number' || typeof value === 'boolean') return String(value);
                if (value instanceof Error) return value.message || value.toString();
                if (typeof value === 'object') {
                    try {
                        return JSON.stringify(value, (key, val) => {
                            if (typeof val === 'function') return '[Function]';
                            if (val instanceof Error) return val.message;
                            if (val instanceof HTMLElement) return val.tagName;
                            return val;
                        }, 2);
                    } catch (e) {
                         return String(value);
                    }
                }
                return String(value);
            } catch (e) {
                return '[Unserializable]';
            }
        }

        // Helper to safely post message
        function safePostMessage(data) {
            try {
                const cleanData = JSON.parse(JSON.stringify(data));
                window.parent.postMessage(cleanData, '*');
            } catch (e) {
                window.parent.postMessage({
                    type: data.type || 'UNKNOWN',
                    message: safeStringify(data.message || data)
                }, '*');
            }
        }

        // Error Capture Setup (Run once usually, but re-adding listeners is generally safe if they are identical refs, but anonymous functions are not)
        // We should guard these.
        if (!window.__PREVIEW_LISTENERS_ADDED) {
             window.__PREVIEW_LISTENERS_ADDED = true;
             
             // Ignored Errors (including Vite/nodebox errors)
             const ignoredErrors = [
                'ResizeObserver loop', 'Script error', 'Loading chunk', 'dynamically imported module',
                'Failed to fetch', 'Permission policy', 'Fullscreen', 'allow-presentation',
                'allowfullscreen', 'sandpack.codesandbox.io', 'ChunkLoadError', 'Network Error',
                'CORS', 'blocked by CORS', 'crossorigin', 'third-party cookie',
                'nodebox-runtime', '.js.map', 'Source Map', '404'
            ];

             function shouldIgnoreError(message) {
                if (!message) return false;
                return ignoredErrors.some(pattern => message.includes(pattern));
             }

             const originalError = console.error;
             window.addEventListener('error', (event) => {
                if (shouldIgnoreError(event.message)) return;
                safePostMessage({
                    type: 'PREVIEW_ERROR',
                    message: event.message || 'Unknown error',
                    filename: event.filename,
                    lineno: event.lineno
                });
             });

             console.error = (...args) => {
                const msg = args.join(' ');
                if (!shouldIgnoreError(msg)) {
                    originalError.apply(console, args);
                    safePostMessage({
                        type: 'PREVIEW_CONSOLE_ERROR',
                        message: args.map(a => safeStringify(a)).join(' ')
                    });
                } else {
                    originalError.apply(console, args);
                }
             };

             // Vite/Bundler Error Overlay Detection via MutationObserver
             let lastOverlayError = '';
             const checkForErrorOverlay = () => {
                 // Check for vite-error-overlay custom element
                 const viteOverlay = document.querySelector('vite-error-overlay');
                 if (viteOverlay) {
                     const shadowRoot = viteOverlay.shadowRoot;
                     if (shadowRoot) {
                         const messageEl = shadowRoot.querySelector('.message-body') || shadowRoot.querySelector('.message');
                         const errorText = messageEl ? messageEl.textContent : viteOverlay.textContent;
                         if (errorText && errorText !== lastOverlayError && !shouldIgnoreError(errorText)) {
                             lastOverlayError = errorText;
                             safePostMessage({
                                 type: 'PREVIEW_ERROR',
                                 message: errorText.slice(0, 500),
                                 source: 'vite-overlay'
                             });
                         }
                     }
                 }

                 // Check for Sandpack error overlay (red background with error text)
                 const sandpackError = document.querySelector('[class*="sp-error"]') ||
                                       document.querySelector('[data-error]') ||
                                       document.querySelector('.sp-error-message');
                 if (sandpackError) {
                     const errorText = sandpackError.textContent;
                     if (errorText && errorText !== lastOverlayError && !shouldIgnoreError(errorText)) {
                         lastOverlayError = errorText;
                         safePostMessage({
                             type: 'PREVIEW_ERROR',
                             message: errorText.slice(0, 500),
                             source: 'sandpack-overlay'
                         });
                     }
                 }

                 // Check for generic error divs (often have red styling)
                 const errorDivs = document.querySelectorAll('[style*="background"][style*="red"], [class*="error-overlay"], [id*="error-overlay"]');
                 errorDivs.forEach(div => {
                     const errorText = div.textContent;
                     if (errorText && errorText.length > 10 && errorText !== lastOverlayError && !shouldIgnoreError(errorText)) {
                         lastOverlayError = errorText;
                         safePostMessage({
                             type: 'PREVIEW_ERROR',
                             message: errorText.slice(0, 500),
                             source: 'dom-overlay'
                         });
                     }
                 });
             };

             // Run check immediately and set up observer
             setTimeout(checkForErrorOverlay, 500);

             const overlayObserver = new MutationObserver((mutations) => {
                 for (const mutation of mutations) {
                     if (mutation.addedNodes.length > 0) {
                         setTimeout(checkForErrorOverlay, 100);
                         break;
                     }
                 }
             });
             overlayObserver.observe(document.body || document.documentElement, {
                 childList: true,
                 subtree: true
             });

             // Also poll periodically as a backup (some overlays may not trigger mutations)
             setInterval(checkForErrorOverlay, 3000);

             // Context Menu
             document.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                
                const target = e.target;
                const getComponentName = (el) => {
                    if (!el) return null;
                    if (el.getAttribute('data-component')) return el.getAttribute('data-component');
                    const key = Object.keys(el).find(k => k.startsWith('__reactFiber'));
                    if (key) {
                        const fiber = el[key];
                        if (fiber && fiber.type) {
                             if (typeof fiber.type === 'string') return fiber.type;
                             if (typeof fiber.type === 'function') return fiber.type.name;
                        }
                    }
                    return getComponentName(el.parentElement);
                };

                const info = {
                    type: 'PREVIEW_CONTEXT_MENU',
                    x: e.clientX,
                    y: e.clientY,
                    tagName: target.tagName || '',
                    src: (target.src || target.currentSrc || ''),
                    text: (target.innerText || '').slice(0, 50),
                    html: (target.outerHTML || '').slice(0, 500),
                    componentName: getComponentName(target) || '',
                    isImage: target.tagName === 'IMG' || !!(target.style && target.style.backgroundImage),
                    isVideo: target.tagName === 'VIDEO',
                };
                safePostMessage(info);
             });
        }

        // Highlight Logic (runs every injection to enable/disable)
        if (window.__CLEANUP_HIGHLIGHTS) {
            window.__CLEANUP_HIGHLIGHTS();
            window.__CLEANUP_HIGHLIGHTS = null;
        }

` + `
        const ENABLE_HIGHLIGHTS = ${enabled};
` + `
        if (ENABLE_HIGHLIGHTS) {
            const style = document.createElement('style');
            style.textContent = '.preview-highlight { outline: 2px solid #3b82f6 !important; box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.3) !important; cursor: crosshair !important; z-index: 99999 !important; }';
            document.head.appendChild(style);

            let currentHighlight = null;
            const handleMouseOver = (e) => {
                if (currentHighlight && currentHighlight !== e.target) {
                    currentHighlight.classList.remove('preview-highlight');
                }
                currentHighlight = e.target;
                if (currentHighlight !== document.body && currentHighlight !== document.documentElement) {
                    currentHighlight.classList.add('preview-highlight');
                }
            };
            const handleMouseOut = (e) => {
                if (currentHighlight) {
                    currentHighlight.classList.remove('preview-highlight');
                    currentHighlight = null;
                }
            };

            document.addEventListener('mouseover', handleMouseOver);
            document.addEventListener('mouseout', handleMouseOut);

            window.__CLEANUP_HIGHLIGHTS = () => {
                document.removeEventListener('mouseover', handleMouseOver);
                document.removeEventListener('mouseout', handleMouseOut);
                if (style.parentNode) style.parentNode.removeChild(style);
                const active = document.querySelector('.preview-highlight');
                if (active) active.classList.remove('preview-highlight');
            };

            // TEXT EDITING FUNCTIONALITY
            const EDITABLE_TAGS = ['H1','H2','H3','H4','H5','H6','P','SPAN','A','BUTTON','LABEL','LI','TD','TH'];
            let currentlyEditing = null;
            let originalText = '';

            const handleTextClick = (e) => {
                const target = e.target;

                // Only edit text elements
                if (!EDITABLE_TAGS.includes(target.tagName)) return;

                // Skip if element contains complex children (images, SVGs, videos)
                if (target.children.length > 0 && target.querySelector('img,svg,video')) return;

                // Skip if already editing this element
                if (currentlyEditing === target) return;

                // Commit any previous edit first
                if (currentlyEditing) {
                    commitTextEdit(currentlyEditing);
                }

                e.preventDefault();
                e.stopPropagation();

                // Store original text
                originalText = target.innerText;
                currentlyEditing = target;

                // Make editable with visual feedback
                target.contentEditable = 'true';
                target.style.outline = '2px solid #22c55e';
                target.style.outlineOffset = '2px';
                target.focus();

                // Select all text for easy replacement
                const range = document.createRange();
                range.selectNodeContents(target);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            };

            const commitTextEdit = (element) => {
                if (!element) return;

                const newText = element.innerText.trim();
                element.contentEditable = 'false';
                element.style.outline = '';
                element.style.outlineOffset = '';

                // Only send if text actually changed and is not empty
                if (newText !== originalText && newText.length > 0) {
                    safePostMessage({
                        type: 'PREVIEW_TEXT_EDIT',
                        originalText: originalText,
                        newText: newText,
                        tagName: element.tagName
                    });
                }

                currentlyEditing = null;
                originalText = '';
            };

            // Event handlers for text editing
            const handleTextBlur = (e) => {
                if (currentlyEditing && e.target === currentlyEditing) {
                    commitTextEdit(currentlyEditing);
                }
            };

            const handleTextKeydown = (e) => {
                if (e.key === 'Enter' && !e.shiftKey && currentlyEditing) {
                    e.preventDefault();
                    commitTextEdit(currentlyEditing);
                }
                if (e.key === 'Escape' && currentlyEditing) {
                    // Cancel edit - restore original text
                    currentlyEditing.innerText = originalText;
                    commitTextEdit(currentlyEditing);
                }
            };

            document.addEventListener('click', handleTextClick);
            document.addEventListener('blur', handleTextBlur, true);
            document.addEventListener('keydown', handleTextKeydown);

            // Extend cleanup to include text editing handlers
            const originalCleanup = window.__CLEANUP_HIGHLIGHTS;
            window.__CLEANUP_HIGHLIGHTS = () => {
                if (originalCleanup) originalCleanup();
                document.removeEventListener('click', handleTextClick);
                document.removeEventListener('blur', handleTextBlur, true);
                document.removeEventListener('keydown', handleTextKeydown);
                if (currentlyEditing) {
                    currentlyEditing.contentEditable = 'false';
                    currentlyEditing.style.outline = '';
                    currentlyEditing.style.outlineOffset = '';
                }
            };
        }
    })();
`;

const PROJECT_IDEAS = [
    "Create a web app game similar to Flappy Bird",
    "Build a personal portfolio with a dark mode toggle",
    "Design a task management dashboard with drag-and-drop",
    "Develop a weather app using a public API",
    "Create a recipe finder with ingredient filtering",
    "Build a markdown editor with real-time preview",
    "Design a landing page for a SaaS startup",
    "Develop a simple e-commerce product gallery",
    "Create a real-time chat application interface",
    "Build a scientific calculator with history",
    "Design a music player with playlist management",
    "Create a blog platform with markdown support"
];

const MAX_AUTO_LOOPS = 5; // Allow 5 consecutive auto-fixes before asking user

// Bundler Error Listener - captures Sandpack build errors
const BundlerErrorListener = ({
    isStreaming,
    autoLoopCount,
    setAutoLoopCount,
    triggerAutoFix,
    setMessages,
    autoFixStoppedRef,
    autoLoopTimeoutRef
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
        const hasError = sandpack.error && (sandpack.status === 'idle' || sandpack.status === 'error' || sandpack.status === 'running');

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

export function Editor() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { session } = useAuth();

    const [status, setStatus] = useState('READY'); // READY, DEPLOYING, LIVE
    const [deployUrl, setDeployUrl] = useState('');
    const [isDeployModalOpen, setIsDeployModalOpen] = useState(false);
    const [isDatabaseModalOpen, setIsDatabaseModalOpen] = useState(false);
    const [previewMode, setPreviewMode] = useState('desktop'); // desktop, tablet, mobile
    const [tabletLandscape, setTabletLandscape] = useState(false); // tablet orientation
    const [viewportOverlay, setViewportOverlay] = useState({ show: false, text: '' });
    const overlayTimeoutRef = useRef(null);



    // File State
    const [files, setFiles] = useState([]);
    const [loadingFiles, setLoadingFiles] = useState(true);
    const [projectName, setProjectName] = useState('');
    const [project, setProject] = useState(null);

    // Chat State
    const [input, setInput] = useState('');
    const [targetedElement, setTargetedElement] = useState(null); // { tagName, html, ... }
    const [showTargetOutlines, setShowTargetOutlines] = useState(true);
    const [showTargetTooltip, setShowTargetTooltip] = useState(false);
    const targetTooltipRef = useRef(null);
    const [messages, setMessages] = useState([
        { role: 'assistant', content: 'System initialized. Ready to build. describe your project requirements.' }
    ]);

    // Derived State for Intro Layout
    const hasStarted = messages.some(m => m.role === 'user');
    const [securityWarning, setSecurityWarning] = useState(null);
    const [isStreaming, setIsStreaming] = useState(false);
    const [streamingStartTime, setStreamingStartTime] = useState(null);
    const [thinkingDuration, setThinkingDuration] = useState(0);
    const [isThinkingPhase, setIsThinkingPhase] = useState(false);
    const [fileOperations, setFileOperations] = useState({}); // { path: isNewFile }
    const [previewKey, setPreviewKey] = useState(0); // Force Sandpack reload

    // Token usage tracking
    const { recordUsage } = useTokenUsage();

    // Subscription check for feature gating
    const { subscription, canUseTokens, usage, limits, loading: subscriptionLoading } = useSubscription();
    const canViewCodeBlocks = subscription?.plan !== 'preview';
    // Only show token limit warning after subscription data has loaded
    const isAtTokenLimit = !subscriptionLoading && !canUseTokens();

    // Image support
    const [attachedImage, setAttachedImage] = useState(null);
    const [projectModel, setProjectModel] = useState('qwen.qwen3-next-80b-a3b');
    const [chatMode, setChatMode] = useState('planning'); // 'planning' | 'fast'
    const [isModeDropdownOpen, setIsModeDropdownOpen] = useState(false);
    const [showTokenTooltip, setShowTokenTooltip] = useState(false);
    const [showImagePopup, setShowImagePopup] = useState(false);

    // Two-Phase Generation State
    const [pendingPlan, setPendingPlan] = useState(null);
    // { files: [...], decisions: {...}, rawPlan: "...", userMessage: "..." }
    const [isGeneratingFromPlan, setIsGeneratingFromPlan] = useState(false);
    const isGeneratingFromPlanRef = useRef(false); // Ref to track in closures
    const [expandedPlanFiles, setExpandedPlanFiles] = useState(false); // Toggle for file list expansion

    // Context Menu State
    const [contextMenu, setContextMenu] = useState(null);
    const contextMenuRef = useRef(null);
    const tokenTooltipRef = useRef(null);
    const imagePopupRef = useRef(null);
    const hiddenFileInputRef = useRef(null);
    const messagesEndRef = useRef(null);
    const chatContainerRef = useRef(null); // Ref for the scrollable container
    const [currentContextTokens, setCurrentContextTokens] = useState(0);
    const CONTEXT_LIMIT = 128000;

    const abortControllerRef = useRef(null);

    // [AGENT_CAPABILITIES] Auto-Loop State
    const [autoLoopCount, setAutoLoopCount] = useState(0);

    const MAX_CONSOLE_LOGS = 20; // Buffer limit for console logs
    const MAX_LOG_LENGTH = 1000; // Truncate long log messages
    const autoLoopTimeoutRef = useRef(null);
    const autoFixStoppedRef = useRef(false); // CRITICAL: Flag to completely stop auto-fix after user stops

    const lastErrorRef = useRef(''); // Track last error to prevent duplicates
    const [consoleLogs, setConsoleLogs] = useState([]); // Buffer for console errors to send to AI
    const patchFailureCountRef = useRef({}); // Track consecutive patch failures per file path

    // Package Documentation Lookup State (API First Strategy)
    const [packageLookupState, setPackageLookupState] = useState(null);
    // Shape: { packageName: string, reason: string, startTime: number }
    const packageDocsCache = useRef(new Map()); // Session cache for package docs

    // Feedback State
    const [feedbackStatus, setFeedbackStatus] = useState({}); // { [msgIndex]: 'up' | 'down' }
    const [isInputFocused, setIsInputFocused] = useState(false);

    // [AGENT_CAPABILITIES] Intro Placeholder Rotation
    const [placeholderIndex, setPlaceholderIndex] = useState(0);

    const [genericModal, setGenericModal] = useState({ isOpen: false, title: '', content: '' });
    const [rollbackConfirm, setRollbackConfirm] = useState({ isOpen: false, msgIndex: null, targetMsg: null });
    const [feedbackModal, setFeedbackModal] = useState({ isOpen: false, index: null, reason: '' });

    // Responsive State for Mobile/Tablet
    const { deviceType, isMobile, isTablet, isDesktop, isMobileOrTablet } = useResponsive();
    const [isChatOpen, setIsChatOpen] = useState(false);
    const [unreadCount, setUnreadCount] = useState(0);
    const lastReadIndexRef = useRef(0);

    // Timer for thinking duration - only runs during thinking phase
    useEffect(() => {
        let interval;
        if (isThinkingPhase && streamingStartTime) {
            interval = setInterval(() => {
                setThinkingDuration(Math.floor((Date.now() - streamingStartTime) / 1000));
            }, 1000);
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [isThinkingPhase, streamingStartTime]);

    // =============================================================================
    // TWO-PHASE GENERATION: Smart Detection - Plan vs Direct Implementation
    // =============================================================================
    const shouldUsePlanning = (message, existingFiles) => {
        const msgLower = message.toLowerCase();

        // SKIP PLANNING - Direct implementation keywords (corrections, tweaks, small changes)
        const directImplementKeywords = [
            'fix', 'fixed', 'fixing',
            'change', 'update', 'modify', 'tweak', 'adjust',
            'remove', 'delete', 'hide',
            'add a', 'add the', 'add an', // small additions
            'move', 'swap', 'replace',
            'rename', 'typo', 'spelling',
            'color', 'font', 'size', 'spacing', 'padding', 'margin',
            'bug', 'issue', 'broken', 'not working', "doesn't work", "won't",
            'error', 'wrong', 'incorrect',
            'center', 'align', 'position',
            'bigger', 'smaller', 'wider', 'narrower',
            'show', 'display', 'visible',
            'style', 'css',
            'instead', 'rather',
            'make it', 'make the',
            'can you', 'could you', 'please',
            'actually', 'wait', 'never mind', 'scratch that'
        ];

        // USE PLANNING - Big project keywords
        const planningKeywords = [
            'build me', 'create a', 'make a', 'design a',
            'build a', 'develop a', 'implement a',
            'website', 'web app', 'application', 'app',
            'from scratch', 'new project', 'start fresh',
            'complete', 'full', 'entire', 'whole',
            'landing page', 'dashboard', 'portfolio',
            'e-commerce', 'ecommerce', 'store', 'shop',
            'game', 'todo app', 'blog',
            'multi-page', 'multiple pages',
            'with sections', 'including'
        ];

        // Check for direct implementation signals
        let directScore = 0;
        directImplementKeywords.forEach(kw => {
            if (msgLower.includes(kw)) directScore += 1;
        });

        // Check for planning signals
        let planningScore = 0;
        planningKeywords.forEach(kw => {
            if (msgLower.includes(kw)) planningScore += 2;
        });

        // If there are existing files with meaningful content, likely a modification
        const hasSubstantialProject = existingFiles.some(f =>
            f.path.includes('App.jsx') || f.path.includes('index.css')
        ) && existingFiles.some(f => f.content && f.content.length > 500);

        if (hasSubstantialProject) {
            // Project already exists - bias toward direct implementation
            directScore += 3;
        }

        // Message length heuristic - short messages are usually corrections
        if (message.length < 50) {
            directScore += 2;
        } else if (message.length > 200) {
            planningScore += 1;
        }

        // Question marks often indicate questions, not requests for new work
        if (message.includes('?') && message.split('?').length > 2) {
            directScore += 1;
        }


        // Only use planning if planning signals significantly outweigh direct signals
        return planningScore > directScore + 2;
    };

    // =============================================================================
    // TWO-PHASE GENERATION: Plan Parsing Helper
    // =============================================================================
    const parsePlanContent = (content) => {
        const planMatch = content.match(/\[PLAN\]([\s\S]*?)\[\/PLAN\]/);
        if (!planMatch) return null;

        const planText = planMatch[1].trim();

        // Extract file structure
        const filesSection = planText.match(/## File Structure([\s\S]*?)(?=##|$)/);
        const files = [];
        if (filesSection) {
            const fileLines = filesSection[1].match(/- ([^\n]+)/g) || [];
            fileLines.forEach(line => {
                const match = line.match(/- (\/[^\s-]+)\s*-?\s*(.*)/);
                if (match) {
                    files.push({ path: match[1].trim(), description: match[2]?.trim() || '' });
                }
            });
        }

        // Extract design decisions
        const decisionsSection = planText.match(/## Design Decisions([\s\S]*?)(?=##|$)/);
        const decisions = {};
        if (decisionsSection) {
            const colorMatch = decisionsSection[1].match(/\*\*Color Palette\*\*:?\s*([^\n]+)/);
            const fontMatch = decisionsSection[1].match(/\*\*Typography\*\*:?\s*([^\n]+)/);
            const layoutMatch = decisionsSection[1].match(/\*\*Layout Approach\*\*:?\s*([^\n]+)/);
            if (colorMatch) decisions.colors = colorMatch[1].trim();
            if (fontMatch) decisions.typography = fontMatch[1].trim();
            if (layoutMatch) decisions.layout = layoutMatch[1].trim();
        }

        // Extract overview
        const overviewSection = planText.match(/## Project Overview([\s\S]*?)(?=##|$)/);
        const overview = overviewSection ? overviewSection[1].trim() : '';

        return {
            files,
            decisions,
            overview,
            rawPlan: planText,
            fileCount: files.length
        };
    };

    // =============================================================================
    // API FIRST STRATEGY: Package Documentation Lookup
    // =============================================================================
    const fetchPackageDocs = async (packageName) => {
        // Check session cache first
        if (packageDocsCache.current.has(packageName)) {
            console.log(`[PackageDocs] Cache hit for ${packageName}`);
            return packageDocsCache.current.get(packageName);
        }

        console.log(`[PackageDocs] Fetching docs for ${packageName}`);

        try {
            const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/package-docs`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({ packageName })
            });

            if (!response.ok) {
                console.error(`[PackageDocs] Failed to fetch: ${response.status}`);
                return { packageName, error: `Failed to fetch (${response.status})` };
            }

            const docs = await response.json();

            // Cache the result
            packageDocsCache.current.set(packageName, docs);
            console.log(`[PackageDocs] Cached docs for ${packageName} (${docs.readme?.length || 0} chars)`);

            return docs;
        } catch (error) {
            console.error(`[PackageDocs] Error fetching ${packageName}:`, error);
            return { packageName, error: error.message };
        }
    };

    // Handle tool result injection and continuation
    const handlePackageDocsResult = async (docs, originalBuffer, textToSend, options = {}) => {
        const toolResultMarker = `[TOOL_RESULT:lookup_package_docs:${JSON.stringify({
            packageName: docs.packageName,
            version: docs.version,
            description: docs.description,
            readme: docs.readme?.substring(0, 3000) || '', // Truncate for context
            peerDependencies: docs.peerDependencies || {},
            error: docs.error
        })}]`;

        // Create a continuation message with the docs injected
        const continuationMessage = `Here is the documentation for ${docs.packageName}:\n\n${toolResultMarker}\n\nPlease continue implementing the requested feature using this package documentation.`;

        // Send continuation request with docs context
        // Use hidden: true so it doesn't clutter the chat
        await handleSend(continuationMessage, {
            ...options,
            hidden: true,
            forceGenerate: true,
            isToolContinuation: true
        });
    };

    // Compute allowed preview modes based on device type
    const getAllowedPreviewModes = () => {
        if (isMobile) return ['mobile'];
        if (isTablet) return ['mobile', 'tablet'];
        return ['mobile', 'tablet', 'desktop'];
    };
    const allowedModes = getAllowedPreviewModes();

    // Auto-constrain preview mode based on device
    useEffect(() => {
        if (isMobile && previewMode !== 'mobile') {
            setPreviewMode('mobile');
        } else if (isTablet && previewMode === 'desktop') {
            setPreviewMode('tablet');
        }
    }, [deviceType, isMobile, isTablet, previewMode]);

    // Track unread messages when chat is closed on mobile/tablet
    useEffect(() => {
        if (!isChatOpen && isMobileOrTablet && hasStarted) {
            const newMessages = messages.length - lastReadIndexRef.current;
            if (newMessages > 0) {
                setUnreadCount(prev => prev + newMessages);
            }
        }
        lastReadIndexRef.current = messages.length;
    }, [messages.length, isChatOpen, isMobileOrTablet, hasStarted]);

    // Reset unread when chat opens
    useEffect(() => {
        if (isChatOpen) {
            setUnreadCount(0);
            lastReadIndexRef.current = messages.length;
        }
    }, [isChatOpen, messages.length]);

    // Close chat overlay when resizing to desktop
    useEffect(() => {
        if (isDesktop && isChatOpen) {
            setIsChatOpen(false);
        }
    }, [isDesktop, isChatOpen]);

    useEffect(() => {
        if (hasStarted) return;
        const interval = setInterval(() => {
            setPlaceholderIndex((prev) => (prev + 1) % PROJECT_IDEAS.length);
        }, 3000);
        return () => clearInterval(interval);
    }, [hasStarted]);

    // Show image tooltip on first visit (only in intro mode)
    useEffect(() => {
        if (hasStarted) return;
        const hasSeenTip = localStorage.getItem('carbon_image_tip_seen');
        if (!hasSeenTip) {
            const timer = setTimeout(() => setShowImagePopup(true), 1500);
            return () => clearTimeout(timer);
        }
    }, [hasStarted]);

    const handleDismissImagePopup = () => {
        setShowImagePopup(false);
        localStorage.setItem('carbon_image_tip_seen', 'true');
    };

    // Fetch initial state
    useEffect(() => {
        async function loadProject() {
            if (!id) return;
            try {
                // 0. Get Project Name
                const { data: projectData } = await supabase
                    .from('projects')
                    .select('*')
                    .eq('id', id)
                    .single();

                if (projectData) {
                    setProject(projectData);
                    if (projectData.name) {
                        setProjectName(projectData.name);
                    }
                }

                // 1. Get Files
                const { data: fileData, error } = await supabase
                    .from('project_files')
                    .select('*')
                    .eq('project_id', id)
                    .order('version', { ascending: false });

                // Simple dedupe for latest version (naive approach for MVP)
                // Real approach: group by path, max(version)
                const latestFiles = {};
                if (fileData) {
                    fileData.forEach(f => {
                        if (!latestFiles[f.path] || latestFiles[f.path].version < f.version) {
                            latestFiles[f.path] = f;
                        }
                    });
                }
                // 2. Get Messages
                const { data: msgData } = await supabase
                    .from('messages')
                    .select('*')
                    .eq('project_id', id)
                    .order('created_at', { ascending: true });

                if (msgData && msgData.length > 0) {
                    setMessages(msgData.map(m => ({
                        role: m.role,
                        content: m.content,
                        snapshot: m.snapshot, // Include snapshot for rollback functionality
                        created_at: m.created_at
                    })));
                }

                setFiles(Object.values(latestFiles));

                // 2.5 Load Project Config if exists
                if (latestFiles['.project-config.json']) {
                    try {
                        const config = JSON.parse(latestFiles['.project-config.json'].content);
                        if (config.model) {
                            setProjectModel(config.model);
                        }
                    } catch (e) {
                        console.error("Error parsing project config:", e);
                    }
                }

                // 3. Get Last Token Usage for Persistence
                const { data: usageData } = await supabase
                    .from('token_usage')
                    .select('input_tokens')
                    .eq('project_id', id)
                    .order('created_at', { ascending: false })
                    .limit(1);

                if (usageData && usageData.length > 0) {
                    setCurrentContextTokens(usageData[0].input_tokens);
                }

            } catch (err) {
                console.error(err);
            } finally {
                setLoadingFiles(false);
            }
        }
        loadProject();
    }, [id]);

    const handleDeploy = () => {
        setIsDeployModalOpen(true);
    };

    const handleRepair = async () => {
        const confirmRepair = window.confirm("This will reset your App.jsx to a default state to fix the blank preview. Continue?");
        if (!confirmRepair) return;

        const defaultApp = `import React from 'react';
export default function App() {
  return (
    <div className="p-10 text-center">
      <h1 className="text-3xl font-bold text-green-500">Project Repaired</h1>
      <p className="mt-4 text-gray-400">The preview should now be visible. You can start asking the agent to build again.</p>
    </div>
  );
}`;
        // Update local state
        updateFile('/src/App.jsx', defaultApp);

        // Save to DB
        try {
            await supabase.from('project_files').upsert({
                project_id: id,
                path: '/src/App.jsx',
                content: defaultApp,
                version: 1
            }, { onConflict: 'project_id, path, version' });
            setMessages(prev => [...prev, { role: 'system', content: 'Project files repaired. Preview should be restored.' }]);
        } catch (e) { console.error(e); }
    };



    const handleStop = () => {
        // Abort the current request
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }

        // CRITICAL: Clear any pending auto-fix timeouts to stop the loop
        if (autoLoopTimeoutRef.current) {
            clearTimeout(autoLoopTimeoutRef.current);
            autoLoopTimeoutRef.current = null;
        }

        // CRITICAL: Set the permanent stop flag - auto-fix will NOT run again until user sends a new message
        autoFixStoppedRef.current = true;

        // Reset auto-loop counter to prevent further auto-fixes
        setAutoLoopCount(MAX_AUTO_LOOPS); // Set to max to block further auto-fixes

        // Clear last error so it doesn't persist
        lastErrorRef.current = '';

        // CRITICAL: Stop multi-turn generation
        setIsGeneratingFromPlan(false);
        isGeneratingFromPlanRef.current = false;
        setPendingPlan(null);

        setIsStreaming(false);
        setMessages(prev => [...prev, { role: 'system', content: 'Generation stopped by user. Auto-fix disabled until you send a new message.' }]);
    };

    const handleContinue = () => {
        handleSend("Network connection lost. Please continue generating the response exactly from where you left off.");
    };

    // =============================================================================
    // TWO-PHASE GENERATION: Generate from approved plan
    // =============================================================================
    const handleGenerateFromPlan = async (planOverride = null) => {
        const planToUse = planOverride || pendingPlan;

        if (!planToUse) {
            console.error('Two-phase: No pending plan to generate from');
            return;
        }

        setIsGeneratingFromPlan(true);
        isGeneratingFromPlanRef.current = true; // Also set ref for closure access

        // Ensure pendingPlan is set
        if (!pendingPlan && planToUse) {
            setPendingPlan(planToUse);
        }

        // Create a generation message
        const fileCount = planToUse.fileCount || planToUse.files?.length || 0;
        const generationPrompt = `Generate all the files from the approved plan. The plan includes ${fileCount} files.`;

        // Call handleSend with forceGenerate option to bypass async state issue
        await handleSend(generationPrompt, { forceGenerate: true, plan: planToUse });
    };

    // Cancel/dismiss the current plan
    const handleCancelPlan = () => {
        setPendingPlan(null);
        setExpandedPlanFiles(false);
        setMessages(prev => [...prev, {
            role: 'system',
            content: 'Plan cancelled. You can start fresh with a new request.'
        }]);
    };

    const handleFeedback = async (index, rating) => {
        setFeedbackStatus(prev => ({ ...prev, [index]: rating }));

        if (rating === 'down') {
            // Open feedback modal to collect reason
            setFeedbackModal({ isOpen: true, index, reason: '' });
        } else {
            await submitFeedback(rating, null, index);
        }
    };

    const submitFeedbackFromModal = async () => {
        const { index, reason } = feedbackModal;
        await submitFeedback('down', reason || '', index);
        setFeedbackModal({ isOpen: false, index: null, reason: '' });
    };

    const cancelFeedbackModal = () => {
        // User cancelled - revert the thumbs down status
        setFeedbackStatus(prev => {
            const updated = { ...prev };
            delete updated[feedbackModal.index];
            return updated;
        });
        setFeedbackModal({ isOpen: false, index: null, reason: '' });
    };

    const submitFeedback = async (rating, reason, index) => {
        try {
            await supabase.from('feedback_loop').insert({
                project_id: id,
                message_id: null, // We need message IDs in state if we want to link accurately, but we can verify later.
                rating,
                reason
            });
            // Show toast?
        } catch (e) { console.error("Feedback error", e); }
    };

    const handleUndo = async (msgIndex) => {
        // Find the snapshot associated with this message
        const targetMsg = messages[msgIndex];
        if (!targetMsg || !targetMsg.snapshot) {
            setGenericModal({
                isOpen: true,
                title: 'Snapshot Unavailable',
                content: 'No snapshot available for this state. You cannot revert to this point.'
            });
            return;
        }

        // Show confirmation modal instead of window.confirm
        setRollbackConfirm({ isOpen: true, msgIndex, targetMsg });
    };

    const confirmRollback = async () => {
        const { msgIndex, targetMsg } = rollbackConfirm;
        if (!targetMsg || !targetMsg.snapshot) {
            setRollbackConfirm({ isOpen: false, msgIndex: null, targetMsg: null });
            return;
        }

        // 1. Populate Input with the User's Message Content (if it was a user message)
        // This allows them to "edit and retry"
        if (targetMsg.role === 'user') {
            setInput(targetMsg.content);
        }

        // 2. Restore files to snapshot state
        setFiles(targetMsg.snapshot);

        // 2b. Force Sandpack to reload with restored files
        setPreviewKey(prev => prev + 1);

        // 3. Truncate messages in state
        // If we are rolling back TO this message, we generally want to remove it and everything after
        // so we can "resend" it.
        // So slice up to msgIndex (exclusive)
        setMessages(prev => prev.slice(0, msgIndex));

        // 4. Delete messages from database including and after this point
        if (targetMsg.created_at) {
            try {
                // Use gte (greater than or equal) to remove the target message itself too
                await supabase
                    .from('messages')
                    .delete()
                    .eq('project_id', id)
                    .gte('created_at', targetMsg.created_at);
            } catch (err) {
                console.error('Failed to delete messages:', err);
            }
        }

        // Save restored files to DB
        saveFilesToDB(targetMsg.snapshot);

        // Close modal
        setRollbackConfirm({ isOpen: false, msgIndex: null, targetMsg: null });
    };

    // Helper for Auto-Loop
    // Helper for Auto-Loop
    const triggerAutoFix = (text) => {
        handleSend(text, { type: 'auto_fix' });
    };

    const handleTargetElement = () => {
        if (!contextMenu || !contextMenu.target) return;
        setTargetedElement(contextMenu.target);
        setContextMenu(null);
    };

    const handleSend = async (overrideInput = null, options = {}) => {
        // CRITICAL: Block sending while already streaming (prevents runaway loops)
        if (isStreaming) {
            return;
        }

        // Check token limit before sending
        if (!canUseTokens()) {
            setMessages(prev => [...prev, {
                role: 'system',
                content: "You've reached your plan's token limit. Please upgrade your plan or wait for the next billing cycle to continue."
            }]);
            return;
        }

        let textToSend = typeof overrideInput === 'string' ? overrideInput : input;

        // Append Targeted Element Context if present and not overridden
        if (!overrideInput && targetedElement) {
            const contextBlock = `\n\n[Targeted Element: <${targetedElement.tagName}>]\n\`\`\`html\n${targetedElement.html}\n\`\`\``;
            textToSend += contextBlock;
        }

        if (!textToSend.trim() && !attachedImage) return;

        // Security: Scan user input for prompt injection
        const inputScan = scanForInjection(textToSend);
        if (!inputScan.isClean) {
            const warning = getWarningMessage(inputScan.threats);
            setSecurityWarning(warning);
            setMessages(prev => [...prev, {
                role: 'system',
                content: `Security Warning: ${warning} Your message was blocked.`
            }]);
            return;
        }
        setSecurityWarning(null);

        // Check if user wants to continue auto-fix attempts
        const keepTryingPhrases = ['keep trying', 'try again', 'continue fixing', 'keep going', 'yes', 'continue'];
        const isKeepTrying = keepTryingPhrases.some(phrase =>
            textToSend.toLowerCase().trim() === phrase ||
            textToSend.toLowerCase().includes(phrase)
        );

        if (isKeepTrying) {
            // Find the last auto-fix prompt to get the error
            const lastAutoFixPrompt = [...messages].reverse().find(m => m.isAutoFixPrompt);
            if (lastAutoFixPrompt && lastAutoFixPrompt.errorToFix) {
                // Reset counter and trigger auto-fix with the stored error
                setAutoLoopCount(0);
                lastErrorRef.current = '';
                autoFixStoppedRef.current = false;
                if (autoLoopTimeoutRef.current) clearTimeout(autoLoopTimeoutRef.current);

                setInput('');
                const errorMsg = `Continue fixing this error: "${lastAutoFixPrompt.errorToFix}". Try a different approach this time.`;
                triggerAutoFix(errorMsg);
                return;
            }
        }

        // Reset Auto-Loop on manual user interaction
        setAutoLoopCount(0);
        lastErrorRef.current = ''; // Clear last error so new errors can trigger
        autoFixStoppedRef.current = false; // Re-enable auto-fix when user sends a new message
        if (autoLoopTimeoutRef.current) clearTimeout(autoLoopTimeoutRef.current);

        // --- AUTO-COMPACTION CHECK ---
        // If we are over the limit, we must compact BEFORE sending the new user message.
        // But we need to keep the USER's INTENT (input) to send AFTER compaction.
        let messagesToUse = [...messages];

        if (currentContextTokens > CONTEXT_LIMIT) {
            setMessages(prev => [...prev, { role: 'system', content: 'Context limit reached. Auto-compacting history...' }]);

            try {
                // Perform Compaction
                const summary = await performAutoCompact(messages);

                // Replace history with summary
                const newHistory = [
                    { role: 'assistant', content: `[Previous conversation summary]: ${summary}` }
                ];

                messagesToUse = newHistory;
                setMessages(prev => [...newHistory, { role: 'system', content: 'Conversation compacted. Resuming...' }]);

                // PERSIST COMPACTION: 
                // 1. Delete old messages from DB (to prevent them from loading on refresh)
                await supabase.from('messages').delete().eq('project_id', id);

                // 2. Insert the Summary as the first message
                await supabase.from('messages').insert({
                    project_id: id,
                    role: 'assistant',
                    content: `[Previous conversation summary]: ${summary}`
                });

                // Reset token count (heuristic, will update on next response)
                setCurrentContextTokens(COMPACT_TARGET);

            } catch (err) {
                console.error("Compaction failed:", err);
                setMessages(prev => [...prev, { role: 'system', content: 'Compaction failed. Continuing with full history (risk of cut-off).' }]);
            }
        }


        // Determine model - switch to vision model if image attached
        let modelToUse = projectModel;
        if (attachedImage) {
            modelToUse = 'qwen.qwen3-vl-235b-a22b';
            // Persist model switch for this project
            if (projectModel !== modelToUse) {
                setProjectModel(modelToUse);

                // Create/Update config file
                const configContent = JSON.stringify({ model: modelToUse }, null, 2);
                updateFile('.project-config.json', configContent);

                // Persist immediately to DB to ensure "stickiness" even if user unloads
                supabase.from('project_files').upsert({
                    project_id: id,
                    path: '.project-config.json',
                    content: configContent,
                    version: 1 // Naive versioning
                }, { onConflict: 'project_id, path, version' }).then(({ error }) => {
                    if (error) console.error("Failed to save project config:", error);
                });
            }
        }

        // Build user message with optional image
        const isAutoFix = options?.type === 'auto_fix';
        const isSilentContinuation = options?.isContinuation === true;
        const isHidden = options?.isHidden === true;
        const userMsg = {
            role: 'user',
            content: textToSend,
            snapshot: JSON.parse(JSON.stringify(files)), // Deep copy current files as snapshot
            ...(attachedImage && { image: attachedImage.base64 }),
            ...options // Mixin options like { type: 'auto_fix' }
        };

        // UI Update (Visual Only)
        // For auto-fix, show a subtle system message instead of the raw error
        // For continuations, show nothing - it's an internal process
        if (isSilentContinuation) {
            // Silent continuation - no visible user message
            // Just add a placeholder for the assistant response
        } else if (isAutoFix) {
            setMessages(prev => [...prev, { role: 'system', content: 'Auto-detected error, working on a fix...', shimmer: true }]);
        } else if (!isHidden) { // Only show if not a hidden message
            setMessages(prev => [...prev, userMsg]);
        }

        // Add specific handling for Hidden messages (system events) to be tracked in history but not shown?
        // Actually, if we want the AI to see it, it must be in `messages`.
        // If we want the user NOT to see it, we need a flag on the message object check in the render loop.
        // Let's add it to messages with `hidden: true`.
        if (isHidden) {
            setMessages(prev => [...prev, { role: 'user', content: textToSend, hidden: true }]);
        }


        setInput('');
        setAttachedImage(null); // Clear image after send
        setTargetedElement(null); // Clear targeted element after send

        // Create placeholder for assistant
        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        try {
            // Save User Message (don't save auto-fix or continuation messages to DB)
            // Also don't save hidden messages to DB
            if (!isAutoFix && !isSilentContinuation && !isHidden) {
                await supabase.from('messages').insert({
                    project_id: id,
                    role: 'user',
                    content: textToSend,
                    snapshot: JSON.parse(JSON.stringify(files)) // Save snapshot for rollback
                });
            }

            if (!session?.access_token) {
                throw new Error('Not authenticated. Please log in again.');
            }

            abortControllerRef.current = new AbortController();

            // USE messagesToUse (which might be compacted) + userMsg
            // Strip snapshots and other heavy fields from messages before sending to API
            // Snapshots are only needed locally for rollback functionality
            const stripForAPI = (msg) => ({
                role: msg.role,
                content: msg.content,
                ...(msg.image && { image: msg.image }),
                ...(msg.hidden && { hidden: msg.hidden })
            });
            const apiMessages = [...messagesToUse.map(stripForAPI), stripForAPI(userMsg)];

            // FIX: STRICT PAYLOAD CONTROL
            // Calculate size and truncate if needed
            let payloadFiles = files
                .filter(f => !['.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.mp4', '.webm', '.mp3', '.pdf'].some(ext => f.path.toLowerCase().endsWith(ext)))
                .map(f => ({ path: f.path, content: f.content }));

            const MAX_PAYLOAD_SIZE = 5.5 * 1024 * 1024; // 5.5MB safety limit

            // Simple size estimation
            // Two-phase generation: determine phase based on mode and context
            // Use forceGenerate option to bypass async state update issues
            const isForceGenerate = options.forceGenerate === true;
            const isContinuation = options.isContinuation === true;
            const planToUse = isForceGenerate && options.plan ? options.plan : pendingPlan;

            // Smart detection: should this request use planning or direct implementation?
            const needsPlanning = shouldUsePlanning(textToSend, files);

            // Determine the current phase
            let currentPhase;
            if (isContinuation) {
                // Multi-turn continuation - continuing from [CONTINUE] signal
                currentPhase = 'continuation';
            } else if (isForceGenerate) {
                currentPhase = 'generate';
            } else if (isGeneratingFromPlan) {
                currentPhase = 'generate';
            } else if (pendingPlan && chatMode === 'planning') {
                // User is asking about or modifying an existing plan
                currentPhase = 'plan_followup';
            } else if (chatMode === 'planning' && needsPlanning) {
                // Big project request - use planning phase
                currentPhase = 'plan';
            } else {
                // Fast mode OR planning mode but small change - direct implementation
                currentPhase = undefined;
            }

            // Determine which plan to send
            const planForPayload = (isForceGenerate || isGeneratingFromPlan)
                ? (planToUse?.rawPlan || planToUse)
                : (pendingPlan?.rawPlan || null);

            // Capture console logs before sending (will be cleared after)
            const logsToSend = consoleLogs.length > 0 ? [...consoleLogs] : null;

            let payload = {
                messages: apiMessages,
                projectId: id,
                files: payloadFiles,
                model: modelToUse,
                image: attachedImage?.base64,
                mode: chatMode,
                phase: currentPhase,
                approvedPlan: planForPayload,
                consoleLogs: logsToSend
            };

            // Clear console logs after capturing for payload
            if (logsToSend) {
                setConsoleLogs([]);
            }


            let jsonString = JSON.stringify(payload);
            let sizeBytes = new TextEncoder().encode(jsonString).length;

            if (sizeBytes > MAX_PAYLOAD_SIZE) {
                // Sort by size (largest first) and remove until we fit
                payloadFiles.sort((a, b) => b.content.length - a.content.length);

                while (sizeBytes > MAX_PAYLOAD_SIZE && payloadFiles.length > 0) {
                    payloadFiles.shift(); // Remove largest

                    // Re-calculate
                    payload.files = payloadFiles;
                    jsonString = JSON.stringify(payload);
                    sizeBytes = new TextEncoder().encode(jsonString).length;
                }
            }

            const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: jsonString,
                signal: abortControllerRef.current.signal
            });

            if (!response.ok) {
                const errorText = await response.text();
                // Handle Token Limit Error Gracefully
                if (response.status === 403 && errorText.includes("Token limit exceeded")) {
                    setMessages(prev => [...prev, {
                        role: 'system',
                        content: "You've reached your plan's token limit. Please upgrade your plan or wait for the next billing cycle to continue."
                    }]);
                    setIsStreaming(false);
                    return;
                }

                console.error('Chat API Error:', response.status, errorText);
                throw new Error(`AI Error (${response.status}): ${errorText}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let processedIndex = 0;
            let processedToolIndex = 0;
            let thinkingEnded = false; // Local tracker for thinking phase

            // Start streaming state
            setIsStreaming(true);
            setStreamingStartTime(Date.now());
            setThinkingDuration(0);
            setIsThinkingPhase(true); // Start thinking phase
            setFileOperations({});

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                buffer += chunk;

                // Detect end of thinking phase
                if (!thinkingEnded && buffer.includes('</thinking>')) {
                    thinkingEnded = true;
                    setIsThinkingPhase(false);
                }

                // Update Chat UI - Update message content with chunk
                setMessages(prev => {
                    const newArr = [...prev];
                    const lastMsgIndex = newArr.length - 1;
                    const lastMsg = { ...newArr[lastMsgIndex] };

                    let newContent = lastMsg.content + chunk;

                    // Remove complete tool use blocks from display (API First Strategy)
                    // Use lazy matching with .*? to handle JSON content with nested brackets
                    newContent = newContent.replace(/\[TOOL_USE:lookup_package_docs:\{.*?\}\]/g, '');
                    newContent = newContent.replace(/\[TOOL_RESULT:lookup_package_docs:\{[\s\S]*?\}\]/g, '');
                    // Fallback for other tool markers (simple pattern)
                    newContent = newContent.replace(/\[TOOL_USE:[a-zA-Z0-9_]+:[^\]]*\]/g, '');
                    // Remove [Final non-technical summary] tag
                    newContent = newContent.replace(/\[Final non-technical summary\]/g, '');

                    lastMsg.content = newContent;
                    newArr[lastMsgIndex] = lastMsg;
                    return newArr;
                });

                // Parse File Updates (Process only NEW content to avoid duplicate patches)
                const newContentToCheck = buffer.slice(processedIndex);
                // More robust regex that allows implicit closing via [END], next [FILE/UPDATE], or <progress>
                const fileRegex = /\[(FILE|UPDATE):\s*(.*?)\]([\s\S]*?)(?:\[END\]|(?=\[(?:FILE|UPDATE):)|(?=(?:^|\n)\s*<progress>))/g;
                let match;
                let lastMatchEnd = 0;

                while ((match = fileRegex.exec(newContentToCheck)) !== null) {
                    const [fullMatch, type, path, content] = match;
                    const cleanContent = content.trim();

                    // Update Local State
                    updateFile(path.trim(), cleanContent, type);

                    lastMatchEnd = match.index + fullMatch.length;

                    // If we matched via lookahead (implicit close), we shouldn't consume the lookahead characters.
                    // But exec() with regex containing lookahead doesn't include them in the match length.
                    // However, we need to be careful not to get stuck in an infinite loop if we match empty content?
                    // The content is ([\s\S]*?) lazy match. It will match as little as possible.
                    // NOTE: If we use lazy match, it might stop at the first character!
                    // We need it to be greedy until the delimiter?
                    // Actually, with (?:delimiter), the lazy match works because it tries to find the delimiter.
                    // But if delimiter is lookahead, it works.
                }

                // Advance processed index so we don't re-process these blocks
                processedIndex += lastMatchEnd;

                // --- TOOL USE PARSING (API First Strategy) ---
                const newToolCheck = buffer.slice(processedToolIndex);
                // Regex for [TOOL_USE:name:{json}] - captures tool name and JSON input
                // Note: This expects simple JSON objects without nested braces in string values
                const toolRegex = /\[TOOL_USE:([a-zA-Z0-9_]+):(\{[^}]*\})\]/g;
                let toolMatch;
                let lastToolMatchEnd = 0;

                while ((toolMatch = toolRegex.exec(newToolCheck)) !== null) {
                    const [fullMatch, toolName, inputStr] = toolMatch;

                    try {
                        const input = JSON.parse(inputStr);

                        // Handle package documentation lookup tool
                        if (toolName === 'lookup_package_docs' && input.packageName) {
                            console.log(`[ToolUse] Package docs requested for: ${input.packageName}`);

                            // Set state to show shimmer UI
                            setPackageLookupState({
                                packageName: input.packageName,
                                reason: input.reason || '',
                                startTime: Date.now()
                            });

                            // Fetch docs asynchronously (don't block the stream)
                            fetchPackageDocs(input.packageName).then(docs => {
                                console.log(`[ToolUse] Docs received for ${input.packageName}`);
                                setPackageLookupState(null); // Hide shimmer

                                // Inject tool result and continue generation
                                handlePackageDocsResult(docs, buffer, textToSend, options);
                            }).catch(err => {
                                console.error(`[ToolUse] Error fetching docs:`, err);
                                setPackageLookupState(null);
                            });
                        }

                    } catch (e) {
                        console.error('Tool execution failed:', e);
                        setMessages(prev => [...prev, {
                            role: 'system',
                            content: `Tool Execution Error: ${e.message}`
                        }]);
                    }

                    lastToolMatchEnd = toolMatch.index + fullMatch.length;
                }
                processedToolIndex += lastToolMatchEnd;

            }

            // End streaming state
            setIsStreaming(false);
            abortControllerRef.current = null;

            // Parse and record token usage
            const tokenMetaMatch = buffer.match(/\[TOKEN_META\](.*?)\[\/TOKEN_META\]/);
            if (tokenMetaMatch) {
                try {
                    const tokenData = JSON.parse(tokenMetaMatch[1]);
                    const inp = tokenData.input || 0;
                    const out = tokenData.output || 0;
                    recordUsage(inp, out, id, modelToUse);

                    // Update Context Tracker
                    // input tokens roughly equals current context size + new prompt
                    if (inp > 0) {
                        setCurrentContextTokens(inp);
                    }
                } catch (e) {
                    console.error('Error parsing token metadata:', e);
                }
                // We keep it in the buffer/message for history?
                // User requirement: "client shouldn't see it".
                // We can strip it from the message history here if we want clean DB.
                // But formatMessage will hide it visually.
                // Let's strip it from the displayed message state final update?
                // setMessages final update:
                setMessages(prev => {
                    const newArr = [...prev];
                    const lastMsgIndex = newArr.length - 1;
                    const lastMsg = { ...newArr[lastMsgIndex] };
                    lastMsg.content = lastMsg.content.replace(/\n?\[TOKEN_META\].*?\[\/TOKEN_META\]/, '');
                    newArr[lastMsgIndex] = lastMsg;
                    return newArr;
                });
            }

            // Final Save to DB (after stream completes, with clean buffer) (Wait, buffer still has it?)
            // Remove token metadata from buffer before saving to DB
            buffer = buffer.replace(/\n?\[TOKEN_META\].*?\[\/TOKEN_META\]/, '');

            // =============================================================================
            // TWO-PHASE GENERATION: Detect and parse plan output
            // =============================================================================
            const parsedPlan = parsePlanContent(buffer);
            // Use ref to check generation state (avoids stale closure issue)
            if (parsedPlan && !isGeneratingFromPlanRef.current) {
                // This is a plan response - store it for the Generate button
                setPendingPlan({
                    ...parsedPlan,
                    userMessage: textToSend // Store original user message for context
                });
            } else if (isGeneratingFromPlanRef.current) {
                // =============================================================================
                // MULTI-TURN GENERATION: Check for [CONTINUE] signal
                // =============================================================================
                const hasContinueSignal = buffer.includes('[CONTINUE]');

                if (hasContinueSignal) {
                    // More files to generate - auto-continue after a brief delay

                    // Keep the plan active for continuation
                    const currentPlan = pendingPlan || options.plan;

                    // Extract the last progress block to tell the model what's done
                    const progressMatch = buffer.match(/<progress>([\s\S]*?)<\/progress>/g);
                    const lastProgressBlock = progressMatch ? progressMatch[progressMatch.length - 1] : '';

                    // Parse completed items from progress block
                    const completedItems = [];
                    const pendingItems = [];
                    const itemRegex = /- \[(x| )\] (.+)/g;
                    let match;
                    while ((match = itemRegex.exec(lastProgressBlock)) !== null) {
                        if (match[1] === 'x') {
                            completedItems.push(match[2].trim());
                        } else {
                            pendingItems.push(match[2].trim());
                        }
                    }

                    // Get list of files already created in this session
                    const createdFiles = files
                        .filter(f => f.path.startsWith('/src/') || f.path === '/package.json')
                        .map(f => f.path);

                    // Build explicit continuation message with the NEXT item highlighted
                    const nextItem = pendingItems[0] || 'Final polish';
                    let continuationMsg = `CONTINUATION\n\n`;
                    continuationMsg += `✅ DONE: ${completedItems.join(', ') || 'none'}\n`;
                    continuationMsg += `📁 FILES: ${createdFiles.join(', ') || 'none'}\n`;
                    continuationMsg += `⏳ REMAINING: ${pendingItems.join(', ') || 'done'}\n\n`;
                    continuationMsg += `NOW: Generate "${nextItem}" with a descriptive progress message.`;


                    // Small delay to allow UI to update, then continue
                    setTimeout(() => {
                        handleSend(continuationMsg, {
                            forceGenerate: true,
                            plan: currentPlan,
                            isContinuation: true
                        });
                    }, 100);
                } else {
                    // No [CONTINUE] signal - generation complete

                    // Reset immediately
                    setPendingPlan(null);
                    setIsGeneratingFromPlan(false);
                    isGeneratingFromPlanRef.current = false;
                }
            } else if (!parsedPlan && isGeneratingFromPlanRef.current && !buffer.includes('[CONTINUE]')) {
                // Edge case: We're in generation mode but condition wasn't met - still reset
                setPendingPlan(null);
                setIsGeneratingFromPlan(false);
                isGeneratingFromPlanRef.current = false;
            }

            // Use callback to get latest files state (avoids stale closure)
            setFiles(currentFiles => {
                saveFilesToDB(currentFiles);
                return currentFiles;
            });

            // Save Assistant Message (without token metadata)
            await supabase.from('messages').insert({
                project_id: id,
                role: 'assistant',
                content: buffer
            });

            // Force Preview Reload
            setPreviewKey(prev => prev + 1);

            // Check for files with excessive patch failures
            const PATCH_FAILURE_THRESHOLD = 2;
            const filesNeedingRecovery = Object.entries(patchFailureCountRef.current)
                .filter(([, count]) => count >= PATCH_FAILURE_THRESHOLD)
                .map(([path]) => path);

            if (filesNeedingRecovery.length > 0) {
                console.warn('Files with patch failures requiring recovery:', filesNeedingRecovery);
                // Add a system message suggesting to request full file
                setMessages(prev => [...prev, {
                    role: 'system',
                    content: `⚠️ Some file patches could not be applied cleanly: ${filesNeedingRecovery.join(', ')}. The AI may need to regenerate the full file if issues persist.`
                }]);
                // Reset failure counts after warning
                filesNeedingRecovery.forEach(path => {
                    patchFailureCountRef.current[path] = 0;
                });
            }

            // Note: Incomplete generation detection disabled - was causing false positives
            // Preview errors will still trigger auto-fix when needed

            // FINAL SAFETY: If no [CONTINUE] in final buffer and we were generating, ensure state is reset
            const finalHasContinue = buffer.includes('[CONTINUE]');
            if (!finalHasContinue && (isGeneratingFromPlan || isGeneratingFromPlanRef.current)) {
                setPendingPlan(null);
                setIsGeneratingFromPlan(false);
                isGeneratingFromPlanRef.current = false;
            }

        } catch (err) {
            if (err.name === 'AbortError') {
                // User stopped manually, do nothing (handled in handleStop)
                return;
            }
            console.error(err);
            setIsStreaming(false);

            // Mark the last message (which is likely the assistant's partial response) as errored
            setMessages(prev => {
                const newArr = [...prev];
                const lastIdx = newArr.length - 1;
                if (lastIdx >= 0 && newArr[lastIdx].role === 'assistant') {
                    newArr[lastIdx] = { ...newArr[lastIdx], error: true, errorMessage: err.message };
                } else {
                    // Fallback if no assistant message to flag
                    return [...prev, { role: 'system', content: 'Error connecting to AI Agent. ' + err.message }];
                }
                return newArr;
            });
        }
    };

    // --- AUTO-COMPACT HELPER ---
    const performAutoCompact = async (currentMessages) => {
        // We reuse the /chat endpoint but with a special system instruction or just a summarization prompt.
        // Easiest is to send a direct prompt to the model.

        const compactionPrompt = [
            ...currentMessages,
            {
                role: 'user',
                content: `Please provide a concise summary of our entire conversation so far, focusing on the key technical details, decisions, and current state of the project. Keep the summary under 4000 tokens. Do not include introductory text, just the summary.`
            }
        ];

        // We can't use the standard chat loop because we don't want to affect UI state or file operations.
        // We'll do a one-off fetch.

        const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                messages: compactionPrompt,
                projectId: id,
                files: [], // reducing context overhead, we just want chat summary
                model: 'qwen.qwen3-next-80b-a3b' // Use a capable model
            })
        });

        if (!response.ok) throw new Error("Compaction request failed");

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let summary = '';

        // Read stream
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const chunk = decoder.decode(value, { stream: true });

            // Filter out internal metadata/file blocks if any (unlikely for pure summary but safety first)
            // And mostly, we just want the text.
            // But we need to handle the [TOKEN_META] at the end to clean it up.
            summary += chunk;
        }

        // Cleanup summary
        summary = summary.replace(/\n?\[TOKEN_META\].*?\[\/TOKEN_META\]/, '');
        return summary;
    };

    // Handle inline text edits from preview iframe
    const handleInlineTextEdit = (originalText, newText) => {
        if (originalText === newText) return;

        const jsxExtensions = ['.jsx', '.js', '.tsx'];
        let updated = false;

        setFiles(prev => {
            const newFiles = prev.map(file => {
                if (!jsxExtensions.some(ext => file.path.endsWith(ext))) return file;

                const content = file.content;

                // Escape special regex characters in original text
                const escapedOriginal = originalText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

                // Pattern: Match text between > and < (JSX text content)
                const pattern = new RegExp(`(>\\s*)${escapedOriginal}(\\s*<)`, 'g');

                if (pattern.test(content)) {
                    updated = true;
                    return {
                        ...file,
                        content: content.replace(new RegExp(`(>\\s*)${escapedOriginal}(\\s*<)`, 'g'), `$1${newText}$2`)
                    };
                }
                return file;
            });

            if (updated) {
                // Auto-save to database
                saveFilesToDB(newFiles);
            }

            return newFiles;
        });
    };

    // --- PREVIEW INTERACTIVITY HANDLERS ---

    useEffect(() => {
        const handleMessage = (event) => {
            const data = event.data;
            if (data && data.type === 'PREVIEW_CONTEXT_MENU') {
                setContextMenu({
                    x: data.x,
                    y: data.y,
                    target: data
                });
            }

            // Handle inline text edits from preview
            if (data && data.type === 'PREVIEW_TEXT_EDIT') {
                handleInlineTextEdit(data.originalText, data.newText);
            }

            // Capture console errors for AI context (hidden from UI)
            if (data && data.type === 'PREVIEW_CONSOLE_ERROR') {
                const errorMessage = (data.message || '').slice(0, MAX_LOG_LENGTH);
                if (!errorMessage) return;

                setConsoleLogs(prev => {
                    // Deduplicate consecutive identical messages
                    if (prev.length > 0 && prev[prev.length - 1].message === errorMessage) {
                        return prev;
                    }
                    const newLog = {
                        message: errorMessage,
                        timestamp: new Date().toISOString()
                    };
                    // Keep only last MAX_CONSOLE_LOGS entries
                    const updated = [...prev, newLog].slice(-MAX_CONSOLE_LOGS);
                    return updated;
                });
            }

            // [AGENT_CAPABILITIES] Handle Preview Errors
            if (data && data.type === 'PREVIEW_ERROR') {
                const errorMessage = data.message || '';
                console.log('[AutoFix] PREVIEW_ERROR received:', { message: errorMessage.slice(0, 100), source: data.source });

                // CRITICAL: Check if user has stopped auto-fix permanently
                if (autoFixStoppedRef.current) {
                    return;
                }

                // CRITICAL: Do NOT trigger auto-fix while already streaming
                if (isStreaming) {
                    return;
                }

                // Don't trigger if already scheduled
                if (autoLoopTimeoutRef.current) return;

                // DEDUPLICATION: Don't trigger for the same error twice
                if (lastErrorRef.current === errorMessage) {
                    return;
                }

                // Ignore common non-critical errors (including Vite/nodebox)
                const ignoredErrors = [
                    'ResizeObserver loop',
                    'Script error',
                    'Loading chunk',
                    'dynamically imported module',
                    'Failed to fetch',
                    'Permission policy',
                    'Fullscreen',
                    'allow-presentation',
                    'allowfullscreen',
                    'sandpack.codesandbox.io',
                    'nodebox-runtime',
                    '.js.map',
                    'Source Map',
                    '404'
                ];
                if (ignoredErrors.some(e => errorMessage.includes(e))) {
                    return;
                }

                setAutoLoopCount(prev => {
                    if (prev < MAX_AUTO_LOOPS) {
                        lastErrorRef.current = errorMessage; // Track this error

                        // Schedule the fix with delay to avoid transient errors
                        autoLoopTimeoutRef.current = setTimeout(() => {
                            autoLoopTimeoutRef.current = null;

                            // CRITICAL: Re-check if user stopped auto-fix during the timeout
                            if (autoFixStoppedRef.current) {
                                return;
                            }

                            // Double-check we're not streaming when timeout fires
                            if (abortControllerRef.current) {
                                return;
                            }

                            const errorMsg = `Fix this error: "${errorMessage}"`;
                            triggerAutoFix(errorMsg);

                        }, 3000); // Increased delay to 3s

                        return prev + 1;
                    } else {
                        setMessages(prev => [...prev, {
                            role: 'assistant',
                            content: `I've tried to fix this error several times but it's still occurring:\n\n**Error:** \`${errorMessage}\`\n\n**Would you like me to:**\n1. **Keep trying** - I'll make 5 more attempts to fix this\n2. **Rollback** - Use the "Rollback to here" button on a previous message to restore a working version, then try your request again with more details\n\nJust reply "keep trying" or use the rollback button above.`,
                            isAutoFixPrompt: true,
                            errorToFix: errorMessage
                        }]);
                        return prev;
                    }
                });
            }
        };

        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [isStreaming]); // Re-create handler when streaming state changes

    // Close context menu and token tooltip on click outside
    useEffect(() => {
        const handleClick = (e) => {
            if (contextMenuRef.current && !contextMenuRef.current.contains(e.target)) {
                setContextMenu(null);
            }
            if (tokenTooltipRef.current && !tokenTooltipRef.current.contains(e.target)) {
                // Also check if clicking on the progress circle itself (to allow toggle)
                const isProgressCircle = e.target.closest('[data-progress-circle]');
                if (!isProgressCircle) {
                    setShowTokenTooltip(false);
                }
            }
            if (targetTooltipRef.current && !targetTooltipRef.current.contains(e.target)) {
                const isTargetIcon = e.target.closest('[data-target-icon]');
                if (!isTargetIcon) {
                    setShowTargetTooltip(false);
                }
            }
            if (imagePopupRef.current && !imagePopupRef.current.contains(e.target)) {
                const isImageIcon = e.target.closest('[data-image-upload-icon]');
                if (!isImageIcon) {
                    setShowImagePopup(false);
                    localStorage.setItem('carbon_image_tip_seen', 'true');
                }
            }
        };
        window.addEventListener('click', handleClick);
        return () => window.removeEventListener('click', handleClick);
    }, []);

    // Compress image to target file size (default 500KB)
    const compressImage = (file, maxSizeKB = 500) => {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    let { width, height } = img;

                    // Calculate max dimensions based on file size estimate
                    const maxDimension = 1920;
                    if (width > maxDimension || height > maxDimension) {
                        if (width > height) {
                            height = (height / width) * maxDimension;
                            width = maxDimension;
                        } else {
                            width = (width / height) * maxDimension;
                            height = maxDimension;
                        }
                    }

                    canvas.width = width;
                    canvas.height = height;

                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);

                    // Start with high quality and reduce if needed
                    let quality = 0.9;
                    let result = canvas.toDataURL('image/jpeg', quality);

                    // Reduce quality until under target size
                    while (result.length > maxSizeKB * 1024 * 1.37 && quality > 0.1) {
                        quality -= 0.1;
                        result = canvas.toDataURL('image/jpeg', quality);
                    }

                    resolve(result);
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    };



    const handleReplaceImageClick = () => {
        if (hiddenFileInputRef.current) {
            hiddenFileInputRef.current.click();
        }
        // We keep contextMenu open or store target? 
        // We need to know WHICH element to replace. 
        // We can store it in a ref or state. 
        // For now contextMenu.target has the info.
    };

    const handleImageUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file || !contextMenu?.target) return;

        // Validate file type
        const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
        if (!validTypes.includes(file.type)) {
            setGenericModal({
                isOpen: true,
                title: 'Invalid File Type',
                content: 'Please upload a PNG, JPEG, JPG, or WebP image.'
            });
            return;
        }

        // Compress image to max 500KB
        const compressedBase64 = await compressImage(file, 500);
        const fileName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
        const assetPath = `/public/${fileName}`;

        // Store compressed image in project files
        updateFile(assetPath, compressedBase64);

        // Replace the src attribute in the code (pass asset path, not base64)
        const success = replaceAttributeInCode(contextMenu.target.src, assetPath);

        if (!success) {
            // Fallback to AI prompt if auto-replace fails
            setInput(`Replace the image at "${contextMenu.target.src}" with the new image at ${assetPath}`);
        }

        setContextMenu(null);

        // Reset file input
        if (e.target) e.target.value = '';
    };

    const handleReplaceVideoClick = () => {
        const newUrl = prompt("Enter video URL (mp4/webm):");
        if (newUrl && contextMenu?.target) {
            replaceAttributeInCode(contextMenu.target.src, newUrl);
            setContextMenu(null);
        }
    };

    // Direct code replacement for image/video src attributes
    const replaceAttributeInCode = (oldSrc, newAssetPath) => {
        const jsxExtensions = ['.jsx', '.js', '.tsx', '.html', '.css'];
        let filesUpdated = false;

        // Extract just the filename from oldSrc for matching
        // oldSrc might be: "http://localhost:3000/public/old.png" or "/public/old.png" or "old.png"
        const oldFilename = oldSrc.split('/').pop().split('?')[0];
        if (!oldFilename) return false;

        const escapedFilename = oldFilename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

        setFiles(prev => {
            const newFiles = prev.map(file => {
                if (!jsxExtensions.some(ext => file.path.endsWith(ext))) return file;

                let content = file.content;
                let modified = false;

                // Pattern 1: src attribute (handles src="path" and src='path')
                const srcPattern = new RegExp(`(src=["'])([^"']*${escapedFilename})(["'])`, 'g');
                if (srcPattern.test(content)) {
                    content = content.replace(new RegExp(`(src=["'])([^"']*${escapedFilename})(["'])`, 'g'), `$1${newAssetPath}$3`);
                    modified = true;
                }

                // Pattern 2: background-image url (handles url("path"), url('path'), url(path))
                const bgPattern = new RegExp(`(url\\(["']?)([^"')]*${escapedFilename})(["']?\\))`, 'g');
                if (bgPattern.test(content)) {
                    content = content.replace(new RegExp(`(url\\(["']?)([^"')]*${escapedFilename})(["']?\\))`, 'g'), `$1${newAssetPath}$3`);
                    modified = true;
                }

                if (modified) {
                    filesUpdated = true;
                    return { ...file, content };
                }
                return file;
            });

            if (filesUpdated) {
                // Auto-save to database
                saveFilesToDB(newFiles);
                // Force preview refresh
                setPreviewKey(k => k + 1);
            }

            return newFiles;
        });

        return filesUpdated;
    };



    // Helper to detect if AI generation appears incomplete
    const detectIncompleteGeneration = (content, currentFiles) => {
        const issues = [];

        // 1. Check for unclosed FILE/UPDATE blocks (has opening tag but no [END])
        const openFileBlocks = (content.match(/\[(FILE|UPDATE):\s*[^\]]+\]/g) || []).length;
        const closedBlocks = (content.match(/\[END\]/g) || []).length;
        if (openFileBlocks > closedBlocks) {
            issues.push('unclosed_file_block');
        }

        // 2. Check if response ends abruptly (mid-code indicators)
        const trimmedContent = content.trim();
        const abruptEndings = [
            /\{[\s]*$/, // ends with open brace
            /\([\s]*$/, // ends with open paren
            /\[[\s]*$/, // ends with open bracket
            /,[\s]*$/, // ends with comma (incomplete list)
            /=>[\s]*$/, // ends with arrow (incomplete arrow function)
            /return[\s]*$/, // ends with return keyword
            /const[\s]+\w+[\s]*=[\s]*$/, // incomplete variable declaration
            /function[\s]+\w+[\s]*\([^)]*\)[\s]*$/, // function without body
        ];

        for (const pattern of abruptEndings) {
            if (pattern.test(trimmedContent)) {
                issues.push('abrupt_ending');
                break;
            }
        }

        // 3. Check parsed files for bracket imbalance
        for (const file of currentFiles) {
            if (file.path.match(/\.(jsx?|tsx?|css)$/)) {
                const code = file.content;
                const openBraces = (code.match(/\{/g) || []).length;
                const closeBraces = (code.match(/\}/g) || []).length;
                const openParens = (code.match(/\(/g) || []).length;
                const closeParens = (code.match(/\)/g) || []).length;

                if (openBraces > closeBraces || openParens > closeParens) {
                    issues.push(`bracket_imbalance:${file.path}`);
                }
            }
        }

        // 4. Check for truncation indicators in content
        if (content.includes('I need to continue') ||
            content.includes('will continue in') ||
            content.includes('...continuing')) {
            issues.push('explicit_continuation_needed');
        }

        return {
            isIncomplete: issues.length > 0,
            issues: issues
        };
    };

    const applyPatch = (originalContent, patchContent, filePath = '') => {
        // Format: <<<< SEARCH ... ==== ... >>>>
        const searchRegex = /<<<< SEARCH\s*([\s\S]*?)\s*====\s*([\s\S]*?)\s*>>>>/g;

        let newContent = originalContent;
        let match;
        let patchesApplied = 0;
        let patchesFailed = 0;

        searchRegex.lastIndex = 0;

        while ((match = searchRegex.exec(patchContent)) !== null) {
            let [_, searchBlock, replaceBlock] = match;

            // Strip leading/trailing newlines from captured blocks
            if (searchBlock.startsWith('\n')) searchBlock = searchBlock.substring(1);
            if (replaceBlock.startsWith('\n')) replaceBlock = replaceBlock.substring(1);
            if (searchBlock.endsWith('\n')) searchBlock = searchBlock.substring(0, searchBlock.length - 1);
            if (replaceBlock.endsWith('\n')) replaceBlock = replaceBlock.substring(0, replaceBlock.length - 1);

            // Try matching strategies in order of precision
            let matched = false;

            // Strategy 1: Exact match
            if (newContent.includes(searchBlock)) {
                newContent = newContent.replace(searchBlock, replaceBlock);
                matched = true;
            }

            // Strategy 2: Whitespace-normalized match (collapse multiple spaces/newlines)
            if (!matched) {
                const normalizeWS = (s) => s.replace(/[ \t]+/g, ' ').replace(/\r\n/g, '\n');
                const normalizedSearch = normalizeWS(searchBlock);
                const normalizedContent = normalizeWS(newContent);

                if (normalizedContent.includes(normalizedSearch)) {
                    // Find the original text that corresponds to the normalized match
                    const lines = newContent.split('\n');
                    const searchLines = searchBlock.split('\n').map(l => l.trim());

                    for (let i = 0; i <= lines.length - searchLines.length; i++) {
                        const candidateLines = lines.slice(i, i + searchLines.length);
                        const candidateTrimmed = candidateLines.map(l => l.trim());

                        if (candidateTrimmed.every((l, idx) => l === searchLines[idx])) {
                            // Found match - reconstruct with original indentation applied to replacement
                            const originalIndent = lines[i].match(/^[\t ]*/)?.[0] || '';
                            const replaceLines = replaceBlock.split('\n');
                            const indentedReplace = replaceLines.map((l, idx) => {
                                if (idx === 0) return originalIndent + l.trimStart();
                                // Preserve relative indentation for subsequent lines
                                const searchLineIndent = searchBlock.split('\n')[idx]?.match(/^[\t ]*/)?.[0]?.length || 0;
                                const replaceLineIndent = l.match(/^[\t ]*/)?.[0]?.length || 0;
                                const indentDiff = replaceLineIndent - searchLineIndent;
                                return originalIndent + ' '.repeat(Math.max(0, indentDiff)) + l.trimStart();
                            }).join('\n');

                            lines.splice(i, searchLines.length, ...indentedReplace.split('\n'));
                            newContent = lines.join('\n');
                            matched = true;
                            break;
                        }
                    }
                }
            }

            // Strategy 3: Fuzzy line-by-line match (find best substring match)
            if (!matched) {
                const searchLines = searchBlock.split('\n');
                const contentLines = newContent.split('\n');

                // Try to find a sequence of lines that closely matches
                for (let i = 0; i <= contentLines.length - searchLines.length; i++) {
                    let matchScore = 0;
                    for (let j = 0; j < searchLines.length; j++) {
                        const searchLine = searchLines[j].trim();
                        const contentLine = contentLines[i + j].trim();
                        if (searchLine === contentLine) matchScore++;
                        else if (contentLine.includes(searchLine) || searchLine.includes(contentLine)) matchScore += 0.5;
                    }

                    // Require >80% match
                    if (matchScore / searchLines.length >= 0.8) {
                        const originalIndent = contentLines[i].match(/^[\t ]*/)?.[0] || '';
                        const replaceLines = replaceBlock.split('\n').map((l, idx) =>
                            idx === 0 ? originalIndent + l.trimStart() : l
                        );
                        contentLines.splice(i, searchLines.length, ...replaceLines);
                        newContent = contentLines.join('\n');
                        matched = true;
                        break;
                    }
                }
            }

            if (matched) {
                patchesApplied++;
            } else {
                patchesFailed++;
                console.warn("Patch failed: Search block not found in file.", {
                    searchBlockPreview: searchBlock.substring(0, 100) + '...',
                    fileLength: newContent.length
                });
            }
        }

        // Track patch failures for auto-recovery
        if (filePath) {
            if (patchesFailed > 0) {
                patchFailureCountRef.current[filePath] = (patchFailureCountRef.current[filePath] || 0) + patchesFailed;
                console.warn(`Patch failure count for ${filePath}: ${patchFailureCountRef.current[filePath]}`);
            } else if (patchesApplied > 0) {
                // Reset failure count on successful patch
                patchFailureCountRef.current[filePath] = 0;
            }
        }

        return newContent;
    };

    const updateFile = (path, content, type = 'FILE') => {
        setFiles(prev => {
            const idx = prev.findIndex(f => f.path === path);
            const isNewFile = idx < 0;

            // Track file operation for UI
            setFileOperations(ops => ({ ...ops, [path]: isNewFile }));

            if (idx >= 0) {
                const newFiles = [...prev];
                let finalContent = content;
                if (type === 'UPDATE') {
                    finalContent = applyPatch(newFiles[idx].content, content, path);
                }
                newFiles[idx] = { ...newFiles[idx], content: finalContent };
                return newFiles;
            } else {
                return [...prev, { path, content, version: 1 }];
            }
        });
    };

    const saveFilesToDB = async (filesToSave) => {
        // Upsert current files state to DB
        const fileList = filesToSave || files;
        if (!fileList.length) return;

        const payload = fileList.map(f => ({
            project_id: id,
            path: f.path,
            content: f.content,
            // For MVP we just assume version 1 or increment.
            // Real logic: fetch max version for this path + 1
        }));

        try {
            // This insert might fail unique constraint if we don't manage versions.
            // For MVP, assume we overwrite or insert new "log" entries.
            // Let's just try to insert and ignore conflict if same version
            // (or actually, we should increment version).
            // Simplified: We won't implement robust version incrementing here to save space,
            // effectively just saving the state.
            const { error } = await supabase.from('project_files').upsert(
                payload.map(p => ({ ...p, version: 1 })) // forcing version 1 for MVP simplicity to avoid Unique errors on repeated "Save"
                , { onConflict: 'project_id, path, version' });

            if (error) console.error('Auto-save error:', error);

            // Mark project as having pending changes if it's live
            if (project?.deployment_status === 'live' && !project?.has_pending_changes) {
                const { error: updateError } = await supabase
                    .from('projects')
                    .update({ has_pending_changes: true })
                    .eq('id', id);

                if (!updateError) {
                    setProject(prev => ({ ...prev, has_pending_changes: true }));
                }
            }
        } catch (e) { console.error(e); }
    };

    // Helper to format chat messages with structured blocks
    const formatMessage = (content) => {
        // 1. Extract Thinking - more robust regex to handle variations
        const thinkingMatch = content.match(/<\s*thinking\s*>([\s\S]*?)(?:<\s*\/\s*thinking\s*>|$)/i);
        const thinking = thinkingMatch ? thinkingMatch[1].trim() : null;
        let cleanContent = content.replace(/<\s*thinking\s*>[\s\S]*?(?:<\s*\/\s*thinking\s*>|$)/i, '');

        // 2. Parse content into ordered segments (text, file blocks, progress blocks, and plan blocks in sequence)
        // Combined regex to match file blocks, progress blocks, and plan blocks
        const combinedRegex = /(\[(FILE|UPDATE):\s*(.*?)\]([\s\S]*?)(?:\[END\]|(?=\[(?:FILE|UPDATE):)|$))|(<progress>([\s\S]*?)(?:<\/progress>|$))|(\[PLAN\]([\s\S]*?)(?:\[\/PLAN\]|$))/g;
        const segments = [];
        let lastIndex = 0;
        let match;

        while ((match = combinedRegex.exec(cleanContent)) !== null) {
            // Add any text before this block
            const textBefore = cleanContent.slice(lastIndex, match.index).trim();
            if (textBefore) {
                // Clean and split text, removing token meta
                const cleanText = textBefore
                    .replace(/\[TOKEN_META\][\s\S]*?\[\/TOKEN_META\]/g, '')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();
                if (cleanText) {
                    segments.push({ type: 'text', content: cleanText });
                }
            }

            if (match[1]) {
                // This is a FILE or UPDATE block
                const blockType = match[2];
                const path = match[3].trim();
                let code = match[4].trim();

                // Check if this block is complete (ends with [END])
                const isBlockComplete = match[0].trim().endsWith('[END]');

                if (blockType === 'UPDATE') {
                    const patchRegex = /<<<< SEARCH\s*([\s\S]*?)\s*====\s*([\s\S]*?)\s*>>>>/g;
                    const changes = [];
                    let patchMatch;

                    while ((patchMatch = patchRegex.exec(code)) !== null) {
                        changes.push({
                            from: patchMatch[1].trim(),
                            to: patchMatch[2].trim()
                        });
                    }

                    segments.push({
                        type: 'file',
                        blockType: 'UPDATE',
                        path,
                        changes,
                        isNew: false,
                        isComplete: isBlockComplete
                    });
                } else {
                    segments.push({
                        type: 'file',
                        blockType: 'FILE',
                        path,
                        code,
                        isNew: fileOperations[path] ?? true,
                        isComplete: isBlockComplete
                    });
                }
            } else if (match[5]) {
                // This is a progress block
                const progressRaw = match[6].trim();
                const progressSteps = progressRaw
                    .split('\n')
                    .filter(l => l.trim().length > 0)
                    .map(l => {
                        const line = l.trim();
                        const checkboxMatch = line.match(/^-\s*\[([ x])\]\s*(.+)/i);
                        if (checkboxMatch) {
                            return {
                                completed: checkboxMatch[1].toLowerCase() === 'x',
                                text: checkboxMatch[2].replace(/\s*✓\s*$/, '').trim()
                            };
                        }
                        return {
                            completed: false,
                            text: line.replace(/^\d+\.\s*/, '').trim()
                        };
                    });

                if (progressSteps.length > 0) {
                    segments.push({ type: 'progress', steps: progressSteps });
                }
            } else if (match[7]) {
                // This is a PLAN block - parse it for display
                const planRaw = match[8].trim();
                const parsedPlanData = parsePlanContent(`[PLAN]${planRaw}[/PLAN]`);
                if (parsedPlanData) {
                    segments.push({ type: 'plan', data: parsedPlanData });
                }
            }

            lastIndex = match.index + match[0].length;
        }

        // Add any remaining text after the last block
        const remainingText = cleanContent.slice(lastIndex).trim();
        if (remainingText) {
            const cleanText = remainingText
                .replace(/\[TOKEN_META\][\s\S]*?\[\/TOKEN_META\]/g, '')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
            if (cleanText) {
                segments.push({ type: 'text', content: cleanText });
            }
        }

        // Filter out empty segments
        const filteredSegments = segments.filter(seg => {
            if (seg.type === 'text') return seg.content.length > 0;
            if (seg.type === 'progress') return seg.steps.length > 0;
            return true;
        });

        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {/* THINKING BLOCK */}
                {thinking && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', borderLeft: '2px solid var(--border-primary)', paddingLeft: '0.5rem' }}>
                        <details>
                            <summary style={{ cursor: 'pointer', opacity: 0.8, userSelect: 'none', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <ChevronRight size={14} className="thinking-chevron" />
                                {isStreaming && !content.includes('</thinking>') ? (
                                    <>
                                        <span className="shimmer-text" style={{ fontWeight: 500 }}>Thinking</span>
                                        <span className="thinking-ellipsis" style={{ color: 'var(--accent-primary)', minWidth: '1.5em' }}></span>
                                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                                            {thinkingDuration}s
                                        </span>
                                    </>
                                ) : (
                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                        Thought for {thinkingDuration}s
                                    </span>
                                )}
                            </summary>
                            <div
                                className={isStreaming && !content.includes('</thinking>') ? 'thinking-shimmer' : ''}
                                style={{
                                    marginTop: '0.25rem',
                                    fontSize: '0.75rem',
                                    opacity: 0.9,
                                    background: 'rgba(0,0,0,0.1)',
                                    padding: '0.5rem',
                                    borderRadius: '4px',
                                    maxHeight: '200px',
                                    overflowY: 'auto',
                                    overscrollBehavior: 'contain'
                                }}
                            >
                                <ReactMarkdown
                                    components={{
                                        p: ({ node, ...props }) => <p style={{ margin: '0.25rem 0' }} {...props} />,
                                        ul: ({ node, ...props }) => <ul style={{ paddingLeft: '1.25rem', margin: '0.25rem 0' }} {...props} />,
                                        ol: ({ node, ...props }) => <ol style={{ paddingLeft: '1.25rem', margin: '0.25rem 0' }} {...props} />,
                                        li: ({ node, ...props }) => <li style={{ marginBottom: '0.15rem' }} {...props} />,
                                        code: ({ node, inline, ...props }) => (
                                            inline
                                                ? <code style={{ background: 'rgba(255,255,255,0.1)', padding: '0.1em 0.3em', borderRadius: '3px' }} {...props} />
                                                : <pre style={{ background: 'rgba(0,0,0,0.2)', padding: '0.5rem', borderRadius: '4px', overflow: 'auto', margin: '0.25rem 0' }}><code {...props} /></pre>
                                        )
                                    }}
                                >
                                    {thinking}
                                </ReactMarkdown>
                            </div>
                        </details>
                    </div>
                )}


                {/* CONTENT SEGMENTS - Files, text, and progress in order */}
                {filteredSegments.map((seg, i) => {
                    if (seg.type === 'text') {
                        return (
                            <div key={i} className="chat-markdown" style={{ lineHeight: '1.6' }}>
                                <ReactMarkdown
                                    components={{
                                        // Style code blocks
                                        code: ({ node, inline, className, children, ...props }) => (
                                            inline
                                                ? <code style={{ background: 'var(--bg-tertiary)', padding: '0.1em 0.3em', borderRadius: '3px', fontSize: '0.9em' }} {...props}>{children}</code>
                                                : <pre style={{ background: 'var(--bg-tertiary)', padding: '0.75rem', borderRadius: '4px', overflow: 'auto' }}><code {...props}>{children}</code></pre>
                                        ),
                                        // Style links
                                        a: ({ node, ...props }) => <a style={{ color: 'var(--accent-primary)' }} {...props} />,
                                        // Style lists
                                        ul: ({ node, ...props }) => <ul style={{ paddingLeft: '1.5rem', margin: '0.5rem 0' }} {...props} />,
                                        ol: ({ node, ...props }) => <ol style={{ paddingLeft: '1.5rem', margin: '0.5rem 0' }} {...props} />,
                                        li: ({ node, ...props }) => <li style={{ marginBottom: '0.25rem' }} {...props} />,
                                        // Style paragraphs with spacing
                                        p: ({ node, ...props }) => <p style={{ margin: '0.5rem 0' }} {...props} />,
                                        // Style strong/bold
                                        strong: ({ node, ...props }) => <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }} {...props} />,
                                        // Style headers
                                        h1: ({ node, ...props }) => <h1 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0.75rem 0 0.5rem' }} {...props} />,
                                        h2: ({ node, ...props }) => <h2 style={{ fontSize: '1.1rem', fontWeight: 600, margin: '0.75rem 0 0.5rem' }} {...props} />,
                                        h3: ({ node, ...props }) => <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: '0.5rem 0 0.25rem' }} {...props} />,
                                    }}
                                >
                                    {seg.content}
                                </ReactMarkdown>
                            </div>
                        );
                    }

                    if (seg.type === 'progress') {
                        const completedCount = seg.steps.filter(s => s.completed).length;
                        return (
                            <div key={i} style={{
                                background: 'var(--bg-tertiary)',
                                padding: '0.75rem',
                                border: '1px solid var(--border-primary)'
                            }}>
                                {/* Progress Header */}
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    marginBottom: '0.5rem',
                                    paddingBottom: '0.5rem',
                                    borderBottom: '1px solid var(--border-primary)'
                                }}>
                                    <span style={{
                                        fontSize: '0.7rem',
                                        fontWeight: 600,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.1em',
                                        color: 'var(--text-primary)'
                                    }}>
                                        Progress
                                    </span>
                                    <span style={{
                                        fontSize: '0.65rem',
                                        color: 'var(--accent-primary)',
                                        fontFamily: 'monospace'
                                    }}>
                                        {completedCount}/{seg.steps.length}
                                    </span>
                                </div>
                                {/* Steps */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                    {seg.steps.map((step, j) => (
                                        <div key={j} style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.5rem',
                                            padding: '0.25rem 0'
                                        }}>
                                            <div style={{
                                                width: '14px',
                                                height: '14px',
                                                border: step.completed ? 'none' : '1px solid var(--border-primary)',
                                                background: step.completed ? 'var(--accent-primary)' : 'transparent',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                flexShrink: 0,
                                                fontSize: '0.6rem',
                                                color: 'var(--bg-primary)',
                                                fontWeight: 700
                                            }}>
                                                {step.completed && '✓'}
                                            </div>
                                            <span style={{
                                                fontSize: '0.75rem',
                                                color: step.completed ? 'var(--text-muted)' : 'var(--text-primary)',
                                                textDecoration: step.completed ? 'line-through' : 'none'
                                            }}>
                                                {step.text}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        );
                    }

                    {/* TWO-PHASE GENERATION: Plan Block Rendering */ }
                    if (seg.type === 'plan') {
                        const planData = seg.data;
                        const filesToShow = expandedPlanFiles ? planData.files : planData.files.slice(0, 8);
                        const hasMoreFiles = planData.files.length > 8;

                        return (
                            <div key={i} style={{
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-primary)',
                                padding: '0.75rem',
                                marginTop: '0.5rem'
                            }}>
                                {/* Plan Header */}
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    marginBottom: '0.5rem',
                                    paddingBottom: '0.5rem',
                                    borderBottom: '1px solid var(--border-primary)'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        <Layers size={14} style={{ color: 'var(--accent-primary)' }} />
                                        <span style={{
                                            fontSize: '0.7rem',
                                            fontWeight: 600,
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.1em',
                                            color: 'var(--text-primary)'
                                        }}>
                                            Project Plan
                                        </span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <span style={{
                                            fontSize: '0.65rem',
                                            color: 'var(--accent-primary)',
                                            fontFamily: 'monospace'
                                        }}>
                                            {planData.fileCount} FILES
                                        </span>
                                        {/* Cancel Button */}
                                        {!isStreaming && !isGeneratingFromPlan && (
                                            <button
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    handleCancelPlan();
                                                }}
                                                style={{
                                                    background: 'transparent',
                                                    border: 'none',
                                                    color: 'var(--text-muted)',
                                                    cursor: 'pointer',
                                                    padding: '0.15rem',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    transition: 'color 0.15s ease'
                                                }}
                                                onMouseEnter={(e) => e.currentTarget.style.color = '#ff4444'}
                                                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                                                title="Cancel plan"
                                            >
                                                <X size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Overview */}
                                {planData.overview && (
                                    <p style={{
                                        fontSize: '0.8rem',
                                        color: 'var(--text-secondary)',
                                        margin: '0 0 0.5rem 0',
                                        lineHeight: 1.4
                                    }}>
                                        {planData.overview}
                                    </p>
                                )}

                                {/* File Structure - with expand/collapse */}
                                <div style={{ marginBottom: '0.75rem' }}>
                                    <div style={{
                                        fontSize: '0.65rem',
                                        fontWeight: 600,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.1em',
                                        color: 'var(--text-muted)',
                                        marginBottom: '0.35rem'
                                    }}>
                                        Files to Generate
                                    </div>
                                    <div style={{
                                        background: 'rgba(0,0,0,0.3)',
                                        border: '1px solid var(--border-primary)',
                                        maxHeight: expandedPlanFiles ? '300px' : 'none',
                                        overflowY: expandedPlanFiles ? 'auto' : 'visible'
                                    }}>
                                        {filesToShow.map((file, j) => (
                                            <div key={j} style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.5rem',
                                                padding: '0.35rem 0.5rem',
                                                borderBottom: j < filesToShow.length - 1 ? '1px solid var(--border-primary)' : 'none'
                                            }}>
                                                <div style={{
                                                    width: '4px',
                                                    height: '4px',
                                                    background: 'var(--accent-primary)',
                                                    flexShrink: 0
                                                }} />
                                                <span style={{
                                                    color: 'var(--text-primary)',
                                                    fontSize: '0.7rem',
                                                    fontFamily: 'monospace',
                                                    flex: 1,
                                                    whiteSpace: 'nowrap',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis'
                                                }}>
                                                    {file.path}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                    {/* Expand/Collapse toggle */}
                                    {hasMoreFiles && (
                                        <button
                                            onClick={() => setExpandedPlanFiles(!expandedPlanFiles)}
                                            style={{
                                                width: '100%',
                                                padding: '0.35rem',
                                                background: 'transparent',
                                                border: '1px solid var(--border-primary)',
                                                borderTop: 'none',
                                                color: 'var(--accent-primary)',
                                                fontSize: '0.65rem',
                                                fontWeight: 500,
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: '0.35rem'
                                            }}
                                        >
                                            <ChevronDown
                                                size={12}
                                                style={{
                                                    transform: expandedPlanFiles ? 'rotate(180deg)' : 'rotate(0deg)',
                                                    transition: 'transform 0.2s ease'
                                                }}
                                            />
                                            {expandedPlanFiles
                                                ? 'Show less'
                                                : `Show ${planData.files.length - 8} more files`
                                            }
                                        </button>
                                    )}
                                </div>

                                {/* Execute Plan Button - show when not streaming and not already generating */}
                                {!isStreaming && !isGeneratingFromPlan && (
                                    <button
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            // Pass planData directly to avoid state timing issues
                                            handleGenerateFromPlan(planData);
                                        }}
                                        style={{
                                            width: '100%',
                                            padding: '0.75rem 1rem',
                                            background: 'var(--accent-primary)',
                                            color: 'var(--bg-primary)',
                                            border: 'none',
                                            fontSize: '0.75rem',
                                            fontWeight: 600,
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.1em',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '0.5rem',
                                            transition: 'background 0.15s ease'
                                        }}
                                        className="btn-generate-plan"
                                    >
                                        <Play size={14} />
                                        Generate
                                    </button>
                                )}

                                {/* Generating State */}
                                {isGeneratingFromPlan && (
                                    <div style={{
                                        width: '100%',
                                        padding: '0.75rem 1rem',
                                        background: 'var(--bg-secondary)',
                                        color: 'var(--accent-primary)',
                                        border: '1px solid var(--accent-primary)',
                                        fontSize: '0.75rem',
                                        fontWeight: 600,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.1em',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: '0.5rem'
                                    }}>
                                        <Loader size={14} className="animate-spin" />
                                        Executing Plan...
                                    </div>
                                )}
                            </div>
                        );
                    }

                    if (seg.type === 'file') {
                        if (seg.blockType === 'UPDATE' && seg.changes) {
                            // Render UPDATE blocks with CollapsibleCodeBlock
                            return (
                                <CollapsibleCodeBlock
                                    key={i}
                                    path={seg.path}
                                    changes={seg.changes}
                                    isStreaming={isStreaming}
                                    isNewFile={false}
                                    type="UPDATE"
                                    canExpand={canViewCodeBlocks}
                                    isComplete={seg.isComplete}
                                />
                            );
                        } else {
                            // Render FILE blocks with CollapsibleCodeBlock
                            return (
                                <CollapsibleCodeBlock
                                    key={i}
                                    path={seg.path}
                                    code={seg.code}
                                    isStreaming={isStreaming}
                                    isNewFile={seg.isNew}
                                    type={seg.blockType}
                                    canExpand={canViewCodeBlocks}
                                    isComplete={seg.isComplete}
                                />
                            );
                        }
                    }

                    return null;
                })}
            </div>
        );
    };

    // Track if user is at bottom of chat (for smart auto-scroll)
    const wasAtBottomRef = useRef(true);

    // Update wasAtBottom when user scrolls
    const handleChatScroll = () => {
        if (chatContainerRef.current) {
            const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
            // Consider "at bottom" if within 100px of the bottom
            wasAtBottomRef.current = scrollHeight - scrollTop - clientHeight < 100;
        }
    };

    // Smart Auto-scroll: only scroll if user was already at bottom
    useEffect(() => {
        if (chatContainerRef.current && wasAtBottomRef.current) {
            const { scrollHeight, clientHeight } = chatContainerRef.current;
            chatContainerRef.current.scrollTo({
                top: scrollHeight - clientHeight,
                behavior: 'smooth'
            });
        }
    }, [messages, isStreaming]);

    // Viewport Overlay Effect
    useEffect(() => {
        let text = '';
        if (previewMode === 'desktop') text = 'Desktop View';
        else if (previewMode === 'tablet') text = `Tablet • ${tabletLandscape ? 'Landscape' : 'Portrait'}`;
        else if (previewMode === 'mobile') text = 'Mobile View';

        setViewportOverlay({ show: true, text });

        if (overlayTimeoutRef.current) clearTimeout(overlayTimeoutRef.current);
        overlayTimeoutRef.current = setTimeout(() => {
            setViewportOverlay(prev => ({ ...prev, show: false }));
        }, 1500);

        return () => {
            if (overlayTimeoutRef.current) clearTimeout(overlayTimeoutRef.current);
        };
    }, [previewMode, tabletLandscape]);

    return (
        <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>

            {/* LEFT PANEL: CHAT & FILES */}
            {/* On mobile/tablet after hasStarted, this panel is hidden - chat is accessed via overlay */}
            <div style={{
                width: '400px',
                height: '100%',
                display: (isMobileOrTablet && hasStarted) ? 'none' : 'flex',
                flexDirection: 'column',
                background: 'var(--bg-secondary)',
                overflow: 'hidden',
                transition: 'width 0.3s ease-in-out', // Smooth transition
                ...(!hasStarted ? {
                    width: '100%',
                    borderRight: 'none'
                } : {})
            }}>
                {/* Header - Always at the top */}
                {/* Intro Navigation (Hidden Header) */}
                {!hasStarted && (
                    <div style={{
                        padding: '1rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                        flexShrink: 0,
                    }}>
                        <button
                            onClick={() => navigate('/')}
                            style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-secondary)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                cursor: 'pointer',
                                fontSize: '0.875rem',
                                fontWeight: '500',
                                padding: '0.5rem',
                                borderRadius: '6px'
                            }}
                            className="hover:bg-gray-800"
                        >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
                            Projects
                        </button>
                    </div>
                )}

                {/* Active Header (Standard) */}
                {hasStarted && (
                    <div style={{
                        padding: '1rem',
                        borderBottom: '1px solid var(--border-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexShrink: 0, // Ensure header doesn't shrink
                        transition: 'border-color 0.3s ease'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <button
                                className="btn"
                                style={{ padding: '0.25rem', marginRight: '0.25rem' }}
                                onClick={() => navigate('/')}
                                title="Back to Projects"
                            >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
                            </button>
                            <span style={{ fontSize: '0.875rem', letterSpacing: '0.05em' }}>{projectName ? `${projectName.charAt(0).toUpperCase()}${projectName.slice(1)} Chat` : 'Chat'}</span>
                        </div>
                    </div>
                )}

                {/* Intro Spacer Top */}
                {!hasStarted && <div style={{ flex: 1 }} />}

                {/* Intro Logo Middle */}
                {!hasStarted && (
                    <div style={{
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '1rem',
                        opacity: 1,
                        flexShrink: 0,
                        marginBottom: '4rem' // Increased margin
                    }}>
                        <img
                            src="/carbon-mvp-logo.png"
                            alt="Carbon"
                            style={{
                                height: '64px',
                                width: 'auto'
                            }}
                        />
                        <h1 style={{
                            fontSize: '2.5rem',
                            fontWeight: '700',
                            letterSpacing: '-0.02em',
                            color: '#fff',
                            marginBottom: 0,
                            fontFamily: 'Inter, system-ui, sans-serif'
                        }}>
                            Carbon
                        </h1>
                    </div>
                )}


                {/* Messages Area */}
                <div
                    ref={chatContainerRef}
                    className="custom-scrollbar"
                    onScroll={handleChatScroll}
                    style={{
                        flex: 1,
                        minHeight: 0,
                        padding: '1rem',
                        overflowY: 'auto',
                        display: hasStarted ? 'flex' : 'none', // Hide messages initially
                        flexDirection: 'column',
                        gap: '1rem'
                    }}
                >
                    {messages.map((msg, idx) => {
                        // Special rendering for Auto-Fix alerts
                        if (msg.type === 'auto_fix') {
                            return (
                                <div key={idx} style={{
                                    alignSelf: 'center',
                                    width: '90%',
                                    padding: '0.5rem',
                                    border: '1px dashed #ff4444',
                                    background: 'rgba(255, 68, 68, 0.05)',
                                    borderRadius: '4px',
                                    fontSize: '0.75rem',
                                    color: '#ff6666',
                                    marginBottom: '0.5rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem'
                                }}>
                                    <AlertTriangle size={14} />
                                    <span>{msg.content}</span>
                                </div>
                            );
                        }

                        // Special rendering for shimmer messages (auto-detect error)
                        if (msg.shimmer) {
                            return (
                                <div key={idx} className="shimmer-text" style={{
                                    alignSelf: 'center',
                                    padding: '0.5rem 1rem',
                                    fontSize: '0.8rem',
                                    fontWeight: 500,
                                    color: 'var(--accent-primary)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem'
                                }}>
                                    <AlertCircle size={14} />
                                    <span>{msg.content}</span>
                                </div>
                            );
                        }

                        const isLast = idx === messages.length - 1;
                        const showFeedback = msg.role === 'assistant' && !isStreaming && isLast;

                        return (
                            <div key={idx} style={{
                                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                maxWidth: '85%',
                                padding: '1rem',
                                background: msg.role === 'user' ? 'rgba(119, 123, 214, 0.15)' : 'var(--bg-tertiary)',
                                border: `1px solid ${msg.role === 'user' ? 'rgba(119, 123, 214, 0.3)' : 'var(--border-primary)'} `,
                                fontSize: '0.875rem',
                                position: 'relative', // For feedback positioning if needed
                                borderRadius: '12px' // Rounder message bubbles
                            }}>
                                <p style={{ marginBottom: '0.25rem', fontSize: '0.7rem', textTransform: 'uppercase', color: '#ffffff', display: 'flex', justifyContent: 'space-between' }}>
                                    <span>{msg.role}</span>
                                    {msg.role === 'user' && msg.snapshot && (
                                        <button
                                            onClick={() => handleUndo(idx)}
                                            style={{
                                                background: 'rgba(255, 255, 255, 0.1)',
                                                border: '1px solid rgba(255,255,255,0.2)',
                                                borderRadius: '4px',
                                                cursor: 'pointer',
                                                color: '#fff',
                                                fontSize: '0.7rem',
                                                padding: '2px 8px',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '4px'
                                            }}
                                        >
                                            <Undo size={12} /> Rollback to here
                                        </button>
                                    )}
                                </p>
                                {formatMessage(msg.content)}

                                {/* Error / Continue UI */}
                                {msg.error && (
                                    <div style={{
                                        marginTop: '0.75rem',
                                        padding: '0.75rem',
                                        background: 'rgba(255, 68, 68, 0.1)',
                                        border: '1px solid #ff4444',
                                        borderRadius: '8px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.5rem'
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#ff6666', fontSize: '0.8rem' }}>
                                            <AlertTriangle size={16} />
                                            <span>Generation interrupted: {msg.errorMessage || 'Connection lost'}</span>
                                        </div>
                                        <button
                                            onClick={handleContinue}
                                            style={{
                                                alignSelf: 'flex-start',
                                                background: '#ff4444',
                                                color: 'white',
                                                border: 'none',
                                                padding: '0.4rem 0.8rem',
                                                borderRadius: '4px',
                                                fontSize: '0.8rem',
                                                fontWeight: '500',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.4rem'
                                            }}
                                            className="hover:bg-red-600"
                                        >
                                            <RotateCw size={14} /> Continue Generating
                                        </button>
                                    </div>
                                )}

                                {showFeedback && (
                                    <div style={{ marginTop: '0.5rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                        <button
                                            onClick={() => handleFeedback(idx, 'up')}
                                            style={{
                                                background: 'transparent', border: 'none', cursor: 'pointer',
                                                color: feedbackStatus[idx] === 'up' ? 'var(--accent-primary)' : 'var(--text-muted)',
                                                opacity: feedbackStatus[idx] && feedbackStatus[idx] !== 'up' ? 0.3 : 1
                                            }}
                                            title="Good response"
                                        >
                                            <ThumbsUp size={14} />
                                        </button>
                                        <button
                                            onClick={() => handleFeedback(idx, 'down')}
                                            style={{
                                                background: 'transparent', border: 'none', cursor: 'pointer',
                                                color: feedbackStatus[idx] === 'down' ? '#ff4444' : 'var(--text-muted)',
                                                opacity: feedbackStatus[idx] && feedbackStatus[idx] !== 'down' ? 0.3 : 1
                                            }}
                                            title="Bad response"
                                        >
                                            <ThumbsDown size={14} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        )
                    })}

                    {/* Package Documentation Lookup Shimmer (API First Strategy) */}
                    {packageLookupState && (
                        <div className="package-lookup-shimmer" style={{
                            alignSelf: 'flex-start',
                            maxWidth: '85%'
                        }}>
                            <Loader size={14} className="loader-icon" />
                            <span>Looking up <strong>{packageLookupState.packageName}</strong> documentation</span>
                            <span className="thinking-ellipsis"></span>
                        </div>
                    )}

                    <div ref={messagesEndRef} />
                </div>

                {/* Security Warning Banner */}
                {securityWarning && (
                    <div style={{
                        padding: '0.75rem 1rem',
                        background: 'rgba(255, 68, 68, 0.1)',
                        borderTop: '1px solid #ff4444',
                        color: '#ff6666',
                        fontSize: '0.8rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem'
                    }}>
                        <AlertTriangle size={16} />
                        <span style={{ flex: 1 }}>{securityWarning}</span>
                        <button
                            onClick={() => setSecurityWarning(null)}
                            style={{
                                background: 'transparent',
                                border: 'none',
                                color: '#ff6666',
                                cursor: 'pointer',
                                padding: '0.25rem',
                                fontSize: '0.75rem'
                            }}
                        >
                            Dismiss
                        </button>
                    </div>
                )}

                {/* Input Area */}
                <div style={{
                    padding: '1rem',
                    borderTop: 'none',
                    flexShrink: 0,
                    background: hasStarted ? 'var(--bg-secondary)' : 'transparent',
                    width: hasStarted ? '100%' : '600px', // Constrain width in intro mode
                    maxWidth: '95%',
                    alignSelf: hasStarted ? 'auto' : 'center', // Center input in intro
                    transition: 'all 0.3s ease-in-out'
                }}>
                    {/* Token Limit Notification */}
                    {isAtTokenLimit && (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem',
                            padding: '0.75rem 1rem',
                            background: 'rgba(239, 68, 68, 0.1)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            borderRadius: '8px',
                            marginBottom: '0.75rem',
                            color: '#ef4444'
                        }}>
                            <AlertCircle size={18} />
                            <div style={{ flex: 1 }}>
                                <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>Token limit reached</div>
                                <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>
                                    You've used {((usage?.currentTokens || 0) / 1000000).toFixed(1)}M of {((limits?.monthly_tokens || 0) / 1000000).toFixed(1)}M tokens for the month. Upgrade your plan to continue.
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Image Preview (only when image attached) */}
                    {attachedImage && (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            padding: '0.5rem',
                            background: 'var(--bg-tertiary)',
                            marginBottom: '0.5rem',
                            border: '1px solid var(--border-primary)',
                            borderRadius: '8px'
                        }}>
                            <img
                                src={attachedImage.base64}
                                alt="Preview"
                                style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '4px' }}
                            />
                            <span style={{
                                fontSize: '0.75rem',
                                color: 'var(--text-secondary)',
                                flex: 1,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                            }}>
                                {attachedImage.name}
                            </span>
                            <button
                                onClick={() => setAttachedImage(null)}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text-muted)',
                                    cursor: 'pointer',
                                    padding: '0.25rem'
                                }}
                            >
                                ✕
                            </button>
                        </div>
                    )}

                    {/* Targeted Element Block */}
                    {targetedElement && (
                        <div style={{
                            display: 'flex',
                            flexDirection: 'column',
                            background: 'var(--bg-tertiary)',
                            border: '1px solid var(--border-primary)',
                            borderRadius: '8px',
                            padding: '0.5rem',
                            marginBottom: '0.5rem',
                            position: 'relative'
                        }}>
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                marginBottom: '0.25rem'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <Crosshair size={14} style={{ color: 'var(--accent-primary)' }} />
                                    <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                        Target: {targetedElement.tagName.toLowerCase()} {targetedElement.id ? `#${targetedElement.id}` : ''}
                                    </span>
                                </div>
                                <button
                                    onClick={() => setTargetedElement(null)}
                                    style={{
                                        background: 'transparent',
                                        border: 'none',
                                        color: 'var(--text-muted)',
                                        cursor: 'pointer',
                                        padding: '0.25rem',
                                        display: 'flex',
                                        alignItems: 'center'
                                    }}
                                >
                                    ✕
                                </button>
                            </div>
                            <div style={{
                                background: 'rgba(0,0,0,0.3)',
                                padding: '0.5rem',
                                borderRadius: '4px',
                                fontSize: '0.7rem',
                                fontFamily: 'monospace',
                                color: 'var(--text-secondary)',
                                overflowX: 'auto',
                                whiteSpace: 'pre-wrap',
                                maxHeight: '100px'
                            }}>
                                {targetedElement.html}
                            </div>
                        </div>
                    )}

                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        background: '#1a1a1a', // Dark background for container
                        border: '1px solid var(--border-primary)',
                        borderRadius: '12px', // Rounder container
                        padding: '0.75rem',
                        gap: '0.5rem',
                        position: 'relative' // For dropdown
                    }}>
                        {/* 1. Text Input (Top) */}
                        <div style={{ width: '100%' }}>
                            <textarea
                                className="input auto-expand-textarea"
                                placeholder={isStreaming ? "Generating..." : (pendingPlan ? "Update plan, ask questions, or click Execute Plan..." : (hasStarted ? "What would you like to build?" : PROJECT_IDEAS[placeholderIndex]))}
                                value={input}
                                onChange={(e) => {
                                    setInput(e.target.value);
                                    // Auto-resize logic
                                    e.target.style.height = 'auto';
                                    e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`; // Cap at 200px
                                }}
                                onInput={(e) => {
                                    // Redundant safety for auto-resize
                                    e.target.style.height = 'auto';
                                    e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        if (!isStreaming) handleSend();
                                    }
                                }}
                                onFocus={() => setIsInputFocused(true)}
                                onBlur={() => setIsInputFocused(false)}
                                disabled={isStreaming}
                                rows={1}
                                style={{
                                    width: '100%',
                                    opacity: isStreaming ? 0.5 : 1,
                                    resize: 'none',
                                    padding: '0 0.5rem', // Added horizontal padding to match tools below
                                    lineHeight: '1.5',
                                    overflowY: 'auto', // Allow scrolling if max height reached
                                    background: 'transparent',
                                    border: 'none',
                                    outline: 'none',
                                    minHeight: '24px',
                                    maxHeight: '200px', // Explicit max height
                                    color: 'var(--text-primary)',
                                    marginBottom: '0.25rem'
                                }}
                            />
                        </div>

                        {/* 2. Tools Row (Bottom) */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            {/* Left Side: Image Upload & Mode Selector */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                {/* Image Upload Button */}
                                <label
                                    data-image-upload-icon
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        padding: '0.5rem',
                                        color: 'var(--text-muted)',
                                        cursor: 'pointer',
                                        borderRadius: '6px',
                                        position: 'relative'
                                    }}
                                    className="hover:bg-gray-800"
                                >
                                    <input
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file && file.type.startsWith('image/')) {
                                                const reader = new FileReader();
                                                reader.onload = (ev) => {
                                                    setAttachedImage({
                                                        base64: ev.target.result,
                                                        name: file.name,
                                                        type: file.type,
                                                        size: file.size
                                                    });
                                                };
                                                reader.readAsDataURL(file);
                                            }
                                            e.target.value = '';
                                        }}
                                        style={{ display: 'none' }}
                                    />
                                    <ImageIcon size={20} />

                                    {/* Image Reference Popup - Only in intro mode */}
                                    {!hasStarted && showImagePopup && (
                                        <div
                                            ref={imagePopupRef}
                                            style={{
                                                position: 'absolute',
                                                bottom: '100%',
                                                left: isMobile ? '0' : '50%',
                                                transform: isMobile ? 'none' : 'translateX(-50%)',
                                                marginBottom: '12px',
                                                background: '#252525',
                                                border: '1px solid var(--border-primary)',
                                                borderRadius: '8px',
                                                padding: '0.75rem',
                                                width: '280px',
                                                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                                                zIndex: 1000
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                                                <span style={{ fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-primary)' }}>
                                                    Add Reference Images
                                                </span>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); handleDismissImagePopup(); }}
                                                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, display: 'flex' }}
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>
                                            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: '1.5', margin: 0 }}>
                                                Reference images or brand sheets in PNG or JPEG format can help us tailor your request.
                                            </p>
                                            {/* Arrow pointing down to icon */}
                                            <div style={{
                                                position: 'absolute',
                                                bottom: '-6px',
                                                left: isMobile ? '23px' : '50%',
                                                marginLeft: isMobile ? '0' : '-6px',
                                                width: '12px',
                                                height: '12px',
                                                background: '#252525',
                                                borderBottom: '1px solid var(--border-primary)',
                                                borderRight: '1px solid var(--border-primary)',
                                                transform: 'rotate(45deg)'
                                            }} />
                                        </div>
                                    )}
                                </label>

                                {/* Mode Selector */}
                                <div style={{ position: 'relative' }}>
                                    <button
                                        onClick={() => setIsModeDropdownOpen(!isModeDropdownOpen)}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.25rem',
                                            background: 'transparent',
                                            border: 'none',
                                            color: 'var(--text-secondary)',
                                            fontSize: '0.85rem',
                                            cursor: 'pointer',
                                            padding: '0.5rem',
                                            borderRadius: '6px',
                                            fontWeight: '500'
                                        }}
                                        className="hover:bg-gray-800"
                                    >
                                        {chatMode === 'planning' ? 'Plan (Mode)' : 'Fast (Mode)'}
                                        <ChevronDown size={14} style={{ opacity: 0.7 }} />
                                    </button>

                                    {/* Dropdown Menu */}
                                    {isModeDropdownOpen && (
                                        <div style={{
                                            position: 'absolute',
                                            bottom: '100%',
                                            left: 0,
                                            marginBottom: '0.5rem',
                                            background: '#252525',
                                            border: '1px solid var(--border-primary)',
                                            borderRadius: '8px',
                                            boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                                            zIndex: 100,
                                            minWidth: '200px',
                                            overflow: 'hidden'
                                        }}>
                                            <button
                                                onClick={() => { setChatMode('planning'); setIsModeDropdownOpen(false); }}
                                                style={{
                                                    display: 'block',
                                                    width: '100%',
                                                    textAlign: 'left',
                                                    padding: '0.75rem 1rem',
                                                    background: chatMode === 'planning' ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                                                    border: 'none',
                                                    borderBottom: '1px solid var(--border-primary)',
                                                    color: chatMode === 'planning' ? 'var(--accent-primary)' : 'var(--text-primary)',
                                                    cursor: 'pointer',
                                                    fontSize: '0.9rem'
                                                }}
                                                className="hover:bg-gray-700"
                                            >
                                                <div style={{ fontWeight: '600' }}>Plan (Mode)</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>Detailed thought process & progress tracking</div>
                                            </button>
                                            <button
                                                onClick={() => { setChatMode('fast'); setIsModeDropdownOpen(false); }}
                                                style={{
                                                    display: 'block',
                                                    width: '100%',
                                                    textAlign: 'left',
                                                    padding: '0.75rem 1rem',
                                                    background: chatMode === 'fast' ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                                                    border: 'none',
                                                    color: chatMode === 'fast' ? 'var(--accent-primary)' : 'var(--text-primary)',
                                                    cursor: 'pointer',
                                                    fontSize: '0.9rem'
                                                }}
                                                className="hover:bg-gray-700"
                                            >
                                                <div style={{ fontWeight: '600' }}>Fast (Mode)</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>Skips planning for quicker code generation</div>
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Right Side: Token & Send */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                {/* Target Toggle Icon */}
                                <div
                                    data-target-icon
                                    style={{
                                        position: 'relative',
                                        width: '28px',
                                        height: '28px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                        color: showTargetOutlines ? 'var(--text-primary)' : 'var(--text-muted)'
                                    }}
                                    onClick={() => setShowTargetTooltip(!showTargetTooltip)}
                                    title="Target Settings"
                                >
                                    <div style={{ opacity: showTargetOutlines ? 1 : 0.6, display: 'flex' }}>
                                        <Crosshair size={18} />
                                    </div>

                                    {/* Target Settings Tooltip */}
                                    {showTargetTooltip && (
                                        <div
                                            ref={targetTooltipRef}
                                            style={{
                                                position: 'absolute',
                                                bottom: '100%',
                                                right: '-10px',
                                                marginBottom: '10px',
                                                background: '#252525',
                                                border: '1px solid var(--border-primary)',
                                                borderRadius: '8px',
                                                padding: '0.75rem',
                                                width: '220px',
                                                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                                                zIndex: 1000,
                                                cursor: 'default'
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                                <div style={{ fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-primary)' }}>Target Mode</div>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); setShowTargetTooltip(false); }}
                                                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0', display: 'flex' }}
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.75rem', lineHeight: '1.4' }}>
                                                Right-click any element in the preview to target it. Toggle visual highlighting to freely edit text.
                                            </div>

                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid var(--border-primary)', paddingTop: '0.75rem' }}>
                                                <span style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>Visual Highlights</span>
                                                <div
                                                    style={{
                                                        width: '36px',
                                                        height: '20px',
                                                        background: showTargetOutlines ? 'var(--accent-primary)' : '#444',
                                                        borderRadius: '10px',
                                                        position: 'relative',
                                                        cursor: 'pointer',
                                                        transition: 'background 0.2s'
                                                    }}
                                                    onClick={() => setShowTargetOutlines(!showTargetOutlines)}
                                                >
                                                    <div style={{
                                                        width: '16px',
                                                        height: '16px',
                                                        background: 'white',
                                                        borderRadius: '50%',
                                                        position: 'absolute',
                                                        top: '2px',
                                                        left: showTargetOutlines ? '18px' : '2px',
                                                        transition: 'left 0.2s',
                                                        boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                                                    }} />
                                                </div>
                                            </div>
                                            <div style={{ position: 'absolute', bottom: '-6px', right: '18px', width: '12px', height: '12px', background: '#252525', borderBottom: '1px solid var(--border-primary)', borderRight: '1px solid var(--border-primary)', transform: 'rotate(45deg)' }}></div>
                                        </div>
                                    )}
                                </div>

                                {/* Token Usage Indicator */}
                                <div
                                    data-progress-circle
                                    style={{
                                        position: 'relative',
                                        width: '20px',
                                        height: '20px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer'
                                    }}
                                    onClick={() => setShowTokenTooltip(!showTokenTooltip)}
                                    title="Context Usage (Click for details)"
                                >
                                    <svg viewBox="0 0 36 36" style={{ transform: 'rotate(-90deg)', width: '100%', height: '100%', opacity: 0.5 }}>
                                        <path
                                            d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                            fill="none"
                                            stroke="var(--border-primary)"
                                            strokeWidth="4"
                                        />
                                        <path
                                            d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                            fill="none"
                                            stroke={currentContextTokens > 50000 ? '#ff4444' : (currentContextTokens > 30000 ? '#ffbb33' : 'var(--accent-primary)')}
                                            strokeWidth="4"
                                            strokeDasharray={`${Math.min(100, (currentContextTokens / CONTEXT_LIMIT) * 100)}, 100`}
                                        />
                                    </svg>

                                    {/* Detailed Tooltip */}
                                    {showTokenTooltip && (
                                        <div
                                            ref={tokenTooltipRef}
                                            style={{
                                                position: 'absolute',
                                                bottom: '100%',
                                                right: '-50px',
                                                marginBottom: '10px',
                                                background: '#252525',
                                                border: '1px solid var(--border-primary)',
                                                borderRadius: '8px',
                                                padding: '0.75rem',
                                                width: '260px',
                                                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                                                zIndex: 1000,
                                                cursor: 'default'
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                                <div style={{ fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-primary)' }}>Context Usage</div>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); setShowTokenTooltip(false); }}
                                                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '4px' }}
                                                    aria-label="Close tooltip"
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', lineHeight: '1.4' }}>
                                                This indicator shows how much "short-term memory" the project is using. When it fills up, older messages are summarized to save space.
                                            </div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-primary)', paddingTop: '0.5rem' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                                                    <span>Used:</span>
                                                    <span style={{ color: 'var(--text-primary)' }}>{currentContextTokens.toLocaleString()} tokens</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                    <span>Limit:</span>
                                                    <span style={{ color: 'var(--text-primary)' }}>{CONTEXT_LIMIT.toLocaleString()} tokens</span>
                                                </div>
                                            </div>
                                            <div style={{ position: 'absolute', bottom: '-6px', right: '58px', width: '12px', height: '12px', background: '#252525', borderBottom: '1px solid var(--border-primary)', borderRight: '1px solid var(--border-primary)', transform: 'rotate(45deg)' }}></div>
                                        </div>
                                    )}
                                </div>

                                {/* Send Button - Show stop during streaming OR multi-turn generation */}
                                {(isStreaming || isGeneratingFromPlan) ? (
                                    <button
                                        onClick={handleStop}
                                        style={{
                                            background: '#333', // Dark circular button
                                            color: '#ff4444',
                                            border: 'none',
                                            borderRadius: '50%',
                                            width: '32px',
                                            height: '32px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <StopCircle size={16} />
                                    </button>
                                ) : (
                                    <button
                                        onClick={handleSend}
                                        style={{
                                            background: '#333', // Dark circular button
                                            color: 'var(--text-primary)',
                                            border: 'none',
                                            borderRadius: '50%',
                                            width: '32px',
                                            height: '32px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            cursor: 'pointer',
                                            opacity: input.trim() || attachedImage ? 1 : 0.5
                                        }}
                                        disabled={!input.trim() && !attachedImage}
                                    >
                                        <Send size={16} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {/* AI Disclaimer - Only in intro mode */}
                {!hasStarted && (
                    <div style={{ textAlign: 'center', padding: '0.75rem 1rem', marginTop: '0.5rem' }}>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', opacity: 0.7 }}>
                            AI can make mistakes, double check all information.
                        </span>
                    </div>
                )}

                {/* Intro Spacer Bottom */}
                {!hasStarted && <div style={{ flex: 1.5 }} />}
            </div>



            {/* RIGHT PANEL: PREVIEW */}
            {
                hasStarted && (
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)', position: 'relative' }}>

                        {/* BLANK PREVIEW OVERLAY DURING GENERATION */}
                        {isStreaming && (
                            <div style={{
                                position: 'absolute',
                                top: 0,
                                left: 0,
                                right: 0,
                                bottom: 0,
                                backgroundColor: 'var(--bg-primary)',
                                zIndex: 50,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'var(--text-muted)'
                            }}>
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
                                    <div className="animate-spin" style={{ width: '24px', height: '24px', border: '2px solid var(--accent-primary)', borderTopColor: 'transparent', borderRadius: '50%' }}></div>
                                    <span style={{ fontSize: '0.9rem' }}>Generating application...</span>
                                </div>
                            </div>
                        )}

                        {/* Toolbar */}
                        <div style={{ height: '50px', borderBottom: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 1rem' }}>

                            {/* View Toggles - Only show allowed modes based on device */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <div style={{ display: 'flex', background: 'var(--bg-secondary)', padding: '2px', borderRadius: '6px', border: '1px solid var(--border-primary)' }}>
                                    {/* Desktop button - only show on desktop devices */}
                                    {allowedModes.includes('desktop') && (
                                        <button
                                            onClick={() => setPreviewMode('desktop')}
                                            style={{
                                                padding: '0.4rem',
                                                background: previewMode === 'desktop' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                                                border: 'none',
                                                borderRadius: '4px',
                                                color: previewMode === 'desktop' ? 'var(--text-primary)' : 'var(--text-muted)',
                                                cursor: 'pointer'
                                            }}
                                            title="Desktop View"
                                        >
                                            <Monitor size={16} />
                                        </button>
                                    )}
                                    {/* Tablet button - show on tablet and desktop */}
                                    {allowedModes.includes('tablet') && (
                                        <button
                                            onClick={() => setPreviewMode('tablet')}
                                            style={{
                                                padding: '0.4rem',
                                                background: previewMode === 'tablet' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                                                border: 'none',
                                                borderRadius: '4px',
                                                color: previewMode === 'tablet' ? 'var(--text-primary)' : 'var(--text-muted)',
                                                cursor: 'pointer'
                                            }}
                                            title="Tablet View"
                                        >
                                            <Tablet size={16} />
                                        </button>
                                    )}
                                    {/* Mobile button - always available */}
                                    <button
                                        onClick={() => setPreviewMode('mobile')}
                                        style={{
                                            padding: '0.4rem',
                                            background: previewMode === 'mobile' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                                            border: 'none',
                                            borderRadius: '4px',
                                            color: previewMode === 'mobile' ? 'var(--text-primary)' : 'var(--text-muted)',
                                            cursor: 'pointer'
                                        }}
                                        title="Mobile View"
                                    >
                                        <Smartphone size={16} />
                                    </button>
                                </div>
                                {previewMode === 'tablet' && (
                                    <button
                                        onClick={() => setTabletLandscape(!tabletLandscape)}
                                        style={{
                                            padding: '0.4rem',
                                            background: tabletLandscape ? 'rgba(255, 255, 255, 0.1)' : 'var(--bg-secondary)',
                                            border: '1px solid var(--border-primary)',
                                            borderRadius: '6px',
                                            color: tabletLandscape ? 'var(--text-primary)' : 'var(--text-muted)',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.25rem'
                                        }}
                                        title={tabletLandscape ? "Switch to Portrait" : "Switch to Landscape"}
                                    >
                                        <RotateCw size={14} />
                                        <span style={{ fontSize: '0.7rem' }}>{tabletLandscape ? 'Landscape' : 'Portrait'}</span>
                                    </button>
                                )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Status: <span style={{ color: status === 'LIVE' ? 'var(--accent-primary)' : 'var(--text-primary)' }}>{status}</span></span>
                                <SupabaseConnectionButton
                                    isConnected={!!project?.supabase_project_url}
                                    isPro={subscription?.plan === 'pro'}
                                    onConnect={() => setIsDatabaseModalOpen(true)}
                                />
                                <button
                                    className="btn btn-primary"
                                    style={{ fontSize: '0.75rem', padding: '0.4rem 0.8rem', opacity: status === 'DEPLOYING' ? 0.5 : 1 }}
                                    onClick={handleDeploy}
                                    disabled={status === 'DEPLOYING'}
                                >
                                    <Upload size={14} style={{ marginRight: '0.25rem' }} /> {status === 'DEPLOYING' ? 'Deploying...' : 'Deploy'}
                                </button>
                            </div>
                        </div>

                        {/* Preview Content */}
                        <div style={{
                            flex: 1,
                            overflow: previewMode === 'desktop' ? 'hidden' : 'auto',
                            background: '#1e1e1e',
                            display: 'flex',
                            justifyContent: 'center',
                            alignItems: previewMode === 'desktop' ? 'stretch' : 'flex-start',
                            paddingTop: previewMode === 'desktop' ? '0' : '2rem',
                            position: 'relative' // For Context Menu
                        }}>
                            {/* Viewport Overlay */}
                            <div style={{
                                position: 'absolute',
                                top: '50%',
                                left: '50%',
                                transform: 'translate(-50%, -50%)',
                                background: 'rgba(0, 0, 0, 0.75)',
                                color: 'white',
                                padding: '0.75rem 1.5rem',
                                borderRadius: '8px',
                                pointerEvents: 'none',
                                opacity: viewportOverlay.show ? 1 : 0,
                                transition: 'opacity 0.3s ease-in-out',
                                zIndex: 100,
                                backdropFilter: 'blur(4px)',
                                fontSize: '0.9rem',
                                fontWeight: '500',
                                letterSpacing: '0.02em',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
                            }}>
                                {viewportOverlay.text}
                            </div>

                            {/* Context Menu UI */}
                            {contextMenu && (
                                <div
                                    ref={contextMenuRef}
                                    style={{
                                        position: 'fixed',
                                        left: contextMenu.x + 400,
                                        top: contextMenu.y + 50,
                                        background: '#1e1e1e',
                                        border: '1px solid #333',
                                        borderRadius: '8px',
                                        boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
                                        zIndex: 1000,
                                        minWidth: '200px',
                                        padding: '0.5rem',
                                        color: '#E0E0E0'
                                    }}
                                >
                                    <div style={{
                                        padding: '0.5rem 0.75rem',
                                        borderBottom: '1px solid #333',
                                        fontSize: '0.75rem',
                                        fontWeight: 600,
                                        color: '#888',
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        marginBottom: '0.25rem'
                                    }}>
                                        <span>{contextMenu.target.tagName}</span>
                                        <button
                                            onClick={() => setContextMenu(null)}
                                            style={{ background: 'transparent', border: 'none', color: '#666', cursor: 'pointer', padding: '0' }}
                                        >
                                            <X size={14} />
                                        </button>
                                    </div>

                                    <button
                                        onClick={handleTargetElement}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.75rem',
                                            width: '100%',
                                            textAlign: 'left',
                                            padding: '0.5rem 0.75rem',
                                            background: 'transparent',
                                            border: 'none',
                                            color: '#E0E0E0',
                                            cursor: 'pointer',
                                            fontSize: '0.875rem',
                                            borderRadius: '4px',
                                            transition: 'background 0.2s'
                                        }}
                                        onMouseEnter={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
                                        onMouseLeave={(e) => e.target.style.background = 'transparent'}
                                    >
                                        <Crosshair size={16} />
                                        Target Element
                                    </button>

                                    {/* Fake Copy Actions */}
                                    {/* (In a real implementation we would implement logic, but for now just visual as per request) */}
                                    {/* Actually I should implement logic if easy, otherwise placeholder */}
                                    <button
                                        onClick={() => {
                                            navigator.clipboard.writeText(contextMenu.target.componentName || contextMenu.target.tagName);
                                            setContextMenu(null);
                                        }}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.75rem',
                                            width: '100%',
                                            textAlign: 'left',
                                            padding: '0.5rem 0.75rem',
                                            background: 'transparent',
                                            border: 'none',
                                            color: '#E0E0E0',
                                            cursor: 'pointer',
                                            fontSize: '0.875rem',
                                            borderRadius: '4px',
                                            transition: 'background 0.2s'
                                        }}
                                        onMouseEnter={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
                                        onMouseLeave={(e) => e.target.style.background = 'transparent'}
                                    >
                                        <Copy size={16} />
                                        Copy Class
                                    </button>

                                    <button
                                        onClick={() => {
                                            navigator.clipboard.writeText(contextMenu.target.text);
                                            setContextMenu(null);
                                        }}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.75rem',
                                            width: '100%',
                                            textAlign: 'left',
                                            padding: '0.5rem 0.75rem',
                                            background: 'transparent',
                                            border: 'none',
                                            color: '#E0E0E0',
                                            cursor: 'pointer',
                                            fontSize: '0.875rem',
                                            borderRadius: '4px',
                                            transition: 'background 0.2s'
                                        }}
                                        onMouseEnter={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
                                        onMouseLeave={(e) => e.target.style.background = 'transparent'}
                                    >
                                        <AlignLeft size={16} />
                                        Copy Text
                                    </button>

                                    {(contextMenu.target.isImage || contextMenu.target.tagName === 'IMG') && (
                                        <button
                                            onClick={handleReplaceImageClick}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.75rem',
                                                width: '100%',
                                                textAlign: 'left',
                                                padding: '0.5rem 0.75rem',
                                                background: 'transparent',
                                                border: 'none',
                                                color: '#E0E0E0',
                                                cursor: 'pointer',
                                                fontSize: '0.875rem',
                                                borderRadius: '4px',
                                                transition: 'background 0.2s'
                                            }}
                                            onMouseEnter={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
                                            onMouseLeave={(e) => e.target.style.background = 'transparent'}
                                        >
                                            <ImageIcon size={16} />
                                            Replace Image
                                        </button>
                                    )}

                                    {(contextMenu.target.isVideo || contextMenu.target.tagName === 'VIDEO') && (
                                        <button
                                            onClick={handleReplaceVideoClick}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.75rem',
                                                width: '100%',
                                                textAlign: 'left',
                                                padding: '0.5rem 0.75rem',
                                                background: 'transparent',
                                                border: 'none',
                                                color: '#E0E0E0',
                                                cursor: 'pointer',
                                                fontSize: '0.875rem',
                                                borderRadius: '4px',
                                                transition: 'background 0.2s'
                                            }}
                                            onMouseEnter={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
                                            onMouseLeave={(e) => e.target.style.background = 'transparent'}
                                        >
                                            <Play size={16} />
                                            Replace Video
                                        </button>
                                    )}

                                </div>
                            )}

                            {/* Hidden Input for Context Menu Upload */}
                            <input
                                type="file"
                                ref={hiddenFileInputRef}
                                style={{ display: 'none' }}
                                accept="image/png,image/jpeg,image/jpg,image/webp"
                                onChange={handleImageUpload}
                            />

                            {loadingFiles ? (
                                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <Loader className="animate-spin" color="var(--accent-primary)" />
                                </div>
                            ) : (
                                (() => {
                                    // 1. Normalize files to start with /
                                    const mappedFiles = files.reduce((acc, f) => {
                                        const key = f.path.startsWith('/') ? f.path : `/${f.path}`;
                                        acc[key] = f.content;
                                        return acc;
                                    }, {});

                                    // Inject Preview Tools
                                    mappedFiles['/src/preview-tools.js'] = getPreviewToolsCode(showTargetOutlines);

                                    // 2. Scaffolding Defaults
                                    // Check for App component in various locations
                                    const appPaths = ['/src/App.jsx', '/src/App.js', '/src/App.tsx', '/App.jsx', '/App.js', '/App.tsx'];
                                    const hasApp = appPaths.some(p => mappedFiles[p]) || Object.keys(mappedFiles).some(k => k.toLowerCase().includes('app.jsx') || k.toLowerCase().includes('app.js'));
                                    if (!hasApp) {
                                        mappedFiles['/src/App.jsx'] = `import React from 'react';\nexport default function App() {\n  return (\n    <div style={{ \n      height: '100vh', \n      width: '100vw', \n      display: 'flex', \n      alignItems: 'center', \n      justifyContent: 'center', \n      backgroundColor: '#2D2D2D', \n      color: '#888', \n      fontFamily: 'sans-serif' \n    }}>\n      <h1>Waiting for user...</h1>\n    </div>\n  );\n}`;
                                    }
                                    if (!mappedFiles['/src/index.css']) {
                                        mappedFiles['/src/index.css'] = `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\nbody {\n  margin: 0;\n  font-family: system-ui, -apple-system, sans-serif;\n  background: #111;\n  color: #fff;\n}`;
                                    }

                                    // 3. Extract custom dependencies from package.json if present
                                    let customDependencies = {
                                        "tailwindcss": "^3.4.1",
                                        "postcss": "^8.4.35",
                                        "autoprefixer": "^10.4.17",
                                        "react": "^18.3.1",
                                        "react-dom": "^18.3.1"
                                    };
                                    if (mappedFiles['/package.json']) {
                                        try {
                                            const pkg = JSON.parse(mappedFiles['/package.json']);
                                            customDependencies = { ...customDependencies, ...(pkg.dependencies || {}) };
                                            // Remove package.json from files as Sandpack handles deps via customSetup
                                            delete mappedFiles['/package.json'];
                                        } catch (e) {
                                            console.error('Error parsing package.json:', e);
                                        }
                                    }

                                    // 4. Inject Tailwind Configs if missing
                                    if (!mappedFiles['/tailwind.config.js']) {
                                        mappedFiles['/tailwind.config.js'] = `module.exports = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}`;
                                    }

                                    if (!mappedFiles['/postcss.config.js']) {
                                        mappedFiles['/postcss.config.js'] = `module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}`;
                                    }

                                    // 5. Setup Entry Points for Vite
                                    // Ensure App.jsx is at /src/App.jsx for proper import
                                    if (mappedFiles['/App.jsx'] && !mappedFiles['/src/App.jsx']) {
                                        mappedFiles['/src/App.jsx'] = mappedFiles['/App.jsx'];
                                    }
                                    if (mappedFiles['/App.js'] && !mappedFiles['/src/App.js']) {
                                        mappedFiles['/src/App.jsx'] = mappedFiles['/App.js'];
                                    }

                                    const hasCss = !!mappedFiles['/src/index.css'] || !!mappedFiles['/index.css'];
                                    // Also ensure CSS is at correct path
                                    if (mappedFiles['/index.css'] && !mappedFiles['/src/index.css']) {
                                        mappedFiles['/src/index.css'] = mappedFiles['/index.css'];
                                    }

                                    const mainFile = `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
${hasCss ? 'import "./index.css";' : ''}
import "./preview-tools.js"; // Inject tools

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)`;

                                    const indexHtml = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Preview</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>`;

                                    const sandpackFiles = {
                                        ...mappedFiles,
                                        '/index.html': indexHtml,
                                        '/src/main.jsx': mainFile,
                                    };

                                    // Remove old entry points if they exist to avoid confusion
                                    delete sandpackFiles['/index.js'];
                                    delete sandpackFiles['/src/index.js'];



                                    // Force remount when previewKey changes to ensure fresh state
                                    // We use the `key` prop on SandpackProvider.
                                    // Also disable OpenInCodeSandbox to avoid "allow-presentation" and "Fullscreen" policy errors
                                    return (
                                        <div className={previewMode === 'desktop' ? 'sandpack-fullscreen' : ''} style={{ width: previewMode === 'desktop' ? '100%' : 'auto', height: previewMode === 'desktop' ? '100%' : 'auto', display: previewMode === 'desktop' ? 'flex' : 'block', flexDirection: 'column', minHeight: 0 }}>
                                            <SandpackProvider
                                                key={previewKey}
                                                template="vite-react"
                                                theme="dark"
                                                files={sandpackFiles}
                                                customSetup={{
                                                    dependencies: customDependencies
                                                }}
                                                options={{
                                                    visibleFiles: ['/src/App.jsx', '/src/index.css', '/src/components/Header.jsx'],
                                                    activeFile: '/src/App.jsx',
                                                    logLevel: 'info', // Allow more logs for error detection
                                                    externalResources: [], // Prevent external resource loading
                                                }}
                                            >
                                                <BundlerErrorListener
                                                    isStreaming={isStreaming}
                                                    autoLoopCount={autoLoopCount}
                                                    setAutoLoopCount={setAutoLoopCount}
                                                    triggerAutoFix={triggerAutoFix}
                                                    setMessages={setMessages}
                                                    autoFixStoppedRef={autoFixStoppedRef}
                                                    autoLoopTimeoutRef={autoLoopTimeoutRef}
                                                />
                                                <SandpackLayout style={{
                                                    flex: previewMode === 'desktop' ? 1 : 'none',
                                                    minHeight: previewMode === 'desktop' ? 0 : 'auto',
                                                    height: previewMode === 'desktop' ? '100%' : 'auto',
                                                    width: previewMode === 'desktop' ? '100%' : (previewMode === 'tablet' ? (tabletLandscape ? '1024px' : '768px') : '375px'),
                                                    aspectRatio: previewMode === 'desktop' ? 'auto' : (previewMode === 'tablet' ? (tabletLandscape ? '1024/768' : '768/1024') : '375/667'),
                                                    border: previewMode === 'desktop' ? 'none' : '1px solid #333',
                                                    borderRadius: previewMode === 'desktop' ? 0 : '12px',
                                                    overflow: 'hidden', // Ensure border radius clips content
                                                    margin: previewMode === 'desktop' ? '0' : '0 auto', // Center if not desktop
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                }}>
                                                    <SandpackPreview
                                                        style={{ height: '100%', flex: 1 }}
                                                        showOpenInCodeSandbox={false}
                                                        showRefreshButton={true}
                                                        showRestartButton={false}
                                                        showNavigator={false}
                                                        // Prevent some external connection attempts that cause console errors
                                                        actionsChildren={<></>}
                                                    />
                                                </SandpackLayout>
                                            </SandpackProvider>
                                        </div>
                                    );
                                })()
                            )}

                            {/* Preview Loading Overlay - Show during streaming OR multi-turn generation */}
                            {(isStreaming || isGeneratingFromPlan) && (
                                <div style={{
                                    position: 'absolute',
                                    top: 0,
                                    left: 0,
                                    right: 0,
                                    bottom: 0,
                                    background: 'rgba(0,0,0,0.85)',
                                    backdropFilter: 'blur(4px)',
                                    zIndex: 50,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: 'var(--accent-primary)',
                                    borderRadius: previewMode === 'desktop' ? 0 : '12px',
                                }}>
                                    <Loader className="animate-spin" size={32} />
                                    <span style={{
                                        marginTop: '1rem',
                                        fontWeight: 'bold',
                                        animation: 'pulse 2s infinite'
                                    }}>
                                        {isGeneratingFromPlan ? 'Building your app...' : 'Making changes...'}
                                    </span>
                                    <style>{`
                                @keyframes pulse {
                                    0%, 100% { opacity: 1; }
                                    50% { opacity: 0.5; }
                                }
                            `}</style>
                                </div>
                            )}
                        </div>
                        {/* Deployment Modal */}
                        <DeploymentModal
                            isOpen={isDeployModalOpen}
                            onClose={() => setIsDeployModalOpen(false)}
                            projectId={id}
                            files={files}
                            projectName={projectName}
                            supabaseConfig={project?.supabase_project_url ? {
                                projectUrl: project.supabase_project_url,
                                anonKey: project.supabase_anon_key
                            } : null}
                            project={project}
                            onProjectUpdate={(updates) => setProject(prev => ({ ...prev, ...updates }))}
                        />

                        {/* Database Connection Modal */}
                        <DatabaseConnectionModal
                            isOpen={isDatabaseModalOpen}
                            onClose={() => setIsDatabaseModalOpen(false)}
                            projectId={id}
                            project={project}
                            onConnectionSuccess={(data) => {
                                setProject(prev => ({
                                    ...prev,
                                    supabase_project_url: data.projectUrl,
                                    supabase_anon_key: data.anonKey,
                                    supabase_connected_at: new Date().toISOString()
                                }));
                                setIsDatabaseModalOpen(false);
                            }}
                            onDisconnect={() => {
                                setProject(prev => ({
                                    ...prev,
                                    supabase_project_url: null,
                                    supabase_anon_key: null,
                                    supabase_connected_at: null
                                }));
                            }}
                        />

                        {/* Generic Alert Replacement Modal */}
                        <Modal
                            isOpen={genericModal.isOpen}
                            onClose={() => setGenericModal({ ...genericModal, isOpen: false })}
                            title={genericModal.title}
                            footer={
                                <button
                                    onClick={() => setGenericModal({ ...genericModal, isOpen: false })}
                                    className="btn btn-primary"
                                >
                                    OK
                                </button>
                            }
                        >
                            <p>{genericModal.content}</p>
                        </Modal>

                        {/* Rollback Confirmation Modal */}
                        <Modal
                            isOpen={rollbackConfirm.isOpen}
                            onClose={() => setRollbackConfirm({ isOpen: false, msgIndex: null, targetMsg: null })}
                            title="Confirm Rollback"
                            footer={
                                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                                    <button
                                        onClick={() => setRollbackConfirm({ isOpen: false, msgIndex: null, targetMsg: null })}
                                        style={{
                                            padding: '0.5rem 1rem',
                                            background: 'transparent',
                                            border: '1px solid var(--border-primary)',
                                            color: 'var(--text-secondary)',
                                            borderRadius: '4px',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={confirmRollback}
                                        style={{
                                            padding: '0.5rem 1rem',
                                            background: '#ef4444',
                                            border: 'none',
                                            color: 'white',
                                            borderRadius: '4px',
                                            cursor: 'pointer',
                                            fontWeight: 500
                                        }}
                                    >
                                        Confirm Rollback
                                    </button>
                                </div>
                            }
                        >
                            <p style={{ marginBottom: '0.75rem' }}>
                                This will revert the project to this state and delete all messages after this point.
                            </p>
                            <p style={{ color: '#ef4444', fontSize: '0.875rem' }}>
                                This action is irreversible. Tokens used will not be refunded.
                            </p>
                        </Modal>

                        {/* Feedback Modal */}
                        <Modal
                            isOpen={feedbackModal.isOpen}
                            onClose={cancelFeedbackModal}
                            title="What went wrong?"
                            footer={
                                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                                    <button
                                        onClick={cancelFeedbackModal}
                                        style={{
                                            padding: '0.5rem 1rem',
                                            background: 'transparent',
                                            border: '1px solid var(--border-primary)',
                                            color: 'var(--text-secondary)',
                                            borderRadius: '4px',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={submitFeedbackFromModal}
                                        style={{
                                            padding: '0.5rem 1rem',
                                            background: 'var(--accent-primary)',
                                            border: 'none',
                                            color: 'white',
                                            borderRadius: '4px',
                                            cursor: 'pointer',
                                            fontWeight: 500
                                        }}
                                    >
                                        Submit Feedback
                                    </button>
                                </div>
                            }
                        >
                            <p style={{ marginBottom: '0.75rem', color: 'var(--text-secondary)' }}>
                                Help us improve by letting us know what went wrong with this response.
                            </p>
                            <textarea
                                value={feedbackModal.reason}
                                onChange={(e) => setFeedbackModal(prev => ({ ...prev, reason: e.target.value }))}
                                placeholder="Describe the issue... (optional)"
                                style={{
                                    width: '100%',
                                    minHeight: '100px',
                                    padding: '0.75rem',
                                    background: 'var(--bg-tertiary)',
                                    border: '1px solid var(--border-primary)',
                                    borderRadius: '6px',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.875rem',
                                    resize: 'vertical',
                                    fontFamily: 'inherit'
                                }}
                            />
                        </Modal>
                    </div>
                )
            }

            {/* Mobile/Tablet: Floating Chat Button - hidden when chat is open */}
            {isMobileOrTablet && hasStarted && !isChatOpen && (
                <FloatingChatButton
                    onClick={() => setIsChatOpen(true)}
                    unreadCount={unreadCount}
                    isStreaming={isStreaming}
                />
            )}

            {/* Mobile/Tablet: Chat Overlay */}
            {isMobileOrTablet && (
                <ChatOverlay
                    isOpen={isChatOpen}
                    onClose={() => setIsChatOpen(false)}
                    title={projectName ? `${projectName.charAt(0).toUpperCase()}${projectName.slice(1)} Chat` : 'Chat'}
                >
                    {/* Messages Area - Same rendering as desktop */}
                    <div
                        ref={isChatOpen ? chatContainerRef : null}
                        className="custom-scrollbar"
                        onScroll={handleChatScroll}
                        style={{
                            flex: 1,
                            minHeight: 0,
                            padding: '1rem',
                            overflowY: 'auto',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '1rem'
                        }}
                    >
                        {messages.map((msg, idx) => {
                            // Special rendering for Auto-Fix alerts
                            if (msg.type === 'auto_fix') {
                                return (
                                    <div key={idx} style={{
                                        alignSelf: 'center',
                                        width: '90%',
                                        padding: '0.5rem',
                                        border: '1px dashed #ff4444',
                                        background: 'rgba(255, 68, 68, 0.05)',
                                        borderRadius: '4px',
                                        fontSize: '0.75rem',
                                        color: '#ff6666',
                                        marginBottom: '0.5rem',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.5rem'
                                    }}>
                                        <AlertTriangle size={14} />
                                        <span>{msg.content}</span>
                                    </div>
                                );
                            }

                            // Special rendering for shimmer messages (auto-detect error)
                            if (msg.shimmer) {
                                return (
                                    <div key={idx} className="shimmer-text" style={{
                                        alignSelf: 'center',
                                        padding: '0.5rem 1rem',
                                        fontSize: '0.8rem',
                                        fontWeight: 500,
                                        color: 'var(--accent-primary)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.5rem'
                                    }}>
                                        <AlertCircle size={14} />
                                        <span>{msg.content}</span>
                                    </div>
                                );
                            }

                            const isLast = idx === messages.length - 1;
                            const showFeedback = msg.role === 'assistant' && !isStreaming && isLast;

                            return (
                                <div key={idx} style={{
                                    alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                    maxWidth: '85%',
                                    padding: '1rem',
                                    background: msg.role === 'user' ? 'rgba(119, 123, 214, 0.15)' : 'var(--bg-tertiary)',
                                    border: `1px solid ${msg.role === 'user' ? 'rgba(119, 123, 214, 0.3)' : 'var(--border-primary)'}`,
                                    fontSize: '0.875rem',
                                    position: 'relative',
                                    borderRadius: '12px'
                                }}>
                                    <p style={{ marginBottom: '0.25rem', fontSize: '0.7rem', textTransform: 'uppercase', color: '#ffffff', display: 'flex', justifyContent: 'space-between' }}>
                                        <span>{msg.role}</span>
                                        {msg.role === 'user' && msg.snapshot && (
                                            <button
                                                onClick={() => handleUndo(idx)}
                                                style={{
                                                    background: 'rgba(255, 255, 255, 0.1)',
                                                    border: '1px solid rgba(255,255,255,0.2)',
                                                    borderRadius: '4px',
                                                    cursor: 'pointer',
                                                    color: '#fff',
                                                    fontSize: '0.7rem',
                                                    padding: '2px 8px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '4px'
                                                }}
                                            >
                                                <Undo size={12} /> Rollback
                                            </button>
                                        )}
                                    </p>
                                    {formatMessage(msg.content)}

                                    {/* Error / Continue UI */}
                                    {msg.error && (
                                        <div style={{
                                            marginTop: '0.75rem',
                                            padding: '0.75rem',
                                            background: 'rgba(255, 68, 68, 0.1)',
                                            border: '1px solid #ff4444',
                                            borderRadius: '8px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.5rem'
                                        }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#ff6666', fontSize: '0.8rem' }}>
                                                <AlertTriangle size={16} />
                                                <span>Generation interrupted</span>
                                            </div>
                                            <button
                                                onClick={handleContinue}
                                                style={{
                                                    alignSelf: 'flex-start',
                                                    background: '#ff4444',
                                                    color: 'white',
                                                    border: 'none',
                                                    padding: '0.4rem 0.8rem',
                                                    borderRadius: '4px',
                                                    fontSize: '0.8rem',
                                                    fontWeight: '500',
                                                    cursor: 'pointer',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '0.4rem'
                                                }}
                                            >
                                                <RotateCw size={14} /> Continue
                                            </button>
                                        </div>
                                    )}

                                    {showFeedback && (
                                        <div style={{ marginTop: '0.5rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                            <button
                                                onClick={() => handleFeedback(idx, 'up')}
                                                style={{
                                                    background: 'transparent', border: 'none', cursor: 'pointer',
                                                    color: feedbackStatus[idx] === 'up' ? 'var(--accent-primary)' : 'var(--text-muted)',
                                                    opacity: feedbackStatus[idx] && feedbackStatus[idx] !== 'up' ? 0.3 : 1
                                                }}
                                                title="Good response"
                                            >
                                                <ThumbsUp size={14} />
                                            </button>
                                            <button
                                                onClick={() => handleFeedback(idx, 'down')}
                                                style={{
                                                    background: 'transparent', border: 'none', cursor: 'pointer',
                                                    color: feedbackStatus[idx] === 'down' ? '#ff4444' : 'var(--text-muted)',
                                                    opacity: feedbackStatus[idx] && feedbackStatus[idx] !== 'down' ? 0.3 : 1
                                                }}
                                                title="Bad response"
                                            >
                                                <ThumbsDown size={14} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}

                        {/* Package Documentation Lookup Shimmer (API First Strategy) - Mobile */}
                        {packageLookupState && (
                            <div className="package-lookup-shimmer" style={{
                                alignSelf: 'flex-start',
                                maxWidth: '85%'
                            }}>
                                <Loader size={14} className="loader-icon" />
                                <span>Looking up <strong>{packageLookupState.packageName}</strong> documentation</span>
                                <span className="thinking-ellipsis"></span>
                            </div>
                        )}

                        <div ref={messagesEndRef} />
                    </div>

                    {/* Input Area */}
                    <div style={{
                        padding: '1rem',
                        borderTop: '1px solid var(--border-primary)',
                        flexShrink: 0
                    }}>
                        {attachedImage && (
                            <div style={{
                                marginBottom: '0.5rem',
                                padding: '0.5rem',
                                background: 'var(--bg-tertiary)',
                                borderRadius: '8px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem'
                            }}>
                                <img src={attachedImage.base64} alt="preview" style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '4px' }} />
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{attachedImage.name}</span>
                                <button onClick={() => setAttachedImage(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.25rem' }}>✕</button>
                            </div>
                        )}

                        <div style={{
                            display: 'flex',
                            flexDirection: 'column',
                            background: '#1a1a1a',
                            border: '1px solid var(--border-primary)',
                            borderRadius: '12px',
                            padding: '0.75rem',
                            gap: '0.5rem'
                        }}>
                            <textarea
                                className="input"
                                placeholder={isStreaming ? "Generating..." : "What would you like to build?"}
                                value={input}
                                onChange={(e) => {
                                    setInput(e.target.value);
                                    e.target.style.height = 'auto';
                                    e.target.style.height = `${Math.min(e.target.scrollHeight, 150)}px`;
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        if (!isStreaming) handleSend();
                                    }
                                }}
                                disabled={isStreaming}
                                rows={1}
                                style={{
                                    width: '100%',
                                    opacity: isStreaming ? 0.5 : 1,
                                    resize: 'none',
                                    padding: '0 0.5rem',
                                    lineHeight: '1.5',
                                    background: 'transparent',
                                    border: 'none',
                                    outline: 'none',
                                    minHeight: '24px',
                                    maxHeight: '150px',
                                    color: 'var(--text-primary)',
                                    fontSize: '16px'
                                }}
                            />

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <label style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: '0.5rem',
                                    color: 'var(--text-muted)',
                                    cursor: 'pointer',
                                    borderRadius: '6px'
                                }}>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file && file.type.startsWith('image/')) {
                                                const reader = new FileReader();
                                                reader.onload = (ev) => {
                                                    setAttachedImage({
                                                        base64: ev.target.result,
                                                        name: file.name,
                                                        type: file.type,
                                                        size: file.size
                                                    });
                                                };
                                                reader.readAsDataURL(file);
                                            }
                                            e.target.value = '';
                                        }}
                                        style={{ display: 'none' }}
                                    />
                                    <ImageIcon size={20} />
                                </label>

                                {(isStreaming || isGeneratingFromPlan) ? (
                                    <button
                                        onClick={handleStop}
                                        style={{
                                            background: '#333',
                                            color: '#ff4444',
                                            border: 'none',
                                            borderRadius: '50%',
                                            width: '36px',
                                            height: '36px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <StopCircle size={18} />
                                    </button>
                                ) : (
                                    <button
                                        onClick={handleSend}
                                        style={{
                                            background: '#333',
                                            color: 'var(--text-primary)',
                                            border: 'none',
                                            borderRadius: '50%',
                                            width: '36px',
                                            height: '36px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            cursor: 'pointer',
                                            opacity: input.trim() || attachedImage ? 1 : 0.5
                                        }}
                                        disabled={!input.trim() && !attachedImage}
                                    >
                                        <Send size={18} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </ChatOverlay>
            )}
        </div >
    );
}

export default Editor;


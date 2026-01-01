
import React, { useState, useEffect, useRef } from 'react';
import { Send, Play, RotateCcw, RotateCw, Upload, Download, Loader, Monitor, Tablet, Smartphone, AlertTriangle, StopCircle, Undo } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';
import { SandpackProvider, SandpackLayout, SandpackPreview } from "@codesandbox/sandpack-react";
import { scanForInjection, getWarningMessage } from '../lib/promptInjectionScanner';
import { CollapsibleCodeBlock } from '../components/CollapsibleCodeBlock';
import { useTokenUsage } from '../hooks/useTokenUsage';
import { DeploymentModal } from '../components/DeploymentModal';

// INJECTED SCRIPT FOR PREVIEW INTERACTIVITY
const PREVIEW_TOOLS_CODE = `
(function() {
    console.log('[PreviewTools] Initializing...');

    // [AGENT_CAPABILITIES] Error Capturing
    const originalError = console.error;
    console.error = function(...args) {
        originalError.apply(console, args);
        // Debounce or filter? For now send all.
        window.parent.postMessage({
            type: 'PREVIEW_ERROR',
            message: args.map(a => a ? a.toString() : '').join(' ')
        }, '*');
    };

    window.onerror = function(msg, url, line, col, error) {
        window.parent.postMessage({
            type: 'PREVIEW_ERROR',
            message: msg
        }, '*');
    };

    // Helper to find React Component name (best effort)
    function getComponentName(element) {
        // React internal fiber key usually starts with __reactFiber
        const key = Object.keys(element).find(k => k.startsWith('__reactFiber'));
        if (key && element[key]) {
            const fiber = element[key];
            if (fiber.type && typeof fiber.type === 'function') {
                return fiber.type.name;
            }
            if (fiber.type && typeof fiber.type === 'string') {
                return fiber.type;
            }
        }
        return element.tagName.toLowerCase();
    }

    document.addEventListener('contextmenu', (e) => {
        // We want to control the right click
        e.preventDefault();
        
        const target = e.target;
        const rect = target.getBoundingClientRect();
        
        // Gather info
        const info = {
            type: 'PREVIEW_CONTEXT_MENU',
            x: e.clientX,
            y: e.clientY,
            tagName: target.tagName,
            src: target.src || target.currentSrc,
            text: target.innerText?.slice(0, 50),
            html: target.outerHTML,
            componentName: getComponentName(target),
            isImage: target.tagName === 'IMG' || (target.style && target.style.backgroundImage),
            isVideo: target.tagName === 'VIDEO',
        };

        // Send to parent
        // We are in an iframe, so window.parent is the Editor app
        window.parent.postMessage(info, '*');
    });

    // Listen for highlights from parent? (Optional advanced: highlighting)
})();
`;

export function Editor() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { session } = useAuth();

    const [status, setStatus] = useState('READY'); // READY, DEPLOYING, LIVE
    const [deployUrl, setDeployUrl] = useState('');
    const [isDeployModalOpen, setIsDeployModalOpen] = useState(false);
    const [isInputFocused, setIsInputFocused] = useState(false);
    const [previewMode, setPreviewMode] = useState('desktop'); // desktop, tablet, mobile
    const [tabletLandscape, setTabletLandscape] = useState(false); // tablet orientation

    // File State
    const [files, setFiles] = useState([]);
    const [loadingFiles, setLoadingFiles] = useState(true);

    // Chat State
    const [input, setInput] = useState('');
    const [messages, setMessages] = useState([
        { role: 'assistant', content: 'System initialized. Ready to build. describe your project requirements.' }
    ]);
    const [securityWarning, setSecurityWarning] = useState(null);
    const [isStreaming, setIsStreaming] = useState(false);
    const [fileOperations, setFileOperations] = useState({}); // { path: isNewFile }
    const [previewKey, setPreviewKey] = useState(0); // Force Sandpack reload

    // Token usage tracking
    const { recordUsage } = useTokenUsage();

    // Image support
    const [attachedImage, setAttachedImage] = useState(null);
    const [projectModel, setProjectModel] = useState('qwen.qwen3-next-80b-a3b');

    // Context Menu State
    const [contextMenu, setContextMenu] = useState(null);
    const contextMenuRef = useRef(null);
    const hiddenFileInputRef = useRef(null);
    const messagesEndRef = useRef(null);
    const [currentContextTokens, setCurrentContextTokens] = useState(0);
    const CONTEXT_LIMIT = 20000;
    const COMPACT_TARGET = 4096;

    const abortControllerRef = useRef(null);

    // [AGENT_CAPABILITIES] Auto-Loop State
    const [autoLoopCount, setAutoLoopCount] = useState(0);
    const MAX_AUTO_LOOPS = 3; // Reduced from 10 to prevent runaway loops
    const autoLoopTimeoutRef = useRef(null);
    const lastErrorRef = useRef(''); // Track last error to prevent duplicates

    // [TOOL USE] Tool activity tracking
    const [toolActivity, setToolActivity] = useState([]); // { tool, status, timestamp }

    // Fetch initial state
    useEffect(() => {
        async function loadProject() {
            if (!id) return;
            try {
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
                    setMessages(msgData.map(m => ({ role: m.role, content: m.content })));
                }

                setFiles(Object.values(latestFiles));

                // 3. Get Last Token Usage for Persistence
                const { data: usageData } = await supabase
                    .from('token_usage')
                    .select('input_tokens')
                    .eq('project_id', id)
                    .order('created_at', { ascending: false })
                    .limit(1)
                    .single();

                if (usageData) {
                    setCurrentContextTokens(usageData.input_tokens);
                }

            } catch (err) {
                console.error(err);
            } finally {
                setLoadingFiles(false);
            }
        }
        loadProject();
    }, [id]);

    // [TOOL USE] Refresh files from DB after tool execution
    const refreshFilesFromDB = async () => {
        try {
            const { data: fileData } = await supabase
                .from('project_files')
                .select('*')
                .eq('project_id', id)
                .order('version', { ascending: false });

            const latestFiles = {};
            if (fileData) {
                fileData.forEach(f => {
                    if (!latestFiles[f.path] || latestFiles[f.path].version < f.version) {
                        latestFiles[f.path] = f;
                    }
                });
            }
            setFiles(Object.values(latestFiles).map(f => ({ path: f.path, content: f.content, version: f.version })));
            setPreviewKey(prev => prev + 1);
        } catch (err) {
            console.error('Error refreshing files:', err);
        }
    };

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

        // Reset auto-loop counter to prevent further auto-fixes
        setAutoLoopCount(MAX_AUTO_LOOPS); // Set to max to block further auto-fixes

        setIsStreaming(false);
        setMessages(prev => [...prev, { role: 'system', content: 'Generation stopped by user.' }]);
    };

    const handleUndo = async (msgIndex) => {
        // Find the snapshot associated with this message (or the one before it)
        // We stored snapshot in the User message preceding the Assistant response?
        // Strategy: We want to revert TO the state at msgIndex.
        const targetMsg = messages[msgIndex];
        if (!targetMsg || !targetMsg.snapshot) {
            alert("No snapshot available for this state.");
            return;
        }

        if (window.confirm("Revert project to this state?")) {
            setFiles(targetMsg.snapshot);
            // Optionally truncate messages?
            setMessages(prev => prev.slice(0, msgIndex + 1));

            // Save to DB
            saveFilesToDB(targetMsg.snapshot);
        }
    };

    // Helper for Auto-Loop
    const triggerAutoFix = (text) => {
        handleSend(text, { type: 'auto_fix' });
    };

    const handleSend = async (overrideInput = null, options = {}) => {
        // CRITICAL: Block sending while already streaming (prevents runaway loops)
        if (isStreaming) {
            console.log("[Agent] Blocked send attempt while streaming");
            return;
        }

        const textToSend = typeof overrideInput === 'string' ? overrideInput : input;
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

        // Reset Auto-Loop on manual user interaction
        setAutoLoopCount(0);
        lastErrorRef.current = ''; // Clear last error so new errors can trigger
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
            setProjectModel(modelToUse);
        }

        // Build user message with optional image
        const isAutoFix = options?.type === 'auto_fix';
        const userMsg = {
            role: 'user',
            content: textToSend,
            snapshot: JSON.parse(JSON.stringify(files)), // Deep copy current files as snapshot
            ...(attachedImage && { image: attachedImage.base64 }),
            ...options // Mixin options like { type: 'auto_fix' }
        };

        // UI Update (Visual Only)
        // For auto-fix, show a subtle system message instead of the raw error
        if (isAutoFix) {
            setMessages(prev => [...prev, { role: 'system', content: 'Auto-fixing detected error...' }]);
        } else {
            setMessages(prev => [...prev, userMsg]);
        }
        setInput('');
        setAttachedImage(null); // Clear image after send

        // Create placeholder for assistant
        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        try {
            // Save User Message (don't save auto-fix system messages to DB)
            if (!isAutoFix) {
                await supabase.from('messages').insert({
                    project_id: id,
                    role: 'user',
                    content: textToSend
                });
            }

            if (!session?.access_token) {
                throw new Error('Not authenticated. Please log in again.');
            }

            abortControllerRef.current = new AbortController();

            // USE messagesToUse (which might be compacted) + userMsg
            // USE messagesToUse (which might be compacted) + userMsg
            const apiMessages = [...messagesToUse, userMsg];

            // FIX: STRICT PAYLOAD CONTROL
            // Calculate size and truncate if needed
            let payloadFiles = files
                .filter(f => !['.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.mp4', '.webm', '.mp3', '.pdf'].some(ext => f.path.toLowerCase().endsWith(ext)))
                .map(f => ({ path: f.path, content: f.content }));

            const MAX_PAYLOAD_SIZE = 5.5 * 1024 * 1024; // 5.5MB safety limit

            // Simple size estimation
            let payload = {
                messages: apiMessages,
                projectId: id,
                files: payloadFiles,
                model: modelToUse,
                image: attachedImage?.base64
            };

            let jsonString = JSON.stringify(payload);
            let sizeBytes = new TextEncoder().encode(jsonString).length;

            console.log(`[Agent] Initial Payload Size: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB`);

            if (sizeBytes > MAX_PAYLOAD_SIZE) {
                console.warn("[Agent] Payload exceeds limit. Truncating files...");
                // Sort by size (largest first) and remove until we fit
                // OR better: keep recent/relevant files? 
                // Simple strategy: Remove largest files first until we fit.

                // We restart with empty files and add back smallest first? 
                // Or remove largest.
                // Let's remove largest.
                payloadFiles.sort((a, b) => b.content.length - a.content.length);

                while (sizeBytes > MAX_PAYLOAD_SIZE && payloadFiles.length > 0) {
                    const removed = payloadFiles.shift(); // Remove largest
                    console.log(`[Agent] Dropped file from context: ${removed.path} (${(removed.content.length / 1024).toFixed(2)} KB)`);

                    // Re-calculate
                    payload.files = payloadFiles;
                    jsonString = JSON.stringify(payload);
                    sizeBytes = new TextEncoder().encode(jsonString).length;
                }
                console.log(`[Agent] Final Payload Size: ${(sizeBytes / 1024 / 1024).toFixed(2)} MB`);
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
                console.error('Chat API Error:', response.status, errorText);
                throw new Error(`AI Error (${response.status}): ${errorText}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let processedIndex = 0;

            // Start streaming state
            setIsStreaming(true);
            setFileOperations({});
            setToolActivity([]); // Reset tool activity

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                buffer += chunk;

                // Update Chat UI
                setMessages(prev => {
                    const newArr = [...prev];
                    const lastMsgIndex = newArr.length - 1;
                    // IMMUTABLE UPDATE: Create copy of the last message
                    const lastMsg = { ...newArr[lastMsgIndex] };
                    lastMsg.content += chunk;
                    newArr[lastMsgIndex] = lastMsg;
                    return newArr;
                });

                // Parse File Updates (Process only NEW content to avoid duplicate patches)
                const newContentToCheck = buffer.slice(processedIndex);
                const fileRegex = /\[(FILE|UPDATE):\s*(.*?)\]([\s\S]*?)\[END\]/g;
                let match;
                let lastMatchEnd = 0;

                while ((match = fileRegex.exec(newContentToCheck)) !== null) {
                    const [fullMatch, type, path, content] = match;
                    const cleanContent = content.trim();

                    // Update Local State
                    updateFile(path.trim(), cleanContent, type);

                    lastMatchEnd = match.index + fullMatch.length;
                }

                // [TOOL USE] Parse tool activity markers
                const toolCallRegex = /\[TOOL_CALL:(\w+)\]/g;
                const toolResultRegex = /\[TOOL_RESULT:(\w+):(success|error)\]([^\n]*)/g;

                let toolMatch;
                while ((toolMatch = toolCallRegex.exec(newContentToCheck)) !== null) {
                    const toolName = toolMatch[1];
                    setToolActivity(prev => {
                        // Avoid duplicates
                        if (prev.some(t => t.tool === toolName && t.status === 'calling')) return prev;
                        return [...prev, { tool: toolName, status: 'calling', timestamp: Date.now() }];
                    });
                }

                while ((toolMatch = toolResultRegex.exec(newContentToCheck)) !== null) {
                    const [, toolName, status, errorMsg] = toolMatch;
                    setToolActivity(prev => {
                        // Update the calling entry to result
                        const updated = prev.map(t =>
                            (t.tool === toolName && t.status === 'calling')
                                ? { ...t, status, error: errorMsg?.trim(), timestamp: Date.now() }
                                : t
                        );
                        return updated;
                    });
                }

                // Advance processed index so we don't re-process these blocks
                processedIndex += lastMatchEnd;
            }

            // End streaming state
            setIsStreaming(false);
            abortControllerRef.current = null;

            // [TOOL USE] Refresh files from DB if any tool was used (tools write directly to DB)
            // Check buffer instead of state since state might not be updated yet
            const hadToolCalls = buffer.includes('[TOOL_CALL:') || buffer.includes('[TOOL_RESULT:');
            if (hadToolCalls) {
                console.log('Tool calls detected, refreshing files from DB...');
                await refreshFilesFromDB();
            }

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

            // Final Save to DB (after stream completes, with clean buffer)
            // Remove token metadata and tool markers from buffer before saving to DB
            buffer = buffer.replace(/\n?\[TOKEN_META\].*?\[\/TOKEN_META\]/, '');
            buffer = buffer.replace(/\[TOOL_CALL:\w+\]\n?/g, '');
            buffer = buffer.replace(/\[TOOL_RESULT:\w+:(?:success|error)\][^\n]*\n?/g, '');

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

            // Note: Incomplete generation detection disabled - was causing false positives
            // Preview errors will still trigger auto-fix when needed

        } catch (err) {
            if (err.name === 'AbortError') {
                // User stopped manually, do nothing (handled in handleStop)
                return;
            }
            console.error(err);
            setIsStreaming(false);
            setMessages(prev => [...prev, { role: 'system', content: 'Error connecting to AI Agent. ' + err.message }]);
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

            // [AGENT_CAPABILITIES] Handle Preview Errors
            if (data && data.type === 'PREVIEW_ERROR') {
                const errorMessage = data.message || '';
                console.warn("[Agent Monitor] Captured Preview Error:", errorMessage);

                // CRITICAL: Do NOT trigger auto-fix while already streaming
                if (isStreaming) {
                    console.log("[Agent Monitor] Ignoring error during active streaming");
                    return;
                }

                // Don't trigger if already scheduled
                if (autoLoopTimeoutRef.current) return;

                // DEDUPLICATION: Don't trigger for the same error twice
                if (lastErrorRef.current === errorMessage) {
                    console.log("[Agent Monitor] Ignoring duplicate error");
                    return;
                }

                // Ignore common non-critical errors
                const ignoredErrors = [
                    'ResizeObserver loop',
                    'Script error',
                    'Loading chunk',
                    'dynamically imported module',
                    'Failed to fetch'
                ];
                if (ignoredErrors.some(e => errorMessage.includes(e))) {
                    console.log("[Agent Monitor] Ignoring non-critical error");
                    return;
                }

                setAutoLoopCount(prev => {
                    if (prev < MAX_AUTO_LOOPS) {
                        console.log(`[Agent Monitor] Triggering Auto-Fix (Attempt ${prev + 1}/${MAX_AUTO_LOOPS})`);
                        lastErrorRef.current = errorMessage; // Track this error

                        // Schedule the fix with delay to avoid transient errors
                        autoLoopTimeoutRef.current = setTimeout(() => {
                            autoLoopTimeoutRef.current = null;

                            // Double-check we're not streaming when timeout fires
                            if (abortControllerRef.current) {
                                console.log("[Agent Monitor] Skipping auto-fix, streaming in progress");
                                return;
                            }

                            const errorMsg = `Fix this error: "${errorMessage}"`;
                            triggerAutoFix(errorMsg);

                        }, 1000); // Reduced delay to 1s

                        return prev + 1;
                    } else {
                        console.warn("[Agent Monitor] Auto-Fix limit reached.");
                        setMessages(prev => [...prev, {
                            role: 'system',
                            content: `Auto-fix limit reached. Please fix manually: ${errorMessage}`
                        }]);
                        return prev;
                    }
                });
            }
        };

        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [isStreaming]); // Re-create handler when streaming state changes

    // ... (rest of code) ...

    const handleTargetElement = () => {
        if (!contextMenu?.target) return;
        const { tagName, html, componentName } = contextMenu.target;
        const snippet = `[Targeted Element: <${tagName}> ${componentName ? `(${componentName})` : ''}]\n\`\`\`html\n${html}\n\`\`\``;

        setInput(prev => prev ? prev + '\n' + snippet : snippet);
        setContextMenu(null);
    };

    const handleReplaceImageClick = () => {
        if (hiddenFileInputRef.current) {
            hiddenFileInputRef.current.click();
        }
    };

    const handleImageUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file || !contextMenu?.target) return;

        const reader = new FileReader();
        reader.onload = (ev) => {
            const base64 = ev.target.result;
            // updateFile(assetPath, base64); // Handled in replaceAttributeInCode now
            replaceAttributeInCode(contextMenu.target.src, base64);
            setContextMenu(null);
        };
        reader.readAsDataURL(file);
    };

    const handleReplaceVideoClick = () => {
        const newUrl = prompt("Enter video URL (mp4/webm):");
        if (newUrl && contextMenu?.target) {
            replaceAttributeInCode(contextMenu.target.src, newUrl);
            setContextMenu(null);
        }
    };

    const replaceAttributeInCode = (oldSrc, newSrc) => {
        const timestamp = Date.now();
        const assetName = contextMenu?.target?.isImage ? `image_${timestamp}.png` : `video_${timestamp}.mp4`;

        const prompt = contextMenu?.target?.isImage
            ? `I want to replace the image (src="${contextMenu.target.src}") with this new image. Please save it to /src/assets/${assetName} and update the code to import and use it.`
            : `I want to replace the video (src="${contextMenu.target.src}") with this link: "${newSrc}". Update the code.`;

        if (contextMenu?.target?.isImage) {
            const assetPath = `/src/assets/${assetName}`;
            updateFile(assetPath, newSrc);
        }

        setInput(prompt);
    };

    // Helper to detect if AI generation appears incomplete
    const detectIncompleteGeneration = (content, currentFiles) => {
        const issues = [];
        const openFileBlocks = (content.match(/\[(FILE|UPDATE):\s*[^\]]+\]/g) || []).length;
        const closedBlocks = (content.match(/\[END\]/g) || []).length;
        if (openFileBlocks > closedBlocks) issues.push('unclosed_file_block');

        const trimmedContent = content.trim();
        const abruptEndings = [
            /\{[\s]*$/, /\([\s]*$/, /\[[\s]*$/, /,[\s]*$/, /=>[\s]*$/, /return[\s]*$/, /const[\s]+\w+[\s]*=[\s]*$/, /function[\s]+\w+[\s]*\([^)]*\)[\s]*$/
        ];

        for (const pattern of abruptEndings) {
            if (pattern.test(trimmedContent)) {
                issues.push('abrupt_ending');
                break;
            }
        }

        if (content.includes('I need to continue') || content.includes('will continue in') || content.includes('...continuing')) {
            issues.push('explicit_continuation_needed');
        }

        return { isIncomplete: issues.length > 0, issues };
    };

    const applyPatch = (originalContent, patchContent) => {
        // Format: <<<< SEARCH ... ==== ... >>>>
        const searchRegex = /<<<< SEARCH\s*([\s\S]*?)\s*====\s*([\s\S]*?)\s*>>>>/g;
        let newContent = originalContent;
        let match;
        let success = true;
        let failureReason = null;

        searchRegex.lastIndex = 0;

        // Check if there are ANY matches first
        if (!patchContent.match(searchRegex)) {
            // If content has <<<< SEARCH but regex didn't match, maybe malformed?
            if (patchContent.includes('<<<< SEARCH')) {
                return { success: false, content: originalContent, reason: "Malformed SEARCH block" };
            }
            // No search blocks? check if it was supposed to be a patch.
            // If type was UPDATE, we expect search blocks.
            // But for now, if no blocks, we assume it's valid if empty? 
            // Logic below iterates.
        }

        while ((match = searchRegex.exec(patchContent)) !== null) {
            let [_, searchBlock, replaceBlock] = match;

            if (searchBlock.startsWith('\n')) searchBlock = searchBlock.substring(1);
            if (replaceBlock.startsWith('\n')) replaceBlock = replaceBlock.substring(1);
            if (searchBlock.endsWith('\n')) searchBlock = searchBlock.substring(0, searchBlock.length - 1);
            if (replaceBlock.endsWith('\n')) replaceBlock = replaceBlock.substring(0, replaceBlock.length - 1);

            if (newContent.includes(searchBlock)) {
                newContent = newContent.replace(searchBlock, replaceBlock);
            } else {
                console.warn("Patch failed: Search block not found.", { searchBlock });
                success = false;
                failureReason = `Search block not found: "${searchBlock.slice(0, 50)}..."`;
                break; // Stop patching if one fails
            }
        }

        return { success, content: newContent, reason: failureReason };
    };

    const updateFile = (path, content, type = 'FILE') => {
        setFiles(prev => {
            const idx = prev.findIndex(f => f.path === path);
            const isNewFile = idx < 0;

            // Track file operation for UI
            setFileOperations(ops => ({ ...ops, [path]: isNewFile }));

            // ARTIFACT CHECK: Check for leaked markers in valid content
            if (content.includes('<<<< SEARCH') && type === 'FILE') {
                // Trigger immediate Auto-Fix if not already handling error
                // We can't trigger auto-fix easily from inside setState updater.
                // We'll treat this as a "corrupted" update, keep old content?
                // Or we save it and let the preview error handler catch it?
                // Preview parsing might fail.
                console.error("Artifact detected in FILE update");
                // Use setTimeout to trigger side-effect outside render
                setTimeout(() => triggerAutoFix(`Error: You left '<<<< SEARCH' artifacts in ${path}. Please remove them.`), 500);
            }

            if (idx >= 0) {
                const newFiles = [...prev];
                let finalContent = content;
                if (type === 'UPDATE') {
                    const result = applyPatch(newFiles[idx].content, content);
                    if (!result.success) {
                        // Trigger Auto-fix for failed patch
                        console.error("Patch Failed:", result.reason);
                        setTimeout(() => triggerAutoFix(`Error: Patch failed for ${path}. ${result.reason}. Please rewrite the file or fix the search block.`), 500);
                        // Return previous state (don't apply broken patch)
                        return prev;
                    }
                    finalContent = result.content;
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
        } catch (e) { console.error(e); }
    };

    // Helper to format chat messages with collapsible code blocks
    const formatMessage = (content, msgIndex) => {
        const parts = [];
        let lastIndex = 0;
        // Regex for Thinking, File blocks, Token Meta, and Tool markers
        const mixedRegex = /(<thinking>([\s\S]*?)(?:<\/thinking>|$))|(\[(FILE|UPDATE):\s*(.*?)\]([\s\S]*?)(?:\[END\]|$))|(\[TOKEN_META\][\s\S]*?\[\/TOKEN_META\])|(\[TOOL_CALL:\w+\]\n?)|(\[TOOL_RESULT:\w+:(?:success|error)\][^\n]*\n?)/g;
        let match;

        while ((match = mixedRegex.exec(content)) !== null) {
            // Text before match
            if (match.index > lastIndex) {
                parts.push(<span key={`text-${lastIndex}`}>{content.substring(lastIndex, match.index)}</span>);
            }

            if (match[1]) {
                // THINKING BLOCK
                const thinkingContent = match[2];
                parts.push(
                    <div key={`think-${match.index}`} style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontStyle: 'italic', marginBottom: '0.5rem', borderLeft: '2px solid var(--text-muted)', paddingLeft: '0.5rem' }}>
                        <details open={isStreaming && !content.includes('</thinking>')}>
                            <summary style={{ cursor: 'pointer' }}>Thinking Process...</summary>
                            <p style={{ marginTop: '0.25rem', whiteSpace: 'pre-wrap' }}>{thinkingContent}</p>
                        </details>
                    </div>
                );
            } else if (match[3]) {
                // FILE/UPDATE BLOCK
                const type = match[4]; // FILE or UPDATE
                const path = match[5].trim();
                const code = match[6].trim();
                const isNewFile = fileOperations[path] ?? false;

                parts.push(
                    <CollapsibleCodeBlock
                        key={`file-${match.index}`}
                        path={path}
                        code={code}
                        isStreaming={isStreaming}
                        isNewFile={isNewFile}
                        type={type || 'FILE'}
                    />
                );
            } else if (match[7]) {
                // TOKEN_META BLOCK - Ignore/Hide
                // Do nothing
            } else if (match[8] || match[9]) {
                // TOOL_CALL or TOOL_RESULT markers - Hide from message display
                // (handled by toolActivity state indicator instead)
                // Do nothing
            }

            lastIndex = mixedRegex.lastIndex;
        }

        // Remaining text
        if (lastIndex < content.length) {
            parts.push(<span key={lastIndex}>{content.substring(lastIndex)}</span>);
        }

        return parts;
    };

    // Auto-scroll
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isStreaming]);

    return (
        <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>

            {/* LEFT PANEL: CHAT & FILES */}
            <div style={{
                width: '400px',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                borderRight: '1px solid var(--border-primary)',
                background: 'var(--bg-secondary)',
                overflow: 'hidden'
            }}>
                {/* Header */}
                <div style={{ padding: '1rem', borderBottom: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <button
                            className="btn"
                            style={{ padding: '0.25rem', marginRight: '0.5rem' }}
                            onClick={() => navigate('/')}
                            title="Back to Projects"
                        >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
                        </button>
                        <span style={{ fontSize: '0.875rem', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Agent Terminal</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                            className="btn"
                            style={{ padding: '0.5rem', borderColor: 'var(--border-primary)', color: 'var(--text-secondary)' }}
                            onClick={handleRepair}
                            title="Repair / Reset Project"
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path></svg>
                        </button>
                        <button className="btn" style={{ padding: '0.5rem' }}><RotateCcw size={14} /></button>
                    </div>
                </div>

                {/* Messages Area */}
                <div className="custom-scrollbar" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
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

                        return (
                            <div key={idx} style={{
                                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                maxWidth: '85%',
                                padding: '1rem',
                                background: msg.role === 'user' ? 'rgba(119, 123, 214, 0.15)' : 'var(--bg-tertiary)',
                                border: `1px solid ${msg.role === 'user' ? 'rgba(119, 123, 214, 0.3)' : 'var(--border-primary)'} `,
                                fontSize: '0.875rem'
                            }}>
                                <p style={{ marginBottom: '0.25rem', fontSize: '0.7rem', textTransform: 'uppercase', color: '#ffffff', display: 'flex', justifyContent: 'space-between' }}>
                                    <span>{msg.role}</span>
                                    {msg.role === 'user' && msg.snapshot && (
                                        <button
                                            onClick={() => handleUndo(idx)}
                                            title="Undo to this state"
                                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                                        >
                                            <Undo size={12} />
                                        </button>
                                    )}
                                </p>
                                {formatMessage(msg.content)}
                            </div>
                        )
                    })}

                    {/* [TOOL USE] Tool Activity Indicator */}
                    {isStreaming && toolActivity.length > 0 && (
                        <div style={{
                            padding: '0.75rem',
                            background: 'rgba(99, 102, 241, 0.1)',
                            border: '1px solid rgba(99, 102, 241, 0.3)',
                            borderRadius: '8px',
                            fontSize: '0.75rem',
                            color: 'var(--text-secondary)'
                        }}>
                            <div style={{ marginBottom: '0.5rem', fontWeight: '600', color: 'var(--text-primary)' }}>
                                🔧 Agent Tools
                            </div>
                            {toolActivity.map((activity, idx) => (
                                <div key={idx} style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    marginBottom: '0.25rem',
                                    paddingLeft: '0.5rem'
                                }}>
                                    {activity.status === 'calling' ? (
                                        <span style={{ color: '#6366f1' }}>⏳</span>
                                    ) : activity.status === 'success' ? (
                                        <span style={{ color: '#22c55e' }}>✓</span>
                                    ) : (
                                        <span style={{ color: '#ef4444' }}>✗</span>
                                    )}
                                    <span style={{ fontFamily: 'monospace' }}>{activity.tool}</span>
                                    {activity.status === 'calling' && (
                                        <span style={{ color: 'var(--text-muted)' }}>running...</span>
                                    )}
                                    {activity.error && (
                                        <span style={{ color: '#ef4444', fontSize: '0.7rem' }}>{activity.error}</span>
                                    )}
                                </div>
                            ))}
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
                    borderTop: '1px solid var(--border-primary)',
                    flexShrink: 0,
                    background: 'var(--bg-secondary)'
                }}>
                    {/* Image Preview (only when image attached) */}
                    {attachedImage && (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            padding: '0.5rem',
                            background: 'var(--bg-tertiary)',
                            marginBottom: '0.5rem',
                            border: '1px solid var(--border-primary)'
                        }}>
                            <img
                                src={attachedImage.base64}
                                alt="Preview"
                                style={{ width: '40px', height: '40px', objectFit: 'cover' }}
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

                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        {/* Image Upload Button */}
                        {!attachedImage && (
                            <label style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '0.5rem',
                                color: 'var(--text-muted)',
                                cursor: 'pointer'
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
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                                    <circle cx="8.5" cy="8.5" r="1.5" />
                                    <polyline points="21 15 16 10 5 21" />
                                </svg>
                            </label>
                        )}

                        <textarea
                            className="input custom-scrollbar"
                            placeholder={isStreaming ? "Generating..." : (attachedImage ? "Describe what you want to do with this image..." : "Enter instructions...")}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onFocus={() => setIsInputFocused(true)}
                            onBlur={() => setIsInputFocused(false)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey && !isStreaming) {
                                    e.preventDefault();
                                    handleSend();
                                }
                            }}
                            disabled={isStreaming}
                            style={{
                                flex: 1,
                                opacity: isStreaming ? 0.5 : 1,
                                height: isInputFocused ? '120px' : '40px',
                                minHeight: '40px',
                                maxHeight: '200px',
                                transition: 'height 0.2s ease',
                                resize: 'none',
                                padding: '0.6rem',
                                lineHeight: '1.4',
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-primary)',
                                borderRadius: '6px',
                                color: 'var(--text-primary)',
                                outline: 'none'
                            }}
                        />

                        {/* Token Usage Indicator */}
                        <div style={{ position: 'relative', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: '0.25rem' }} title={`Context Usage: ${currentContextTokens.toLocaleString()} / ${CONTEXT_LIMIT.toLocaleString()} tokens`}>
                            <svg viewBox="0 0 36 36" style={{ transform: 'rotate(-90deg)', width: '100%', height: '100%' }}>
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
                        </div>

                        {isStreaming ? (
                            <button className="btn btn-primary" onClick={handleStop} style={{ padding: '0 0.8rem', background: '#ff4444' }}>
                                <StopCircle size={18} />
                            </button>
                        ) : (
                            <button className="btn btn-primary" onClick={handleSend} style={{ padding: '0 0.8rem' }}>
                                <Send size={18} />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* RIGHT PANEL: PREVIEW */}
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

                    {/* View Toggles */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', background: 'var(--bg-secondary)', padding: '2px', borderRadius: '6px', border: '1px solid var(--border-primary)' }}>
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
                    {/* Context Menu UI */}
                    {contextMenu && (
                        <div
                            ref={contextMenuRef}
                            style={{
                                position: 'fixed', // Fixed to maintain position even if scrolled? Or Absolute? 
                                // Event coordinates (clientX/Y) are viewport relative, so Fixed is best.
                                // But since we are in an iframe message, we need to offset? 
                                // Wait, clientX/Y from iframe are relative to IFRAME viewport.
                                // We need to calculate position relative to the main window.
                                // SandpackPreview iframe is inside.
                                // The coordinates we get from postMessage are relative to the Iframe's viewport.
                                // We need to add the iframe's offset on the screen.
                                // Use `getBoundingClientRect` of the iframe container?
                                top: contextMenu.y + 60, // approximate offset for header?
                                // Actually, let's just center it or use a modal if coordinates are tricky.
                                // NO, users want right click menu at location.
                                // We need the iframe element to calculate offset.
                                // It's hard to get the iframe ref from Sandpack easily.
                                // Let's try to just use the coordinates + offset of the Preview Panel.
                                // We can assume the preview panel starts at some X,Y.
                                // But for now let's just use the coordinates passed. They are from the iframe.
                                // If iframe is top:0 left:0 relative to screen (fullscreen preview), it's fine.
                                // If preview is split screen, the iframe x is relative to iframe window.
                                // So we need to add the offset of the preview panel.
                                left: contextMenu.x + 400, // Width of Left Panel
                                top: contextMenu.y + 50, // Height of Header
                                background: 'var(--bg-secondary)',
                                border: '1px solid var(--border-primary)',
                                borderRadius: '8px',
                                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                                zIndex: 1000,
                                minWidth: '150px',
                                padding: '0.5rem 0'
                            }}
                        >
                            <div style={{ padding: '0.5rem 1rem', borderBottom: '1px solid var(--border-primary)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                {contextMenu.target.tagName}
                            </div>

                            <button
                                onClick={handleTargetElement}
                                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.5rem 1rem', background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '0.875rem' }}
                                className="hover:bg-gray-700"
                            >
                                🎯 Target Element
                            </button>

                            {(contextMenu.target.isImage || contextMenu.target.tagName === 'IMG') && (
                                <button
                                    onClick={handleReplaceImageClick}
                                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.5rem 1rem', background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '0.875rem' }}
                                    className="hover:bg-gray-700"
                                >
                                    🖼️ Replace Image
                                </button>
                            )}

                            {(contextMenu.target.isVideo || contextMenu.target.tagName === 'VIDEO') && (
                                <button
                                    onClick={handleReplaceVideoClick}
                                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.5rem 1rem', background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '0.875rem' }}
                                    className="hover:bg-gray-700"
                                >
                                    🎥 Replace Video
                                </button>
                            )}
                        </div>
                    )}

                    {/* Hidden Input for Context Menu Upload */}
                    <input
                        type="file"
                        ref={hiddenFileInputRef}
                        style={{ display: 'none' }}
                        accept="image/*"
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
                            mappedFiles['/src/preview-tools.js'] = PREVIEW_TOOLS_CODE;

                            // 2. Scaffolding Defaults
                            const hasApp = mappedFiles['/src/App.jsx'] || mappedFiles['/src/App.js'] || mappedFiles['/src/App.tsx'];
                            if (!hasApp) {
                                mappedFiles['/src/App.jsx'] = `import React from 'react';\nexport default function App() {\n  return (\n    <div style={{ \n      height: '100vh', \n      width: '100vw', \n      display: 'flex', \n      alignItems: 'center', \n      justifyContent: 'center', \n      backgroundColor: '#2D2D2D', \n      color: '#888', \n      fontFamily: 'sans-serif' \n    }}>\n      <h1>Waiting for user...</h1>\n    </div>\n  );\n}`;
                            }
                            if (!mappedFiles['/src/index.css']) {
                                mappedFiles['/src/index.css'] = `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\nbody {\n  margin: 0;\n  font-family: system-ui, -apple-system, sans-serif;\n  background: #111;\n  color: #fff;\n}`;
                            }

                            // 3. Extract custom dependencies from package.json if present
                            let customDependencies = {};
                            if (mappedFiles['/package.json']) {
                                try {
                                    const pkg = JSON.parse(mappedFiles['/package.json']);
                                    customDependencies = pkg.dependencies || {};
                                    // Remove package.json from files as Sandpack handles deps via customSetup
                                    delete mappedFiles['/package.json'];
                                } catch (e) {
                                    console.error('Error parsing package.json:', e);
                                }
                            }

                            const hasCss = !!mappedFiles['/src/index.css'];
                            const entryFile = `import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
${hasCss ? 'import "./src/index.css";' : ''}
import "./src/preview-tools.js"; // Inject tools
import App from "./src/App";

const root = createRoot(document.getElementById("root"));
root.render(
  <StrictMode>
    <App />
  </StrictMode>
);`;

                            const sandpackFiles = {
                                ...mappedFiles,
                                '/index.js': entryFile,
                            };

                            // Force remount when previewKey changes to ensure fresh state
                            // We use the `key` prop on SandpackProvider.
                            // Also disable OpenInCodeSandbox to avoid "allow-presentation" and "Fullscreen" policy errors
                            return (
                                <div className={previewMode === 'desktop' ? 'sandpack-fullscreen' : ''} style={{ width: previewMode === 'desktop' ? '100%' : 'auto', height: previewMode === 'desktop' ? '100%' : 'auto', display: previewMode === 'desktop' ? 'flex' : 'block', flexDirection: 'column', minHeight: 0 }}>
                                    <SandpackProvider
                                        key={previewKey}
                                        template="react"
                                        theme="dark"
                                        files={sandpackFiles}
                                        customSetup={{
                                            dependencies: customDependencies
                                        }}
                                        options={{
                                            visibleFiles: ['/src/App.jsx', '/src/index.css', '/src/components/Header.jsx'],
                                            activeFile: '/src/App.jsx',
                                        }}
                                    >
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
                                                showRestartButton={true}
                                                // Prevent some external connection attempts that cause console errors
                                                actionsChildren={<></>}
                                            />
                                        </SandpackLayout>
                                    </SandpackProvider>
                                </div>
                            );
                        })()
                    )}

                    {/* Preview Loading Overlay */}
                    {isStreaming && (
                        <div style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            right: 0,
                            bottom: 0,
                            background: 'rgba(0,0,0,0.7)',
                            backdropFilter: 'blur(2px)',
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
                                Making changes...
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
                />
            </div>
        </div>
    );
}

export default Editor;


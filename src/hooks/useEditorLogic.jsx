import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';
import { useTokenUsage } from './useTokenUsage';
import { useSubscription } from './useSubscription';
import { scanForInjection, getWarningMessage } from '../lib/promptInjectionScanner';
import { CollapsibleCodeBlock } from '../components/CollapsibleCodeBlock';
import { shouldUsePlanning, parsePlanContent } from '../lib/planning-utils';
import { ChevronRight, Loader, AlertTriangle, AlertCircle, Play, X, Layers, ChevronDown, Check, Undo, ThumbsUp, ThumbsDown, Crosshair } from 'lucide-react';

export function useEditorLogic(id, navigate) {
    const { session } = useAuth();

    // File State
    const [files, setFiles] = useState([]);
    const [loadingFiles, setLoadingFiles] = useState(true);
    const [projectName, setProjectName] = useState('');
    const [project, setProject] = useState(null);

    // Chat State
    const [input, setInput] = useState('');
    const [messages, setMessages] = useState([
        { role: 'assistant', content: 'System initialized. Ready to build. describe your project requirements.' }
    ]);
    const [securityWarning, setSecurityWarning] = useState(null);
    const [isStreaming, setIsStreaming] = useState(false);
    const [streamingStartTime, setStreamingStartTime] = useState(null);
    const [thinkingDuration, setThinkingDuration] = useState(0);
    const [isThinkingPhase, setIsThinkingPhase] = useState(false);
    const [fileOperations, setFileOperations] = useState({}); // { path: isNewFile }
    const [previewKey, setPreviewKey] = useState(0);
    const [consoleLogs, setConsoleLogs] = useState([]);

    // Image & Model State
    const [attachedImage, setAttachedImage] = useState(null);
    const [projectModel, setProjectModel] = useState('qwen.qwen3-next-80b-a3b');
    const [chatMode, setChatMode] = useState('planning');

    // Two-Phase Generation State
    const [pendingPlan, setPendingPlan] = useState(null);
    const [isGeneratingFromPlan, setIsGeneratingFromPlan] = useState(false);
    const isGeneratingFromPlanRef = useRef(false);
    const [expandedPlanFiles, setExpandedPlanFiles] = useState(false);

    // Context & Tool State
    const [currentContextTokens, setCurrentContextTokens] = useState(0);
    const [packageLookupState, setPackageLookupState] = useState(null);
    const [formattedMessages, setFormattedMessages] = useState([]);

    const [targetedElement, setTargetedElement] = useState(null);
    const [feedbackStatus, setFeedbackStatus] = useState({});

    // Refs
    const abortControllerRef = useRef(null);
    const autoLoopTimeoutRef = useRef(null);
    const autoFixStoppedRef = useRef(false);
    const lastErrorRef = useRef('');
    const patchFailureCountRef = useRef({});
    const packageDocsCache = useRef(new Map());

    // Constants
    const MAX_AUTO_LOOPS = 5;
    const MAX_LOG_LENGTH = 1000;
    const MAX_CONSOLE_LOGS = 20;
    const MAX_PAYLOAD_SIZE = 5.5 * 1024 * 1024;
    const CONTEXT_LIMIT = 128000;
    const [autoLoopCount, setAutoLoopCount] = useState(0);

    // Tracking
    const { recordUsage } = useTokenUsage();
    const { checkSubscription, usage, limits, loading: subscriptionLoading, canUseTokens } = useSubscription();
    // Helper accessor for subscription status (canUseTokens is a function)

    // Derived
    const hasStarted = messages.some(m => m.role === 'user');
    const { subscription } = useSubscription();
    const canViewCodeBlocks = subscription?.plan !== 'preview';
    const isAtTokenLimit = !subscriptionLoading && !canUseTokens();

    // Timer for thinking duration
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

    // Fetch Initial State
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
                        snapshot: m.snapshot,
                        created_at: m.created_at,
                        // Re-hydrate any special flags if saved (hidden, etc usually not saved)
                    })));
                }

                setFiles(Object.values(latestFiles));

                // 2.5 Load Project Config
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

                // 3. Get Last Token Usage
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

    const saveFilesToDB = async (filesToSave) => {
        const fileList = filesToSave || files;
        if (!fileList.length) return;

        const payload = fileList.map(f => ({
            project_id: id,
            path: f.path,
            content: f.content,
        }));

        try {
            const { error } = await supabase.from('project_files').upsert(
                payload.map(p => ({ ...p, version: 1 }))
                , { onConflict: 'project_id, path, version' });

            if (error) console.error('Auto-save error:', error);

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

    const applyPatch = (originalContent, patchContent, filePath = '') => {
        const searchRegex = /<<<< SEARCH\s*([\s\S]*?)\s*====\s*([\s\S]*?)\s*>>>>/g;

        let newContent = originalContent;
        let match;
        let patchesApplied = 0;
        let patchesFailed = 0;

        searchRegex.lastIndex = 0;

        while ((match = searchRegex.exec(patchContent)) !== null) {
            let [_, searchBlock, replaceBlock] = match;

            if (searchBlock.startsWith('\n')) searchBlock = searchBlock.substring(1);
            if (replaceBlock.startsWith('\n')) replaceBlock = replaceBlock.substring(1);
            if (searchBlock.endsWith('\n')) searchBlock = searchBlock.substring(0, searchBlock.length - 1);
            if (replaceBlock.endsWith('\n')) replaceBlock = replaceBlock.substring(0, replaceBlock.length - 1);

            let matched = false;

            // Strategy 1: Exact
            if (newContent.includes(searchBlock)) {
                newContent = newContent.replace(searchBlock, replaceBlock);
                matched = true;
            }

            // Strategy 2: Normalized WS
            if (!matched) {
                const normalizeWS = (s) => s.replace(/[ \t]+/g, ' ').replace(/\r\n/g, '\n');
                const normalizedSearch = normalizeWS(searchBlock);
                const normalizedContent = normalizeWS(newContent);

                if (normalizedContent.includes(normalizedSearch)) {
                    const lines = newContent.split('\n');
                    const searchLines = searchBlock.split('\n').map(l => l.trim());
                    for (let i = 0; i <= lines.length - searchLines.length; i++) {
                        const candidateLines = lines.slice(i, i + searchLines.length);
                        const candidateTrimmed = candidateLines.map(l => l.trim());
                        if (candidateTrimmed.every((l, idx) => l === searchLines[idx])) {
                            const originalIndent = lines[i].match(/^[\t ]*/)?.[0] || '';
                            const replaceLines = replaceBlock.split('\n');
                            const indentedReplace = replaceLines.map((l, idx) => {
                                if (idx === 0) return originalIndent + l.trimStart();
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

            // Strategy 3: Fuzzy
            if (!matched) {
                const searchLines = searchBlock.split('\n');
                const contentLines = newContent.split('\n');
                for (let i = 0; i <= contentLines.length - searchLines.length; i++) {
                    let matchScore = 0;
                    for (let j = 0; j < searchLines.length; j++) {
                        const searchLine = searchLines[j].trim();
                        const contentLine = contentLines[i + j].trim();
                        if (searchLine === contentLine) matchScore++;
                        else if (contentLine.includes(searchLine) || searchLine.includes(contentLine)) matchScore += 0.5;
                    }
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
                console.warn("Patch failed", {
                    searchBlockPreview: searchBlock.substring(0, 100),
                    fileLength: newContent.length
                });
            }
        }

        if (filePath) {
            if (patchesFailed > 0) {
                patchFailureCountRef.current[filePath] = (patchFailureCountRef.current[filePath] || 0) + patchesFailed;
            } else if (patchesApplied > 0) {
                patchFailureCountRef.current[filePath] = 0;
            }
        }

        return newContent;
    };

    const updateFile = (path, content, type = 'FILE') => {
        let sanitizedContent = content;
        if (sanitizedContent.startsWith('```')) {
            sanitizedContent = sanitizedContent.replace(/^```[a-zA-Z0-9]*\s*\n?/, '').replace(/\n?\s*```$/, '');
        }

        setFiles(prev => {
            const idx = prev.findIndex(f => f.path === path);
            const isNewFile = idx < 0;
            setFileOperations(ops => ({ ...ops, [path]: isNewFile }));

            if (idx >= 0) {
                const newFiles = [...prev];
                let finalContent = sanitizedContent;
                if (type === 'UPDATE') {
                    finalContent = applyPatch(newFiles[idx].content, sanitizedContent, path);
                }
                newFiles[idx] = { ...newFiles[idx], content: finalContent };
                return newFiles;
            } else {
                return [...prev, { path, content: sanitizedContent, version: 1 }];
            }
        });
    };

    const fetchPackageDocs = async (packageName) => {
        if (packageDocsCache.current.has(packageName)) {
            return packageDocsCache.current.get(packageName);
        }
        try {
            const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/package-docs`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({ packageName })
            });

            if (!response.ok) return { packageName, error: `Failed to fetch (${response.status})` };
            const docs = await response.json();
            packageDocsCache.current.set(packageName, docs);
            return docs;
        } catch (error) {
            return { packageName, error: error.message };
        }
    };

    const handlePackageDocsResult = async (docs, originalBuffer, textToSend, options = {}) => {
        const toolResultMarker = `[TOOL_RESULT:lookup_package_docs:${JSON.stringify({
            packageName: docs.packageName,
            version: docs.version,
            description: docs.description,
            readme: docs.readme?.substring(0, 3000) || '',
            peerDependencies: docs.peerDependencies || {},
            error: docs.error
        })}]`;

        const toolOutputMessage = `${toolResultMarker}`;
        const continuationMessage = `I have reviewed the documentation for ${docs.packageName}. Proceeding with implementation.`;

        await handleSend(toolOutputMessage, {
            ...options,
            role: 'system',
            type: 'tool_output',
            hidden: false,
            forceGenerate: false
        });

        await handleSend(continuationMessage, {
            ...options,
            hidden: true,
            forceGenerate: true,
            isToolContinuation: true
        });
    };

    // Auto-compact helper
    const performAutoCompact = async (currentMessages) => {
        const compactionPrompt = [
            ...currentMessages,
            {
                role: 'user',
                content: `Please provide a concise summary of our entire conversation so far, focusing on the key technical details, decisions, and current state of the project. Keep the summary under 4000 tokens. Do not include introductory text, just the summary.`
            }
        ];

        const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                messages: compactionPrompt,
                projectId: id,
                files: [],
                model: 'qwen.qwen3-next-80b-a3b'
            })
        });

        if (!response.ok) throw new Error("Compaction request failed");

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let summary = '';
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const chunk = decoder.decode(value, { stream: true });
            summary += chunk;
        }
        summary = summary.replace(/\n?\[TOKEN_META\].*?\[\/TOKEN_META\]/, '');
        return summary;
    };

    const detectIncompleteGeneration = (content, currentFiles) => {
        const issues = [];
        const openFileBlocks = (content.match(/\[(FILE|UPDATE):\s*[^\]]+\]/g) || []).length;
        const closedBlocks = (content.match(/\[END\]/g) || []).length;
        if (openFileBlocks > closedBlocks) issues.push('unclosed_file_block');

        const trimmedContent = content.trim();
        const abruptEndings = [
            /\{[\s]*$/, /\([\s]*$/, /\[[\s]*$/, /,[\s]*$/, /=>[\s]*$/, /return[\s]*$/, /const[\s]+\w+[\s]*=[\s]*$/, /function[\s]+\w+[\s]*\([^)]*\)[\s]*$/,
        ];
        for (const pattern of abruptEndings) {
            if (pattern.test(trimmedContent)) {
                issues.push('abrupt_ending');
                break;
            }
        }
        for (const file of currentFiles) {
            if (file.path.match(/\.(jsx?|tsx?|css)$/)) {
                const code = file.content;
                const openBraces = (code.match(/\{/g) || []).length;
                const closeBraces = (code.match(/\}/g) || []).length;
                if (openBraces > closeBraces) issues.push(`bracket_imbalance:${file.path}`);
            }
        }
        if (content.includes('I need to continue') || content.includes('will continue')) issues.push('explicit_continuation_needed');

        return { isIncomplete: issues.length > 0, issues };
    };

    const handleSend = async (overrideInput = null, options = {}) => {
        if (isStreaming) return;
        if (!canUseTokens()) {
            setMessages(prev => [...prev, {
                role: 'system',
                content: "You've reached your plan's token limit. Please upgrade your plan or wait for the next billing cycle to continue."
            }]);
            return;
        }

        let textToSend = typeof overrideInput === 'string' ? overrideInput : input;

        if (!overrideInput && targetedElement) {
            const contextBlock = `\n\n[Targeted Element: <${targetedElement.tagName}>]\n\`\`\`html\n${targetedElement.html}\n\`\`\``;
            textToSend += contextBlock;
        }

        if (!textToSend.trim() && !attachedImage) return;

        const inputScan = scanForInjection(textToSend);
        if (!inputScan.isClean) {
            const warning = getWarningMessage(inputScan.threats);
            setSecurityWarning(warning);
            setMessages(prev => [...prev, { role: 'system', content: `Security Warning: ${warning} Your message was blocked.` }]);
            return;
        }
        setSecurityWarning(null);

        // Auto-fix retry logic
        const keepTryingPhrases = ['keep trying', 'try again', 'continue fixing', 'keep going', 'yes', 'continue'];
        const isKeepTrying = keepTryingPhrases.some(phrase => textToSend.toLowerCase().trim() === phrase || textToSend.toLowerCase().includes(phrase));

        if (isKeepTrying) {
            const lastAutoFixPrompt = [...messages].reverse().find(m => m.isAutoFixPrompt);
            if (lastAutoFixPrompt && lastAutoFixPrompt.errorToFix) {
                setAutoLoopCount(0);
                lastErrorRef.current = '';
                autoFixStoppedRef.current = false;
                if (autoLoopTimeoutRef.current) clearTimeout(autoLoopTimeoutRef.current);
                setInput('');
                handleSend(`Continue fixing this error: "${lastAutoFixPrompt.errorToFix}". Try a different approach this time.`, { isAutoFix: true, shimmer: true });
                return;
            }
        }

        setAutoLoopCount(0);
        lastErrorRef.current = '';
        autoFixStoppedRef.current = false;
        if (autoLoopTimeoutRef.current) clearTimeout(autoLoopTimeoutRef.current);

        // Auto-Compaction
        let messagesToUse = [...messages];
        if (currentContextTokens > CONTEXT_LIMIT) {
            setMessages(prev => [...prev, { role: 'system', content: 'Context limit reached. Auto-compacting history...' }]);
            try {
                const summary = await performAutoCompact(messages);
                const newHistory = [{ role: 'assistant', content: `[Previous conversation summary]: ${summary}` }];
                messagesToUse = newHistory;
                setMessages(prev => [...newHistory, { role: 'system', content: 'Conversation compacted. Resuming...' }]);

                // Persist compaction
                await supabase.from('messages').delete().eq('project_id', id);
                await supabase.from('messages').insert({
                    project_id: id,
                    role: 'assistant',
                    content: `[Previous conversation summary]: ${summary}`
                });
                setCurrentContextTokens(500); // Reset approx
            } catch (err) {
                console.error("Compaction failed", err);
                setMessages(prev => [...prev, { role: 'system', content: 'Compaction failed. Continuing...' }]);
            }
        }

        // Model Switch
        let modelToUse = projectModel;
        if (attachedImage && projectModel !== 'qwen.qwen3-vl-235b-a22b') {
            modelToUse = 'qwen.qwen3-vl-235b-a22b';
            setProjectModel(modelToUse);
            const configContent = JSON.stringify({ model: modelToUse }, null, 2);
            updateFile('.project-config.json', configContent);
            supabase.from('project_files').upsert({
                project_id: id, path: '.project-config.json', content: configContent, version: 1
            }, { onConflict: 'project_id, path, version' }).then(({ error }) => error && console.error(error));
        }

        const isAutoFix = options?.type === 'auto_fix' || options?.isAutoFix;
        const isSilentContinuation = options?.isContinuation === true;
        const isHidden = options?.hidden === true;

        const userMsg = {
            role: options.role || 'user',
            content: textToSend,
            snapshot: JSON.parse(JSON.stringify(files)),
            ...(attachedImage && { image: attachedImage.base64 }),
            ...options
        };

        if (isSilentContinuation) {
            // do not show
        } else if (isAutoFix) {
            setMessages(prev => [...prev, { role: 'system', content: 'Auto-detected error, working on a fix...', shimmer: true }]);
        } else if (!isHidden) {
            setMessages(prev => [...prev, userMsg]);
        }

        if (isHidden) {
            // Still add to history for context
            setMessages(prev => [...prev, { role: 'user', content: textToSend, hidden: true }]);
        }

        setInput('');
        setAttachedImage(null);
        setTargetedElement(null);
        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        try {
            if (!isAutoFix && !isSilentContinuation && !isHidden) {
                await supabase.from('messages').insert({
                    project_id: id,
                    role: 'user',
                    content: textToSend,
                    snapshot: JSON.parse(JSON.stringify(files))
                });
            }

            if (!session?.access_token) throw new Error('Not authenticated.');

            abortControllerRef.current = new AbortController();

            const stripForAPI = (msg) => ({
                role: msg.role, content: msg.content,
                ...(msg.image && { image: msg.image }),
                ...(msg.hidden && { hidden: msg.hidden })
            });

            const apiMessages = [...messagesToUse.map(stripForAPI), stripForAPI(userMsg)];

            let payloadFiles = files
                .filter(f => !['.png', '.jpg', '.jpeg', '.gif', '.svg', '.mp4'].some(ext => f.path.toLowerCase().endsWith(ext)))
                .map(f => ({ path: f.path, content: f.content }));

            // Payload Truncation (same as Editor.jsx)
            let jsonString = JSON.stringify({ messages: [], files: payloadFiles }); // mock sizing
            let sizeBytes = new TextEncoder().encode(jsonString).length; // Rough
            // Actually, we should construct full payload first
            const isForceGenerate = options.forceGenerate === true;
            const isContinuation = options.isContinuation === true;
            const planToUse = isForceGenerate && options.plan ? options.plan : pendingPlan;
            const needsPlanning = shouldUsePlanning(textToSend, files);
            let currentPhase;
            if (isContinuation) currentPhase = 'continuation';
            else if (isForceGenerate || isGeneratingFromPlan) currentPhase = 'generate';
            else if (pendingPlan && chatMode === 'planning') currentPhase = 'plan_followup';
            else if (chatMode === 'planning' && needsPlanning) currentPhase = 'plan';
            else currentPhase = undefined;

            const planForPayload = (isForceGenerate || isGeneratingFromPlan) ? (planToUse?.rawPlan || planToUse) : (pendingPlan?.rawPlan || null);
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

            if (logsToSend) setConsoleLogs([]);

            jsonString = JSON.stringify(payload);
            sizeBytes = new TextEncoder().encode(jsonString).length;

            if (sizeBytes > MAX_PAYLOAD_SIZE) {
                payloadFiles.sort((a, b) => b.content.length - a.content.length);
                while (sizeBytes > MAX_PAYLOAD_SIZE && payloadFiles.length > 0) {
                    payloadFiles.shift();
                    payload.files = payloadFiles;
                    jsonString = JSON.stringify(payload);
                    sizeBytes = new TextEncoder().encode(jsonString).length;
                }
            }

            const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
                body: jsonString,
                signal: abortControllerRef.current.signal
            });

            if (!response.ok) {
                const errorText = await response.text();
                if (response.status === 403 && errorText.includes("Token limit")) {
                    setMessages(prev => [...prev, { role: 'system', content: "Token limit reached." }]);
                    setIsStreaming(false);
                    return;
                }
                throw new Error(`AI Error (${response.status}): ${errorText}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let processedIndex = 0;
            let processedToolIndex = 0;
            let thinkingEnded = false;

            setIsStreaming(true);
            setStreamingStartTime(Date.now());
            setThinkingDuration(0);
            setIsThinkingPhase(true);
            setFileOperations({});

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                const chunk = decoder.decode(value, { stream: true });
                buffer += chunk;

                if (!thinkingEnded && buffer.includes('</thinking>')) {
                    thinkingEnded = true;
                    setIsThinkingPhase(false);
                }

                setMessages(prev => {
                    const newArr = [...prev];
                    const lastMsgIndex = newArr.length - 1;
                    const lastMsg = { ...newArr[lastMsgIndex] };
                    let newContent = lastMsg.content + chunk;
                    newContent = newContent.replace(/\[TOOL_USE:lookup_package_docs:\{.*?\}\]/g, '');
                    newContent = newContent.replace(/\[TOOL_RESULT:[a-zA-Z0-9_]+:\{[\s\S]*?\}\]/g, '');
                    newContent = newContent.replace(/\[TOOL_USE:[a-zA-Z0-9_]+:[^\]]*\]/g, '');
                    lastMsg.content = newContent;
                    newArr[lastMsgIndex] = lastMsg;
                    return newArr;
                });

                // File Parsing
                const newContentToCheck = buffer.slice(processedIndex);
                const fileRegex = /\[(FILE|UPDATE):\s*(.*?)\]([\s\S]*?)(?:\[END\]|(?=\[(?:FILE|UPDATE):)|(?=(?:^|\n)\s*<progress>))/g;
                let match;
                let lastMatchEnd = 0;
                while ((match = fileRegex.exec(newContentToCheck)) !== null) {
                    const [fullMatch, type, path, content] = match;
                    updateFile(path.trim(), content.trim(), type);
                    lastMatchEnd = match.index + fullMatch.length;
                }
                processedIndex += lastMatchEnd;

                // Tool Parsing
                const newToolCheck = buffer.slice(processedToolIndex);
                const toolRegex = /\[TOOL_USE:([a-zA-Z0-9_]+):\s*(\{[\s\S]*?\})\]/g;
                let toolMatch;
                let lastToolMatchEnd = 0;
                while ((toolMatch = toolRegex.exec(newToolCheck)) !== null) {
                    const [fullMatch, toolName, inputStr] = toolMatch;
                    try {
                        const input = JSON.parse(inputStr);
                        if (toolName === 'lookup_package_docs' && input.packageName) {
                            setPackageLookupState({ packageName: input.packageName, startTime: Date.now() });
                            fetchPackageDocs(input.packageName).then(docs => {
                                setPackageLookupState(null);
                                handlePackageDocsResult(docs, buffer, textToSend, options);
                            });
                        }
                    } catch (e) { console.error('Tool error', e); }
                    lastToolMatchEnd = toolMatch.index + fullMatch.length;
                }
                processedToolIndex += lastToolMatchEnd;
            }

            setIsStreaming(false);
            abortControllerRef.current = null;

            // Token Meta Parsing
            // ... (Included in buffer cleanup)
            buffer = buffer.replace(/\n?\[TOKEN_META\].*?\[\/TOKEN_META\]/, '');

            // Plan Parsing
            const parsedPlan = parsePlanContent(buffer);
            if (parsedPlan && !isGeneratingFromPlanRef.current) {
                setPendingPlan({ ...parsedPlan, userMessage: textToSend });
            } else if (isGeneratingFromPlanRef.current) {
                const hasContinueSignal = buffer.includes('[CONTINUE]');
                if (hasContinueSignal) {
                    // Auto-continue
                    setTimeout(() => {
                        handleSend("CONTINUATION...", { forceGenerate: true, isContinuation: true, plan: pendingPlan || options.plan });
                    }, 100);
                } else {
                    setPendingPlan(null);
                    setIsGeneratingFromPlan(false);
                    isGeneratingFromPlanRef.current = false;
                }
            }

            setFiles(currentFiles => {
                saveFilesToDB(currentFiles);
                return currentFiles;
            });
            await supabase.from('messages').insert({ project_id: id, role: 'assistant', content: buffer });
            setPreviewKey(p => p + 1);

            // Recovery checks...
            const filesNeedingRecovery = Object.entries(patchFailureCountRef.current).filter(([, c]) => c >= 2).map(([p]) => p);
            if (filesNeedingRecovery.length > 0) {
                setMessages(prev => [...prev, { role: 'system', content: `⚠️ Patch issues with: ${filesNeedingRecovery.join(', ')}` }]);
                filesNeedingRecovery.forEach(p => patchFailureCountRef.current[p] = 0);
            }

        } catch (err) {
            if (err.name === 'AbortError') return;
            console.error(err);
            setIsStreaming(false);
            setMessages(prev => {
                const newArr = [...prev];
                const lastIdx = newArr.length - 1;
                if (lastIdx >= 0 && newArr[lastIdx].role === 'assistant') {
                    newArr[lastIdx] = { ...newArr[lastIdx], error: true, errorMessage: err.message };
                }
                return newArr;
            });
        }
    };

    const formatMessage = (content) => {
        const thinkingMatch = content.match(/<\s*thinking\s*>([\s\S]*?)(?:<\s*\/\s*thinking\s*>|$)/i);
        const thinking = thinkingMatch ? thinkingMatch[1].trim() : null;
        let cleanContent = content.replace(/<\s*thinking\s*>[\s\S]*?(?:<\s*\/\s*thinking\s*>|$)/i, '');

        const combinedRegex = /(\[(FILE|UPDATE):\s*(.*?)\]([\s\S]*?)(?:\[END\]|(?=\[(?:FILE|UPDATE):)|$))|(<progress>([\s\S]*?)(?:<\/progress>|$))|(\[PLAN\]([\s\S]*?)(?:\[\/PLAN\]|$))/g;
        const segments = [];
        let lastIndex = 0;
        let match;

        while ((match = combinedRegex.exec(cleanContent)) !== null) {
            const textBefore = cleanContent.slice(lastIndex, match.index).trim();
            if (textBefore) {
                const cleanText = textBefore.replace(/\[TOKEN_META\][\s\S]*?\[\/TOKEN_META\]/g, '').trim();
                if (cleanText) segments.push({ type: 'text', content: cleanText });
            }

            if (match[1]) {
                // FILE/UPDATE
                const blockType = match[2];
                const path = match[3].trim();
                const code = match[4].trim();
                const isBlockComplete = match[0].trim().endsWith('[END]');
                if (blockType === 'UPDATE') {
                    const patchRegex = /<<<< SEARCH\s*([\s\S]*?)\s*====\s*([\s\S]*?)\s*>>>>/g;
                    const changes = [];
                    let patchMatch;
                    while ((patchMatch = patchRegex.exec(code)) !== null) {
                        changes.push({ from: patchMatch[1].trim(), to: patchMatch[2].trim() });
                    }
                    segments.push({ type: 'file', blockType: 'UPDATE', path, changes, isNew: false, isComplete: isBlockComplete });
                } else {
                    segments.push({ type: 'file', blockType: 'FILE', path, code, isNew: fileOperations[path] ?? true, isComplete: isBlockComplete });
                }
            } else if (match[5]) {
                // Progress
                const progressRaw = match[6].trim();
                const progressSteps = progressRaw.split('\n').filter(l => l.trim().length > 0).map(l => {
                    const checkboxMatch = l.trim().match(/^(?:-|\d+\.|)\s*\[([ x])\]\s*(.+)/i);
                    return checkboxMatch ? { completed: checkboxMatch[1].toLowerCase() === 'x', text: checkboxMatch[2].trim() } : { completed: false, text: l.trim() };
                });
                if (progressSteps.length) segments.push({ type: 'progress', steps: progressSteps });
            } else if (match[7]) {
                // Plan
                const planRaw = match[8].trim();
                const parsedPlanData = parsePlanContent(`[PLAN]${planRaw}[/PLAN]`);
                if (parsedPlanData) segments.push({ type: 'plan', data: parsedPlanData });
            }
            lastIndex = match.index + match[0].length;
        }

        const remainingText = cleanContent.slice(lastIndex).trim();
        if (remainingText) {
            const cleanText = remainingText.replace(/\[TOKEN_META\][\s\S]*?\[\/TOKEN_META\]/g, '').trim();
            if (cleanText) segments.push({ type: 'text', content: cleanText });
        }

        const filteredSegments = segments.filter(seg => {
            if (seg.type === 'text') return seg.content.length > 0;
            if (seg.type === 'progress') return seg.steps.length > 0;
            return true;
        });

        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {thinking && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', borderLeft: '2px solid var(--border-primary)', paddingLeft: '0.5rem' }}>
                        <details>
                            <summary style={{ cursor: 'pointer', opacity: 0.8, userSelect: 'none', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <ChevronRight size={14} />
                                {isStreaming && !content.includes('</thinking>') ? (
                                    <>Thinking <Loader size={12} className="animate-spin" /> {thinkingDuration}s</>
                                ) : <span>Thought for {thinkingDuration}s</span>}
                            </summary>
                            <div style={{ marginTop: '0.25rem', fontSize: '0.75rem', opacity: 0.9, background: 'rgba(0,0,0,0.1)', padding: '0.5rem', borderRadius: '4px', maxHeight: '200px', overflowY: 'auto' }}>
                                <ReactMarkdown>{thinking}</ReactMarkdown>
                            </div>
                        </details>
                    </div>
                )}
                {filteredSegments.map((seg, i) => {
                    if (seg.type === 'text') return <div key={i} className="chat-markdown"><ReactMarkdown components={{
                        code: ({ inline, children, ...props }) => inline ? <code style={{ background: 'var(--bg-tertiary)', padding: '0.2em', borderRadius: '3px' }} {...props}>{children}</code> : <pre style={{ background: 'var(--bg-tertiary)', padding: '0.75rem', borderRadius: '4px' }}><code {...props}>{children}</code></pre>
                    }}>{seg.content}</ReactMarkdown></div>;
                    if (seg.type === 'progress') return <div key={i} style={{ background: 'var(--bg-tertiary)', padding: '0.75rem', border: '1px solid var(--border-primary)' }}>
                        <div style={{ marginBottom: '0.5rem' }}>PROGRESS {seg.steps.filter(s => s.completed).length}/{seg.steps.length}</div>
                        {seg.steps.map((s, j) => <div key={j} style={{ display: 'flex', gap: '0.5rem' }}>{s.completed ? '✓' : '○'} {s.text}</div>)}
                    </div>;
                    if (seg.type === 'plan') return <div key={i} style={{ background: 'var(--bg-tertiary)', padding: '0.75rem' }}>PLAN: {seg.data.fileCount} files</div>; // Simplified plan render for hook
                    if (seg.type === 'file') return <CollapsibleCodeBlock key={i} path={seg.path} changes={seg.changes} code={seg.code} isStreaming={isStreaming} isNewFile={seg.isNew} type={seg.blockType} isComplete={seg.isComplete} />;
                    return null;
                })}
            </div>
        );
    };

    return {
        // State
        files, setFiles, loadingFiles,
        projectName, setProjectName,
        project, setProject,
        messages, setMessages,
        input, setInput,
        securityWarning, setSecurityWarning,
        isStreaming, setIsStreaming,
        thinkingDuration,
        isThinkingPhase,
        previewKey, setPreviewKey,
        consoleLogs, setConsoleLogs,
        attachedImage, setAttachedImage,
        projectModel, setProjectModel,
        chatMode, setChatMode,
        pendingPlan, setPendingPlan,
        isGeneratingFromPlan, setIsGeneratingFromPlan,
        expandedPlanFiles, setExpandedPlanFiles,
        packageLookupState,
        targetedElement, setTargetedElement,
        feedbackStatus, setFeedbackStatus,
        autoLoopCount, setAutoLoopCount,

        // Refs (expose if needed, or refs wrapper functions)
        abortControllerRef,
        lastErrorRef,
        autoFixStoppedRef,
        autoLoopTimeoutRef,

        // Core Functions
        handleSend,
        detectIncompleteGeneration,
        applyPatch,
        updateFile,
        saveFilesToDB,
        formatMessage,

        // Context
        hasStarted,
        canViewCodeBlocks,
        currentContextTokens,
        isAtTokenLimit,
        usage,
        limits,
        subscriptionLoading
    };
}

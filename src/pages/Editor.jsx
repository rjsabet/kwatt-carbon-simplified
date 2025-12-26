
import React, { useState, useEffect, useRef } from 'react';
import { Send, Play, RotateCcw, RotateCw, Upload, Download, Loader, Monitor, Tablet, Smartphone, AlertTriangle } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';
import { SandpackProvider, SandpackLayout, SandpackPreview } from "@codesandbox/sandpack-react";
import { scanForInjection, getWarningMessage } from '../lib/promptInjectionScanner';
import { CollapsibleCodeBlock } from '../components/CollapsibleCodeBlock';
import { useTokenUsage } from '../hooks/useTokenUsage';

export function Editor() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { session } = useAuth();

    const [status, setStatus] = useState('READY'); // READY, DEPLOYING, LIVE
    const [deployUrl, setDeployUrl] = useState('');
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

    // Token usage tracking
    const { recordUsage } = useTokenUsage();

    // Image support
    const [attachedImage, setAttachedImage] = useState(null);
    const [projectModel, setProjectModel] = useState('qwen.qwen3-next-80b-a3b');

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
            } catch (err) {
                console.error(err);
            } finally {
                setLoadingFiles(false);
            }
        }
        loadProject();
    }, [id]);

    const handleDeploy = async () => {
        setStatus('DEPLOYING');
        setMessages(prev => [...prev, { role: 'system', content: 'Initiating Deployment Sequence...' }]);

        try {
            // Prepare files payload for the edge function
            // We strip metadata and just send path/content
            const payloadFiles = files.map(f => ({ path: f.path, content: f.content }));

            const { data, error } = await supabase.functions.invoke('deploy', {
                body: { projectId: id, files: payloadFiles }
            });

            if (error) throw error;

            setStatus('LIVE');
            setDeployUrl(data.cfUrl || data.s3Url);
            setMessages(prev => [...prev, {
                role: 'system',
                content: `Deployment Successful! Live at: ${data.cfUrl || data.s3Url}`
            }]);

        } catch (err) {
            console.error(err);
            setStatus('ERROR');
            setMessages(prev => [...prev, { role: 'system', content: `Deployment Failed: ${err.message}` }]);
        }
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



    const handleSend = async () => {
        if (!input.trim() && !attachedImage) return;

        // Security: Scan user input for prompt injection
        const inputScan = scanForInjection(input);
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

        // Determine model - switch to vision model if image attached
        let modelToUse = projectModel;
        if (attachedImage) {
            modelToUse = 'qwen.qwen3-vl-235b-a22b';
            // Persist model switch for this project
            setProjectModel(modelToUse);
        }

        // Build user message with optional image
        const userMsg = {
            role: 'user',
            content: input,
            ...(attachedImage && { image: attachedImage.base64 })
        };

        setMessages(prev => [...prev, userMsg]);
        setInput('');
        setAttachedImage(null); // Clear image after send

        // Create placeholder for assistant
        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        try {
            // Save User Message
            await supabase.from('messages').insert({
                project_id: id,
                role: 'user',
                content: input
            });

            if (!session?.access_token) {
                throw new Error('Not authenticated. Please log in again.');
            }

            const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({
                    messages: [...messages, userMsg],
                    projectId: id,
                    files: files.map(f => ({ path: f.path, content: f.content })),
                    model: modelToUse,
                    image: attachedImage?.base64
                })
            });

            if (!response.ok) {
                const errorText = await response.text();
                console.error('Chat API Error:', response.status, errorText);
                throw new Error(`AI Error (${response.status}): ${errorText}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            // Start streaming state
            setIsStreaming(true);
            setFileOperations({});

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                buffer += chunk;

                // Update Chat UI
                setMessages(prev => {
                    const newArr = [...prev];
                    const lastMsg = newArr[newArr.length - 1];
                    lastMsg.content += chunk;
                    return newArr;
                });

                // Parse File Updates (Basic Regex for Demo)
                // Pattern: [FILE: path] content [END]
                const fileRegex = /\[FILE:\s*(.*?)\]([\s\S]*?)\[END\]/g;
                let match;
                while ((match = fileRegex.exec(buffer)) !== null) {
                    const [fullMatch, path, content] = match;
                    const cleanContent = content.trim(); // clean leading/trailing newlines

                    // Update Local State
                    updateFile(path.trim(), cleanContent);

                    // Remove processed block from buffer to avoid re-processing
                    // (Note: This simple logic is flawed for streaming if [END] comes later,
                    // but generally works if chunks are large enough or we track indices.
                    // For this MVP, we just apply the latest match found in the whole buffer.)
                }
            }

            // End streaming state
            setIsStreaming(false);

            // Parse and record token usage
            const tokenMetaMatch = buffer.match(/\[TOKEN_META\](.*?)\[\/TOKEN_META\]/);
            if (tokenMetaMatch) {
                try {
                    const tokenData = JSON.parse(tokenMetaMatch[1]);
                    recordUsage(tokenData.input || 0, tokenData.output || 0, id, modelToUse);
                } catch (e) {
                    console.error('Error parsing token metadata:', e);
                }
                // Remove token metadata from buffer before saving
                buffer = buffer.replace(/\n?\[TOKEN_META\].*?\[\/TOKEN_META\]/, '');
            }

            // Final Save to DB (after stream completes)
            // In a real robust app, we'd save each file update as it comes or batch them.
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

        } catch (err) {
            console.error(err);
            setIsStreaming(false);
            setMessages(prev => [...prev, { role: 'system', content: 'Error connecting to AI Agent. ' + err.message }]);
        }
    };

    const updateFile = (path, content) => {
        setFiles(prev => {
            const idx = prev.findIndex(f => f.path === path);
            const isNewFile = idx < 0;

            // Track file operation for UI
            setFileOperations(ops => ({ ...ops, [path]: isNewFile }));

            if (idx >= 0) {
                const newFiles = [...prev];
                newFiles[idx] = { ...newFiles[idx], content };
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
        const fileRegex = /\[FILE:\s*(.*?)\]([\s\S]*?)\[END\]/g;
        let match;

        while ((match = fileRegex.exec(content)) !== null) {
            // Text before match
            if (match.index > lastIndex) {
                parts.push(<span key={`text-${lastIndex}`}>{content.substring(lastIndex, match.index)}</span>);
            }

            // Extract file info
            const path = match[1].trim();
            const code = match[2].trim();
            const isNewFile = fileOperations[path] ?? false;

            // Render CollapsibleCodeBlock
            parts.push(
                <CollapsibleCodeBlock
                    key={`file-${match.index}`}
                    path={path}
                    code={code}
                    isStreaming={isStreaming}
                    isNewFile={isNewFile}
                />
            );

            lastIndex = fileRegex.lastIndex;
        }

        // Remaining text
        if (lastIndex < content.length) {
            parts.push(<span key={lastIndex}>{content.substring(lastIndex)}</span>);
        }

        return parts;
    };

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
                <div style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {messages.map((msg, idx) => (
                        <div key={idx} style={{
                            alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                            maxWidth: '85%',
                            padding: '1rem',
                            background: msg.role === 'user' ? 'var(--accent-dim)' : 'var(--bg-tertiary)',
                            border: `1px solid ${msg.role === 'user' ? 'var(--accent-primary)' : 'var(--border-primary)'} `,
                            fontSize: '0.875rem'
                        }}>
                            <p style={{ marginBottom: '0.25rem', fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{msg.role}</p>
                            {formatMessage(msg.content)}
                        </div>
                    ))}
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

                        <input
                            className="input"
                            placeholder={attachedImage ? "Describe what you want to do with this image..." : "Enter instructions..."}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                            style={{ flex: 1 }}
                        />
                        <button className="btn btn-primary" onClick={handleSend} style={{ padding: '0 0.8rem' }}>
                            <Send size={18} />
                        </button>
                    </div>
                </div>
            </div>

            {/* RIGHT PANEL: PREVIEW */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
                {/* Toolbar */}
                <div style={{ height: '50px', borderBottom: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 1rem' }}>

                    {/* View Toggles */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', background: 'var(--bg-secondary)', padding: '2px', borderRadius: '6px', border: '1px solid var(--border-primary)' }}>
                            <button
                                onClick={() => setPreviewMode('desktop')}
                                style={{
                                    padding: '0.4rem',
                                    background: previewMode === 'desktop' ? 'var(--accent-dim)' : 'transparent',
                                    border: 'none',
                                    borderRadius: '4px',
                                    color: previewMode === 'desktop' ? 'var(--accent-primary)' : 'var(--text-muted)',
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
                                    background: previewMode === 'tablet' ? 'var(--accent-dim)' : 'transparent',
                                    border: 'none',
                                    borderRadius: '4px',
                                    color: previewMode === 'tablet' ? 'var(--accent-primary)' : 'var(--text-muted)',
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
                                    background: previewMode === 'mobile' ? 'var(--accent-dim)' : 'transparent',
                                    border: 'none',
                                    borderRadius: '4px',
                                    color: previewMode === 'mobile' ? 'var(--accent-primary)' : 'var(--text-muted)',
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
                                    background: tabletLandscape ? 'var(--accent-dim)' : 'var(--bg-secondary)',
                                    border: '1px solid var(--border-primary)',
                                    borderRadius: '6px',
                                    color: tabletLandscape ? 'var(--accent-primary)' : 'var(--text-muted)',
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
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Status: <span style={{ color: status === 'LIVE' ? 'var(--accent-primary)' : 'var(--text-primary)' }}>{status}</span></span>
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
                <div style={{ flex: 1, overflow: 'hidden', background: '#1e1e1e', display: 'flex', justifyContent: 'center', alignItems: previewMode === 'desktop' ? 'stretch' : 'flex-start', paddingTop: previewMode === 'desktop' ? '0' : '2rem' }}>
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

                            return (
                                <div className={previewMode === 'desktop' ? 'sandpack-fullscreen' : ''} style={{ width: previewMode === 'desktop' ? '100%' : 'auto', height: previewMode === 'desktop' ? '100%' : 'auto', display: previewMode === 'desktop' ? 'flex' : 'block', flexDirection: 'column', minHeight: 0 }}>
                                    <SandpackProvider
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
                                            overflow: 'hidden',
                                            boxShadow: previewMode !== 'desktop' ? '0 20px 50px rgba(0,0,0,0.5)' : 'none',
                                            transition: 'all 0.3s ease'
                                        }}>
                                            <SandpackPreview
                                                style={{ height: '100%', flex: 1, minHeight: 0 }}
                                                showOpenInCodeSandbox={false}
                                                showRefreshButton={true}
                                            />
                                        </SandpackLayout>
                                    </SandpackProvider>
                                </div>
                            );
                        })()
                    )}
                </div>
            </div>
        </div>
    );
}


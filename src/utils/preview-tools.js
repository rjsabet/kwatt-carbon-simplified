export const getPreviewToolsCode = (enabled) => `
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

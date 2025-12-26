import React, { useEffect, useRef } from 'react';
import Prism from 'prismjs';
import 'prismjs/themes/prism-tomorrow.css';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-markdown';

/**
 * Detect language from file extension
 */
export function detectLanguage(filePath) {
    if (!filePath) return 'javascript';
    const ext = filePath.split('.').pop()?.toLowerCase();
    const langMap = {
        'js': 'javascript',
        'jsx': 'jsx',
        'ts': 'typescript',
        'tsx': 'tsx',
        'css': 'css',
        'json': 'json',
        'html': 'html',
        'md': 'markdown'
    };
    return langMap[ext] || 'javascript';
}

/**
 * CodeHighlighter component using Prism.js
 */
export function CodeHighlighter({ code, language = 'jsx', maxHeight = '300px' }) {
    const codeRef = useRef(null);

    useEffect(() => {
        if (codeRef.current) {
            Prism.highlightElement(codeRef.current);
        }
    }, [code, language]);

    return (
        <pre style={{
            background: 'var(--bg-tertiary)',
            padding: '1rem',
            overflow: 'auto',
            margin: 0,
            maxHeight,
            fontSize: '0.8rem',
            lineHeight: '1.5'
        }}>
            <code ref={codeRef} className={`language-${language}`}>
                {code}
            </code>
        </pre>
    );
}

/**
 * Vite React Project Template
 *
 * Provides template files for a complete Vite React project
 * and utilities to merge user files with the template.
 */

// Vite configuration
const VITE_CONFIG = `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})
`;

// Package.json generator
const generatePackageJson = (projectName, customDependencies = {}) => {
  const safeName = (projectName || 'my-react-app')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return JSON.stringify({
    "name": safeName,
    "private": true,
    "version": "0.0.0",
    "type": "module",
    "scripts": {
      "dev": "vite",
      "build": "vite build",
      "lint": "eslint .",
      "preview": "vite preview"
    },
    "dependencies": {
      "react": "^18.3.1",
      "react-dom": "^18.3.1",
      ...customDependencies
    },
    "devDependencies": {
      "@vitejs/plugin-react": "^4.3.4",
      "vite": "^6.0.5"
    }
  }, null, 2);
};

// HTML template
const INDEX_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/vite.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`;

// Main entry point
const MAIN_JSX = `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
`;

// Vite SVG logo
const VITE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" aria-hidden="true" role="img" class="iconify iconify--logos" width="31.88" height="32" preserveAspectRatio="xMidYMid meet" viewBox="0 0 256 257"><defs><linearGradient id="IconifyId1813088fe1fbc01fb466" x1="-.828%" x2="57.636%" y1="7.652%" y2="78.411%"><stop offset="0%" stop-color="#41D1FF"></stop><stop offset="100%" stop-color="#BD34FE"></stop></linearGradient><linearGradient id="IconifyId1813088fe1fbc01fb467" x1="43.376%" x2="50.316%" y1="2.242%" y2="89.03%"><stop offset="0%" stop-color="#FFBD4F"></stop><stop offset="100%" stop-color="#FF980E"></stop></linearGradient></defs><path fill="url(#IconifyId1813088fe1fbc01fb466)" d="M255.153 37.938L134.897 252.976c-2.483 4.44-8.862 4.466-11.382.048L.875 37.958c-2.746-4.814 1.371-10.646 6.827-9.67l120.385 21.517a6.537 6.537 0 0 0 2.322-.004l117.867-21.483c5.438-.991 9.574 4.796 6.877 9.62Z"></path><path fill="url(#IconifyId1813088fe1fbc01fb467)" d="M185.432.063L96.44 17.501a3.268 3.268 0 0 0-2.634 3.014l-5.474 92.456a3.268 3.268 0 0 0 3.997 3.378l24.777-5.718c2.318-.535 4.413 1.507 3.936 3.838l-7.361 36.047c-.495 2.426 1.782 4.5 4.151 3.78l15.304-4.649c2.372-.72 4.652 1.36 4.15 3.788l-11.698 56.621c-.732 3.542 3.979 5.473 5.943 2.437l1.313-2.028l72.516-144.72c1.215-2.423-.88-5.186-3.54-4.672l-25.505 4.922c-2.396.462-4.435-1.77-3.759-4.114l16.646-57.705c.677-2.35-1.37-4.583-3.769-4.113Z"></path></svg>`;

// Supabase template files (only included when user has connected Supabase)
const SUPABASE_CONFIG_TOML = `[api]
enabled = true
port = 54321
schemas = ["public", "storage", "graphql_public"]

[db]
port = 54322

[studio]
enabled = true
port = 54323

[inbucket]
enabled = true
port = 54324

[storage]
enabled = true

[auth]
enabled = true
site_url = "http://localhost:5173"
`;

const generateSupabaseClient = (projectUrl, anonKey) => `import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '${projectUrl}'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '${anonKey}'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
`;

const generateEnvLocal = (projectUrl, anonKey) => `VITE_SUPABASE_URL=${projectUrl}
VITE_SUPABASE_ANON_KEY=${anonKey}
`;

/**
 * Merges user project files with the Vite template
 * @param {Array} userFiles - Array of { path, content } objects
 * @param {string} projectName - Name of the project
 * @param {Object} supabaseConfig - { projectUrl, anonKey } or null if not connected
 * @returns {Object} - Object with file paths as keys and content as values
 */
export function mergeWithTemplate(userFiles, projectName, supabaseConfig = null) {
  const result = {};

  // Extract custom dependencies from user's package.json if it exists
  let customDependencies = {};
  const userPackageJson = userFiles.find(f => f.path === '/package.json' || f.path === 'package.json');
  if (userPackageJson) {
    try {
      const pkg = JSON.parse(userPackageJson.content);
      customDependencies = pkg.dependencies || {};
      // Remove react/react-dom as we provide those in template
      delete customDependencies.react;
      delete customDependencies['react-dom'];
    } catch (e) {
      console.warn('Failed to parse user package.json:', e);
    }
  }

  // Add template files
  result['vite.config.js'] = VITE_CONFIG;
  result['package.json'] = generatePackageJson(projectName, customDependencies);
  result['index.html'] = INDEX_HTML;
  result['public/vite.svg'] = VITE_SVG;

  // Add main.jsx only if user doesn't have one
  const hasMainJsx = userFiles.some(f =>
    f.path === '/src/main.jsx' || f.path === 'src/main.jsx'
  );
  if (!hasMainJsx) {
    result['src/main.jsx'] = MAIN_JSX;
  }

  // Add user files (user files take precedence over template)
  userFiles.forEach(file => {
    // Normalize path - remove leading slash
    let path = file.path.startsWith('/') ? file.path.slice(1) : file.path;

    // Skip package.json as we generate our own with merged deps
    if (path === 'package.json') return;

    // Skip .project-config.json (internal use only)
    if (path === '.project-config.json') return;

    result[path] = file.content;
  });

  // Add Supabase files if connected
  if (supabaseConfig && supabaseConfig.projectUrl && supabaseConfig.anonKey) {
    result['supabase/config.toml'] = SUPABASE_CONFIG_TOML;
    result['supabase/migrations/.gitkeep'] = '';
    result['supabase/functions/.gitkeep'] = '';
    result['src/lib/supabase.js'] = generateSupabaseClient(
      supabaseConfig.projectUrl,
      supabaseConfig.anonKey
    );
    result['.env.local'] = generateEnvLocal(
      supabaseConfig.projectUrl,
      supabaseConfig.anonKey
    );
  }

  return result;
}

/**
 * Generates the Vite project template files for server-side builds
 * @param {string} projectName - Name of the project
 * @returns {Object} - Object with file paths as keys and content as values
 */
export function generateViteTemplate(projectName) {
  return {
    'vite.config.js': VITE_CONFIG,
    'package.json': generatePackageJson(projectName),
    'index.html': INDEX_HTML,
    'src/main.jsx': MAIN_JSX,
    'public/vite.svg': VITE_SVG
  };
}

export default {
  mergeWithTemplate,
  generateViteTemplate
};

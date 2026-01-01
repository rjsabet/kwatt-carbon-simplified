// Tool execution logic for AI agent
// Each tool operates against the project_files table via authenticated Supabase client

import { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
    ViewFileInput,
    WriteToFileInput,
    ReplaceFileContentInput,
    ListDirInput,
    GrepSearchInput,
    FindByNameInput
} from './tools.ts';

export interface ToolResult {
    success: boolean;
    result: any;
    error?: string;
}

// Validate file path to prevent directory traversal attacks
function validatePath(path: string): { valid: boolean; normalized: string; error?: string } {
    if (!path) {
        return { valid: false, normalized: '', error: 'Path is required' };
    }

    // Normalize path separators
    let normalized = path.replace(/\\/g, '/');

    // Ensure path starts with /
    if (!normalized.startsWith('/')) {
        normalized = '/' + normalized;
    }

    // Check for directory traversal
    if (normalized.includes('..')) {
        return { valid: false, normalized: '', error: 'Directory traversal not allowed' };
    }

    // Remove double slashes
    normalized = normalized.replace(/\/+/g, '/');

    return { valid: true, normalized };
}

// Simple glob pattern matching
function matchGlob(filePath: string, pattern: string, directory?: string): boolean {
    // If directory specified, check if file is within it
    if (directory) {
        const normalizedDir = directory.endsWith('/') ? directory : directory + '/';
        if (!filePath.startsWith(normalizedDir)) {
            return false;
        }
    }

    // Convert glob to regex
    const regexPattern = pattern
        .replace(/\./g, '\\.')           // Escape dots
        .replace(/\*\*/g, '§§§')         // Temp placeholder for **
        .replace(/\*/g, '[^/]*')         // * matches anything except /
        .replace(/§§§/g, '.*')           // ** matches anything including /
        .replace(/\?/g, '.');            // ? matches single char

    const regex = new RegExp(`^${regexPattern}$|/${regexPattern}$`);
    return regex.test(filePath) || regex.test(filePath.split('/').pop() || '');
}

// Helper to get latest version of each file
function getLatestVersionFiles(files: Array<{ path: string; content: string; version: number }>): Array<{ path: string; content: string }> {
    const latestByPath = new Map<string, { path: string; content: string; version: number }>();

    for (const file of files) {
        const existing = latestByPath.get(file.path);
        if (!existing || existing.version < file.version) {
            latestByPath.set(file.path, file);
        }
    }

    return Array.from(latestByPath.values()).map(f => ({ path: f.path, content: f.content }));
}

// =============================================================================
// TOOL IMPLEMENTATIONS
// =============================================================================

async function viewFile(
    supabase: SupabaseClient,
    projectId: string,
    input: ViewFileInput
): Promise<ToolResult> {
    const pathValidation = validatePath(input.path);
    if (!pathValidation.valid) {
        return { success: false, result: null, error: pathValidation.error };
    }

    const { data, error } = await supabase
        .from('project_files')
        .select('content, version')
        .eq('project_id', projectId)
        .eq('path', pathValidation.normalized)
        .order('version', { ascending: false })
        .limit(1)
        .single();

    if (error || !data) {
        return {
            success: false,
            result: null,
            error: `File not found: ${pathValidation.normalized}`
        };
    }

    let content = data.content;

    // Handle line range if specified
    if (input.startLine || input.endLine) {
        const lines = content.split('\n');
        const start = Math.max(0, (input.startLine || 1) - 1);
        const end = Math.min(lines.length, input.endLine || lines.length);
        content = lines.slice(start, end).map((line, idx) => `${start + idx + 1}: ${line}`).join('\n');
    }

    return {
        success: true,
        result: {
            path: pathValidation.normalized,
            content,
            totalLines: data.content.split('\n').length
        }
    };
}

async function writeToFile(
    supabase: SupabaseClient,
    projectId: string,
    input: WriteToFileInput
): Promise<ToolResult> {
    const pathValidation = validatePath(input.path);
    if (!pathValidation.valid) {
        return { success: false, result: null, error: pathValidation.error };
    }

    // Check content size limit (500KB max)
    if (input.content.length > 500 * 1024) {
        return {
            success: false,
            result: null,
            error: 'File content exceeds maximum size of 500KB'
        };
    }

    // Check if file exists to determine version
    const { data: existing } = await supabase
        .from('project_files')
        .select('version')
        .eq('project_id', projectId)
        .eq('path', pathValidation.normalized)
        .order('version', { ascending: false })
        .limit(1)
        .single();

    const newVersion = existing ? existing.version + 1 : 1;
    const action = existing ? 'updated' : 'created';

    const { error } = await supabase
        .from('project_files')
        .upsert({
            project_id: projectId,
            path: pathValidation.normalized,
            content: input.content,
            version: newVersion
        }, {
            onConflict: 'project_id, path, version'
        });

    if (error) {
        return { success: false, result: null, error: error.message };
    }

    return {
        success: true,
        result: {
            path: pathValidation.normalized,
            action,
            version: newVersion,
            description: input.description
        }
    };
}

async function replaceFileContent(
    supabase: SupabaseClient,
    projectId: string,
    input: ReplaceFileContentInput
): Promise<ToolResult> {
    const pathValidation = validatePath(input.path);
    if (!pathValidation.valid) {
        return { success: false, result: null, error: pathValidation.error };
    }

    // Get current file content
    const { data, error } = await supabase
        .from('project_files')
        .select('content, version')
        .eq('project_id', projectId)
        .eq('path', pathValidation.normalized)
        .order('version', { ascending: false })
        .limit(1)
        .single();

    if (error || !data) {
        return {
            success: false,
            result: null,
            error: `File not found: ${pathValidation.normalized}`
        };
    }

    // Check if search content exists
    if (!data.content.includes(input.searchContent)) {
        // Provide helpful error with context
        const preview = data.content.substring(0, 500);
        return {
            success: false,
            result: null,
            error: `Search content not found in ${pathValidation.normalized}. The content must match exactly, including whitespace. File preview:\n${preview}${data.content.length > 500 ? '\n...(truncated)' : ''}`
        };
    }

    // Perform replacement
    const newContent = data.content.replace(input.searchContent, input.replacementContent);

    // Save new version
    const { error: saveError } = await supabase
        .from('project_files')
        .upsert({
            project_id: projectId,
            path: pathValidation.normalized,
            content: newContent,
            version: data.version + 1
        }, {
            onConflict: 'project_id, path, version'
        });

    if (saveError) {
        return { success: false, result: null, error: saveError.message };
    }

    return {
        success: true,
        result: {
            path: pathValidation.normalized,
            action: 'replaced',
            version: data.version + 1,
            description: input.description
        }
    };
}

async function listDir(
    supabase: SupabaseClient,
    projectId: string,
    input: ListDirInput
): Promise<ToolResult> {
    const dirPath = input.path ? validatePath(input.path).normalized : '/';

    const { data, error } = await supabase
        .from('project_files')
        .select('path, version')
        .eq('project_id', projectId);

    if (error) {
        return { success: false, result: null, error: error.message };
    }

    // Get unique paths (latest version only)
    const pathVersions = new Map<string, number>();
    for (const file of data || []) {
        const existing = pathVersions.get(file.path);
        if (!existing || existing < file.version) {
            pathVersions.set(file.path, file.version);
        }
    }

    // Filter by directory and organize
    const files: string[] = [];
    const directories = new Set<string>();

    for (const path of pathVersions.keys()) {
        if (dirPath === '/' || path.startsWith(dirPath === '/' ? '/' : dirPath + '/') || path === dirPath) {
            files.push(path);

            // Extract subdirectories
            const relativePath = dirPath === '/' ? path : path.substring(dirPath.length);
            const parts = relativePath.split('/').filter(Boolean);
            if (parts.length > 1) {
                directories.add(dirPath === '/' ? '/' + parts[0] : dirPath + '/' + parts[0]);
            }
        }
    }

    return {
        success: true,
        result: {
            path: dirPath,
            files: files.sort(),
            directories: Array.from(directories).sort(),
            totalFiles: files.length
        }
    };
}

async function grepSearch(
    supabase: SupabaseClient,
    projectId: string,
    input: GrepSearchInput
): Promise<ToolResult> {
    const { data, error } = await supabase
        .from('project_files')
        .select('path, content, version')
        .eq('project_id', projectId);

    if (error) {
        return { success: false, result: null, error: error.message };
    }

    // Build regex
    let regex: RegExp;
    try {
        if (input.isRegex) {
            regex = new RegExp(input.pattern, input.caseInsensitive ? 'gi' : 'g');
        } else {
            const escaped = input.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            regex = new RegExp(escaped, input.caseInsensitive ? 'gi' : 'g');
        }
    } catch (e) {
        return { success: false, result: null, error: `Invalid regex pattern: ${e.message}` };
    }

    const latestFiles = getLatestVersionFiles(data || []);
    const matches: Array<{ path: string; lineNumber: number; line: string }> = [];

    for (const file of latestFiles) {
        // Apply file pattern filter if specified
        if (input.filePattern && !matchGlob(file.path, input.filePattern)) {
            continue;
        }

        const lines = file.content.split('\n');
        for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
                matches.push({
                    path: file.path,
                    lineNumber: i + 1,
                    line: lines[i].trim().substring(0, 200) // Truncate long lines
                });

                // Reset regex lastIndex for global flag
                regex.lastIndex = 0;
            }
        }
    }

    return {
        success: true,
        result: {
            pattern: input.pattern,
            matches: matches.slice(0, 100), // Limit results
            totalMatches: matches.length,
            truncated: matches.length > 100
        }
    };
}

async function findByName(
    supabase: SupabaseClient,
    projectId: string,
    input: FindByNameInput
): Promise<ToolResult> {
    const { data, error } = await supabase
        .from('project_files')
        .select('path, version')
        .eq('project_id', projectId);

    if (error) {
        return { success: false, result: null, error: error.message };
    }

    // Get unique paths
    const pathVersions = new Map<string, number>();
    for (const file of data || []) {
        const existing = pathVersions.get(file.path);
        if (!existing || existing < file.version) {
            pathVersions.set(file.path, file.version);
        }
    }

    // Filter by glob pattern
    const matches = Array.from(pathVersions.keys())
        .filter(path => matchGlob(path, input.pattern, input.directory))
        .sort();

    return {
        success: true,
        result: {
            pattern: input.pattern,
            directory: input.directory || '/',
            files: matches,
            totalMatches: matches.length
        }
    };
}

// =============================================================================
// MAIN EXECUTOR
// =============================================================================

export async function executeTool(
    supabase: SupabaseClient,
    projectId: string,
    toolName: string,
    toolInput: Record<string, any>
): Promise<ToolResult> {
    console.log(`Executing tool: ${toolName}`, JSON.stringify(toolInput));

    try {
        switch (toolName) {
            case 'view_file':
                return await viewFile(supabase, projectId, toolInput as ViewFileInput);
            case 'write_to_file':
                return await writeToFile(supabase, projectId, toolInput as WriteToFileInput);
            case 'replace_file_content':
                return await replaceFileContent(supabase, projectId, toolInput as ReplaceFileContentInput);
            case 'list_dir':
                return await listDir(supabase, projectId, toolInput as ListDirInput);
            case 'grep_search':
                return await grepSearch(supabase, projectId, toolInput as GrepSearchInput);
            case 'find_by_name':
                return await findByName(supabase, projectId, toolInput as FindByNameInput);
            default:
                return {
                    success: false,
                    result: null,
                    error: `Unknown tool: ${toolName}`
                };
        }
    } catch (e) {
        console.error(`Tool execution error (${toolName}):`, e);
        return {
            success: false,
            result: null,
            error: `Tool execution failed: ${e.message}`
        };
    }
}

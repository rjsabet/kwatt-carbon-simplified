// Tool definitions for AWS Bedrock Converse API
// These define what tools the AI agent can use to interact with project files

export const TOOL_CONFIG = {
    tools: [
        {
            toolSpec: {
                name: "view_file",
                description: "Read the contents of a specific file from the project. Use this to understand existing code before making changes. Always read a file before attempting to edit it.",
                inputSchema: {
                    json: {
                        type: "object",
                        properties: {
                            path: {
                                type: "string",
                                description: "The file path to read (e.g., '/src/App.jsx', '/src/components/Header.jsx')"
                            },
                            startLine: {
                                type: "number",
                                description: "Optional: Starting line number (1-indexed) to read from. Omit to read entire file."
                            },
                            endLine: {
                                type: "number",
                                description: "Optional: Ending line number (1-indexed) to read to. Omit to read entire file."
                            }
                        },
                        required: ["path"]
                    }
                }
            }
        },
        {
            toolSpec: {
                name: "write_to_file",
                description: "Create a new file or completely overwrite an existing file with new content. Use for creating new files or when you need to rewrite an entire file. For small edits to existing files, prefer replace_file_content instead.",
                inputSchema: {
                    json: {
                        type: "object",
                        properties: {
                            path: {
                                type: "string",
                                description: "The target file path (e.g., '/src/components/NewComponent.jsx')"
                            },
                            content: {
                                type: "string",
                                description: "The complete file content to write"
                            },
                            description: {
                                type: "string",
                                description: "Brief description of what this file does or what changes were made"
                            }
                        },
                        required: ["path", "content", "description"]
                    }
                }
            }
        },
        {
            toolSpec: {
                name: "replace_file_content",
                description: "Replace a specific portion of an existing file. Use for surgical edits to existing code. The search content must match exactly what's in the file - use view_file first to see the exact content.",
                inputSchema: {
                    json: {
                        type: "object",
                        properties: {
                            path: {
                                type: "string",
                                description: "The target file path"
                            },
                            searchContent: {
                                type: "string",
                                description: "The exact content to find and replace. Must match exactly what's in the file, including whitespace and indentation."
                            },
                            replacementContent: {
                                type: "string",
                                description: "The new content to replace the search content with"
                            },
                            description: {
                                type: "string",
                                description: "Brief description of what this edit does"
                            }
                        },
                        required: ["path", "searchContent", "replacementContent", "description"]
                    }
                }
            }
        },
        {
            toolSpec: {
                name: "list_dir",
                description: "List all files in the project or a specific subdirectory. Use to understand project structure before making changes.",
                inputSchema: {
                    json: {
                        type: "object",
                        properties: {
                            path: {
                                type: "string",
                                description: "Optional directory path to list (e.g., '/src/components'). Defaults to root '/' if not specified."
                            }
                        },
                        required: []
                    }
                }
            }
        },
        {
            toolSpec: {
                name: "grep_search",
                description: "Search for a text pattern across all project files. Returns matching file paths and line content. Use to find where specific code, functions, or patterns are used.",
                inputSchema: {
                    json: {
                        type: "object",
                        properties: {
                            pattern: {
                                type: "string",
                                description: "The search pattern (text or regex)"
                            },
                            isRegex: {
                                type: "boolean",
                                description: "If true, treat pattern as regular expression. Default false for literal text search."
                            },
                            caseInsensitive: {
                                type: "boolean",
                                description: "If true, search is case-insensitive. Default false."
                            },
                            filePattern: {
                                type: "string",
                                description: "Optional glob pattern to filter which files to search (e.g., '*.jsx', '*.css')"
                            }
                        },
                        required: ["pattern"]
                    }
                }
            }
        },
        {
            toolSpec: {
                name: "find_by_name",
                description: "Find files by name using glob pattern matching. Use to locate specific files or file types in the project.",
                inputSchema: {
                    json: {
                        type: "object",
                        properties: {
                            pattern: {
                                type: "string",
                                description: "Glob pattern to match (e.g., '*.jsx', 'Component*.tsx', 'index.*')"
                            },
                            directory: {
                                type: "string",
                                description: "Optional directory to search within. Defaults to entire project."
                            }
                        },
                        required: ["pattern"]
                    }
                }
            }
        }
    ]
};

// Type definitions for tool inputs
export interface ViewFileInput {
    path: string;
    startLine?: number;
    endLine?: number;
}

export interface WriteToFileInput {
    path: string;
    content: string;
    description: string;
}

export interface ReplaceFileContentInput {
    path: string;
    searchContent: string;
    replacementContent: string;
    description: string;
}

export interface ListDirInput {
    path?: string;
}

export interface GrepSearchInput {
    pattern: string;
    isRegex?: boolean;
    caseInsensitive?: boolean;
    filePattern?: string;
}

export interface FindByNameInput {
    pattern: string;
    directory?: string;
}

export type ToolInput =
    | ViewFileInput
    | WriteToFileInput
    | ReplaceFileContentInput
    | ListDirInput
    | GrepSearchInput
    | FindByNameInput;

import { createClient } from 'jsr:@supabase/supabase-js@2'
import {
    BedrockRuntimeClient,
    ConverseStreamCommand,
} from 'npm:@aws-sdk/client-bedrock-runtime'
import { FetchHttpHandler } from 'npm:@aws-sdk/fetch-http-handler'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Helper to convert base64 string to Uint8Array
function base64ToUint8Array(base64: string): Uint8Array {
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
}

Deno.serve(async (req) => {
    // Handle CORS
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    // DEBUG: Log everything
    console.log("METHOD:", req.method);

    try {
        const authHeader = req.headers.get('Authorization');
        if (!authHeader) {
            console.error("Missing Authorization Header");
            return new Response(JSON.stringify({ error: "Missing Authorization Header" }), { status: 401, headers: corsHeaders });
        }

        const supabase = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_ANON_KEY') ?? '',
            { global: { headers: { Authorization: authHeader } } }
        )

        // Verify User manually since we bypassed Gateway
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) {
            console.error("Auth Fail:", authError);
            return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
        }

        const { messages, projectId, files, model, image } = await req.json()

        // 2. Initialize Bedrock
        const region = Deno.env.get('AWS_REGION') ?? 'us-east-1';
        const accessKeyId = Deno.env.get('AWS_ACCESS_KEY_ID');
        const secretAccessKey = Deno.env.get('AWS_SECRET_ACCESS_KEY');

        if (!accessKeyId || !secretAccessKey) {
            console.error("Missing AWS Credentials");
            throw new Error("AWS Credentials not configured in Supabase Secrets");
        }

        const client = new BedrockRuntimeClient({
            region,
            credentials: { accessKeyId, secretAccessKey },
            requestHandler: new FetchHttpHandler(),
        })

        // 3. Construct Prompt with System Instruction
        let fileContext = "";
        if (files && Array.isArray(files) && files.length > 0) {
            fileContext = "\n\nCURRENT PROJECT FILES:\n" + files.map((f: any) =>
                `--- FILE: ${f.path} ---\n${f.content}\n--- END FILE ---\n`
            ).join("\n");
        }

        const systemPromptText = `
You are an expert React Developer building an application.
Your goal is to generate React components and code based on the user's request.

PROCESS:
1. First, process the user's request and "look" through the provided files. Output your thought process inside <thinking>...</thinking> tags. Briefly describe which files you are checking, what you found, and your plan.
2. Then, output the code changes.
3. FINALLY, after all code blocks, provide a brief, non-technical summary of what you implemented. This summary should be simple and easy for a user to understand (avoid tech jargon).

OUTPUT FORMATS:

A. NEW FILES or FULL FILE REWRITES (Use for new files or massive changes):
[FILE: /src/App.jsx]
...full content...
[END]

B. DISCRETE UPDATES (Use for modifying existing files to "target" specific areas):
Use this format to make specific changes without re-streaming the entire file.
[UPDATE: /src/App.jsx]
<<<< SEARCH
original code to replace (must match exactly)
====
new code
>>>>
[END]

You can perform multiple updates in one [UPDATE] block by repeating the SEARCH/REPLACE pattern.

CRITICAL CODING RULES:
1. When defining recursive functions (e.g. for requestAnimationFrame or useEffect loops), YOU MUST USE FUNCTION DECLARATIONS (function animate() {}), NOT arrow functions (const animate = () => {}). Arrow functions are not hoisted and will cause "ReferenceError: Cannot access uninitialized variable".
2. Initialize all variables before use.

DESIGN & ACCESSIBILITY STANDARDS:
1. **Modern UI & Layout**:
   - **Containers**: Content MUST NOT touch the screen edges. Use \`max-width: 1200px; margin: 0 auto; padding: 0 2rem;\` for main content wrappers.
   - **Navigation**: ALWAYS include a professional Navbar. It MUST have a **Logo** (text or icon) on the left and navigation links on the right.
   - **Spacing**: Use generous padding (e.g. \`section { padding: 4rem 0 }\`). Avoid cramped layouts.
   - **Typography**: Use good line-height (1.6) and distinct font weights.
2. **Responsiveness & Mobile**:
   - **Mobile-First**: Design for small screens first, then expand.
   - **Mobile Menu**: On mobile, the Navbar should adapt (e.g. hamburger menu or clean vertical stack). Do NOT just squish links together.
   - **Grid/Flex**: Use \`flex-wrap: wrap\` or CSS Grid with \`minmax\` to ensure cards stacking gracefully on mobile. Use media queries to adjust padding (e.g. less padding on mobile).
3. **STYLING - NO TAILWIND**: Do NOT use Tailwind CSS. The user prefers standard CSS. Use strict CSS classes defined in \`/src/index.css\` or inline \`style\` objects. When using CSS classes, ensure you generate the corresponding CSS in \`/src/index.css\` or a component-specific CSS file.
3. **Accessibility (a11y)**:
   - Use semantic HTML tags (<nav>, <main>, <article>) instead of generic <div> soup.
   - Ensure color contrast ratios meet WCAG standards.
   - Add 'aria-label' or 'title' to interactive elements that lack visible text (like icons).
   - Ensure all images have meaningful 'alt' text.
   - Design for keyboard navigation (focus states).

ARCHITECTURE & REUSABILITY:
1. **Component Modularity**: Break down complex UIs into smaller, reusable components (e.g. Button, Card, Modal, Input). Do NOT build monolithic pages.
2. **Don't Rebuild**: Before creating a new component, check if a similar one exists in \`/src/components\`. Use existing components whenever possible.
3. **Props Interface**: Define clear props for components to maximize flexibility.
4. **File Structure**: Store reusable components in \`/src/components/\` and page-specific logic in \`/src/pages/\` or \`/src/views/\`.

COMPLETENESS & DEPENDENCIES:
1. **No Missing Imports**: When creating a file, YOU MUST ensure all imported components fail-safe. If you import \`./components/Card\`, you MUST create \`/src/components/Card.jsx\` in the same response or verify it exists.
2. **No Placeholders**: Do NOT leave functions empty or comments like "// implementation details". Write the full code.
3. **Self-Contained**: The user should be able to run the code immediately without errors. If a dependency is missing, creates it.

When creating a new codebase, always start by defining the /src/App.jsx and /src/index.css.

IMPORTANT - NPM Dependencies:
When your code requires external npm packages (such as three, framer-motion, axios, lodash, chart.js, etc.), you MUST also generate a package.json file listing those dependencies:
[FILE: /package.json]
{
  "dependencies": {
    "package-name": "latest"
  }
}
[END]

Allowed to using imports using "https://esm.sh/..." if you prefer Deno-style or browser-native imports, but for this Vite environment, standard npm imports with package.json are preferred.

CONTEXT AWARENESS:
You have access to the current state of the project files below.
If the user asks to "change the button color" or "fix the bug", look at the provided files to understand what to change.
You can use the [UPDATE] format to change just the relevant parts.

${fileContext}
`;

        const system = [{ text: systemPromptText }];

        // 4. Format Messages for Converse API
        const modelId = model || "qwen.qwen3-next-80b-a3b";

        const formattedMessages = messages.map((msg: any) => {
            // Check if this is a system message in the history (not supported in messages array for Converse)
            if (msg.role === 'system') return null;

            const content = [];

            // Add text content if present
            if (msg.content) {
                // If content is array (from previous multimodal messages), handle it or extract text
                if (Array.isArray(msg.content)) {
                    // Assuming previous system logic might have stored it as array? 
                    // Or if we are round-tripping. For now assume it's string from DB.
                    // If it IS array, we should pass it through if it matches schema?
                    // Safe bet: extract text. 
                    // BUT Supabase DB messages usually store content as text.
                    // If we stored JSON in text column, we might need to parse. 
                    // For now assume string.
                    content.push({ text: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content) });
                } else {
                    content.push({ text: msg.content });
                }
            }

            // Add image content if present (User only)
            if (msg.image && msg.role === 'user') {
                try {
                    // Expecting data:image/format;base64,DATA
                    const match = msg.image.match(/^data:image\/(\w+);base64,(.+)$/);
                    if (match) {
                        const formatStr = match[1].toLowerCase();
                        const base64Data = match[2];

                        // Bedrock supports: png | jpeg | gif | webp. Map 'jpg' to 'jpeg'
                        // Note: 'svg' not supported by Bedrock usually.
                        const format = formatStr === 'jpg' ? 'jpeg' : formatStr;

                        content.push({
                            image: {
                                format: format as any, // Cast to any to satisfy TS enum if needed
                                source: {
                                    bytes: base64ToUint8Array(base64Data)
                                }
                            }
                        });
                    }
                } catch (e) {
                    console.error("Error processing image:", e);
                    // Fallback or ignore image on error
                }
            }

            // If content is empty (e.g. message with only image but parsing failed, or empty text), add placeholder
            if (content.length === 0) {
                content.push({ text: "..." });
            }

            return {
                role: msg.role === 'user' ? 'user' : 'assistant',
                content: content
            };
        }).filter(Boolean); // Remote null system messages

        // 5. Send ConverseStreamCommand
        const command = new ConverseStreamCommand({
            modelId,
            messages: formattedMessages,
            system,
            inferenceConfig: {
                maxTokens: 4000,
                temperature: 0.7,
                topP: 0.9,
            }
        });

        const output = await client.send(command);

        // 6. Stream Response
        const stream = new ReadableStream({
            async start(controller) {
                const encoder = new TextEncoder();
                let totalInputTokens = 0;
                let totalOutputTokens = 0;

                if (output.stream) {
                    for await (const event of output.stream) {
                        if (event.contentBlockDelta) {
                            const text = event.contentBlockDelta.delta?.text;
                            if (text) {
                                controller.enqueue(encoder.encode(text));
                            }
                        }
                        if (event.metadata) {
                            if (event.metadata.usage) {
                                totalInputTokens = event.metadata.usage.inputTokens || 0;
                                totalOutputTokens = event.metadata.usage.outputTokens || 0;
                            }
                        }
                    }
                }

                // Append token metadata at end of stream
                const tokenMeta = `\n[TOKEN_META]{"input":${totalInputTokens},"output":${totalOutputTokens}}[/TOKEN_META]`;
                controller.enqueue(encoder.encode(tokenMeta));

                controller.close();
            }
        });

        return new Response(stream, {
            headers: { ...corsHeaders, 'Content-Type': 'text/event-stream' },
        })

    } catch (error) {
        console.error("Detailed Error:", error);
        return new Response(JSON.stringify({ error: error.message }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            status: 400,
        })
    }
})

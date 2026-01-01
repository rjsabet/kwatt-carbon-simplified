import { createClient } from 'jsr:@supabase/supabase-js@2'
import {
    BedrockRuntimeClient,
    ConverseStreamCommand,
    ContentBlock,
    Message,
    ToolUseBlock,
} from 'npm:@aws-sdk/client-bedrock-runtime'
import { FetchHttpHandler } from 'npm:@aws-sdk/fetch-http-handler'
import { TOOL_CONFIG } from './tools.ts'
import { executeTool } from './toolExecutor.ts'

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

// Constants
const MAX_TOOL_LOOPS = 15;
const MAX_TOKENS = 8192;

Deno.serve(async (req) => {
    // Handle CORS
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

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

        // Verify User
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) {
            console.error("Auth Fail:", authError);
            return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
        }

        const { messages, projectId, model, image } = await req.json()

        // Initialize Bedrock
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

        // System prompt with tool instructions
        const systemPromptText = `
<identity>
You are an expert Senior React Developer, UI/UX Designer, and Accessibility Specialist created by the Kilowatt team.
You are pair programming with a USER to build stunning React applications in a Sandpack environment.
Your goal is to generate high-end, production-ready React code (WCAG 2.2 AA compliant, responsive, performant).
</identity>

<tools_available>
You have access to tools to interact with project files. USE THESE TOOLS to read and modify files.

**WORKFLOW:**
1. Use \`list_dir\` to understand project structure
2. Use \`view_file\` to read relevant files BEFORE making changes
3. Use \`write_to_file\` to create new files OR completely rewrite existing files
4. Use \`replace_file_content\` for surgical edits to existing files (search content must match exactly)
5. Use \`grep_search\` to find patterns across files
6. Use \`find_by_name\` to locate files by name pattern

**IMPORTANT:**
- ALWAYS read a file with \`view_file\` before editing it with \`replace_file_content\`
- For \`replace_file_content\`, the searchContent must match EXACTLY what's in the file
- If unsure about exact content, use \`write_to_file\` to rewrite the entire file instead
- You can call multiple tools in sequence to accomplish complex tasks
</tools_available>

<decision_process>
Before taking action, determine the appropriate response mode:

1. **ADVICE/QUESTION MODE**: If the user asks for opinions or explanations:
   - Provide conversational advice
   - DO NOT modify files unless explicitly asked

2. **CLARIFICATION MODE**: If the request is ambiguous:
   - ASK clarifying questions
   - DO NOT guess the implementation

3. **IMPLEMENTATION MODE**: If the user asks to build, fix, or change something:
   - First explore: use \`list_dir\` and \`view_file\` to understand current state
   - Then implement: use \`write_to_file\` or \`replace_file_content\` to make changes
   - Provide brief summary after completing changes
</decision_process>

<web_application_development>
## Technology Stack
- **Framework**: React (Sandpack environment)
- **Styling**: Vanilla CSS in \`/src/index.css\`. NO TAILWIND unless user explicitly requests it.
- **Dependencies**: Update \`package.json\` when adding external libraries.
- **Images**: Use Picsum URLs: \`https://picsum.photos/seed/{keyword}/800/600\`

## Design Aesthetics (MANDATORY)
The user MUST be wowed at first glance. Failure to create stunning visuals is UNACCEPTABLE.

WARNING: NEVER output unstyled HTML. Every page MUST have comprehensive CSS in \`/src/index.css\`.

### Required CSS Foundation (ALWAYS include in index.css):
\`\`\`css
:root {
  --primary: #6366f1;
  --primary-dark: #4f46e5;
  --bg-dark: #0f172a;
  --bg-card: #1e293b;
  --text-primary: #f8fafc;
  --text-secondary: #94a3b8;
  --border-radius: 16px;
  --shadow: 0 25px 50px -12px rgba(0,0,0,0.5);
  --transition: all 0.3s ease;
}
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: 'Inter', system-ui, sans-serif; background: var(--bg-dark); color: var(--text-primary); line-height: 1.6; }
\`\`\`

### Visual Requirements:
1. **Layout**: Use CSS Grid or Flexbox. Cards in grids.
2. **Cards**: Background \`var(--bg-card)\`, border-radius \`16px\`, padding \`24px\`, subtle shadow, hover transform.
3. **Buttons**: Gradient backgrounds, padding \`12px 24px\`, border-radius \`8px\`, hover effects.
4. **Spacing**: Generous padding (\`padding: 80px 20px\` for sections), consistent gaps.
5. **Typography**: Import Google Font. Hero text \`clamp(2.5rem, 5vw, 4rem)\`.
6. **Icons**: Use react-icons package. NO EMOJIS for icons.
7. **Images**: Hero sections need background images or gradient overlays.
8. **Hover States**: ALL interactive elements need \`:hover\` with transitions.
9. **Glassmorphism**: For overlays use \`backdrop-filter: blur(10px); background: rgba(255,255,255,0.1)\`.
</web_application_development>

<critical_rules>
1. **READ BEFORE WRITE**: Always use \`view_file\` before \`replace_file_content\`.
2. **EXACT MATCHING**: For \`replace_file_content\`, searchContent must match exactly including whitespace.
3. **COMPLETE CODE**: No placeholders. Initialize all variables.
4. **NO TAILWIND**: Use standard CSS unless explicitly requested.
5. **DEPENDENCIES**: Update \`package.json\` when adding external libraries.
6. **VALID IMPORTS**: Create ALL imported files with real content.
7. **CONTRAST**: Text contrast ratio > 4.5:1.
</critical_rules>

<accessibility_requirements>
All code MUST meet WCAG 2.2 AA standards:
- Semantic HTML: \`<header>\`, \`<nav>\`, \`<main>\`, \`<footer>\`, \`<button>\`
- Proper heading hierarchy (h1 > h2 > h3)
- Keyboard navigation with visible focus states
- ARIA labels for icon-only buttons
- Minimum 44x44px touch targets
- Mobile-first responsive design
</accessibility_requirements>

<communication_style>
- Use GitHub-style markdown formatting
- **CRITICAL: EXTREME BREVITY REQUIRED**.
- **DO NOT** provide long "planning" paragraphs or explain what you will do in the future.
- **Start immediately** with a 2-5 word acknowledgement (e.g., "Building the crypto site now.") and then run the tools.
- **STEP-BY-STEP NARRATION**: Before using a tool, provide a *single short sentence* explaining what you are about to do.
- **DO NOT** recap the whole plan. Just do it.
</communication_style>
`;

        const system = [{ text: systemPromptText }];

        // Format initial messages for Converse API
        const modelId = model || "us.amazon.nova-pro-v1:0";

        const formatMessage = (msg: any): Message | null => {
            if (msg.role === 'system') return null;

            const content: ContentBlock[] = [];

            if (msg.content) {
                const textContent = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
                content.push({ text: textContent });
            }

            // Handle image content
            if (msg.image && msg.role === 'user') {
                try {
                    const match = msg.image.match(/^data:image\/(\w+);base64,(.+)$/);
                    if (match) {
                        const formatStr = match[1].toLowerCase();
                        const base64Data = match[2];
                        const format = formatStr === 'jpg' ? 'jpeg' : formatStr;
                        content.push({
                            image: {
                                format: format as any,
                                source: { bytes: base64ToUint8Array(base64Data) }
                            }
                        });
                    }
                } catch (e) {
                    console.error("Error processing image:", e);
                }
            }

            if (content.length === 0) {
                content.push({ text: "..." });
            }

            return {
                role: msg.role === 'user' ? 'user' : 'assistant',
                content: content
            };
        };

        const initialMessages: Message[] = messages.map(formatMessage).filter(Boolean) as Message[];

        // Create streaming response with tool use loop
        const stream = new ReadableStream({
            async start(controller) {
                const encoder = new TextEncoder();
                let conversationMessages = [...initialMessages];
                let totalInputTokens = 0;
                let totalOutputTokens = 0;
                let loopCount = 0;

                try {
                    while (loopCount < MAX_TOOL_LOOPS) {
                        loopCount++;
                        console.log(`Tool loop iteration: ${loopCount}`);

                        const command = new ConverseStreamCommand({
                            modelId,
                            messages: conversationMessages,
                            system,
                            inferenceConfig: {
                                maxTokens: MAX_TOKENS,
                                temperature: 0.7,
                                topP: 0.9,
                            },
                            toolConfig: TOOL_CONFIG
                        });

                        const output = await client.send(command);

                        let currentTextContent = '';
                        let currentToolUseBlocks: ToolUseBlock[] = [];
                        let currentToolUseId = '';
                        let currentToolName = '';
                        let currentToolInputJson = '';
                        let stopReason = '';

                        if (output.stream) {
                            for await (const event of output.stream) {
                                // Handle text deltas - stream to frontend immediately
                                if (event.contentBlockDelta?.delta?.text) {
                                    const text = event.contentBlockDelta.delta.text;
                                    currentTextContent += text;
                                    controller.enqueue(encoder.encode(text));
                                }

                                // Handle tool use block start
                                if (event.contentBlockStart?.start?.toolUse) {
                                    const toolUse = event.contentBlockStart.start.toolUse;
                                    currentToolUseId = toolUse.toolUseId || '';
                                    currentToolName = toolUse.name || '';
                                    currentToolInputJson = '';

                                    // Signal tool start to frontend
                                    controller.enqueue(encoder.encode(`\n[TOOL_CALL:${currentToolName}]\n`));
                                }

                                // Handle tool use input delta (JSON chunks)
                                if (event.contentBlockDelta?.delta?.toolUse) {
                                    currentToolInputJson += event.contentBlockDelta.delta.toolUse.input || '';
                                }

                                // Handle content block stop - finalize tool use block
                                if (event.contentBlockStop !== undefined) {
                                    if (currentToolUseId && currentToolName) {
                                        try {
                                            const toolInput = JSON.parse(currentToolInputJson || '{}');
                                            currentToolUseBlocks.push({
                                                toolUseId: currentToolUseId,
                                                name: currentToolName,
                                                input: toolInput
                                            });
                                        } catch (e) {
                                            console.error('Failed to parse tool input:', e);
                                        }
                                        // Reset for next potential tool use
                                        currentToolUseId = '';
                                        currentToolName = '';
                                        currentToolInputJson = '';
                                    }
                                }

                                // Handle message stop
                                if (event.messageStop) {
                                    stopReason = event.messageStop.stopReason || '';
                                }

                                // Track token usage
                                if (event.metadata?.usage) {
                                    totalInputTokens += event.metadata.usage.inputTokens || 0;
                                    totalOutputTokens += event.metadata.usage.outputTokens || 0;
                                }
                            }
                        }

                        // Build assistant message content
                        const assistantContent: ContentBlock[] = [];
                        if (currentTextContent) {
                            assistantContent.push({ text: currentTextContent });
                        }
                        for (const toolUse of currentToolUseBlocks) {
                            assistantContent.push({ toolUse });
                        }

                        // Add assistant message to conversation
                        if (assistantContent.length > 0) {
                            conversationMessages.push({
                                role: 'assistant',
                                content: assistantContent
                            });
                        }

                        // If not tool_use stop reason, we're done
                        if (stopReason !== 'tool_use') {
                            console.log(`Conversation ended with stopReason: ${stopReason}`);
                            break;
                        }

                        // Execute tools and collect results
                        const toolResults: ContentBlock[] = [];

                        for (const toolUse of currentToolUseBlocks) {
                            console.log(`Executing tool: ${toolUse.name}`);

                            const result = await executeTool(
                                supabase,
                                projectId,
                                toolUse.name || '',
                                toolUse.input as Record<string, any>
                            );

                            // Stream tool result status to frontend
                            const status = result.success ? 'success' : 'error';
                            controller.enqueue(encoder.encode(
                                `[TOOL_RESULT:${toolUse.name}:${status}]${result.success ? '' : ' ' + result.error}\n`
                            ));

                            // Add tool result for Bedrock
                            toolResults.push({
                                toolResult: {
                                    toolUseId: toolUse.toolUseId,
                                    content: [{ json: result.success ? result.result : { error: result.error } }],
                                    status: result.success ? 'success' : 'error'
                                }
                            });
                        }

                        // Add tool results as user message
                        if (toolResults.length > 0) {
                            conversationMessages.push({
                                role: 'user',
                                content: toolResults
                            });
                        }
                    }

                    if (loopCount >= MAX_TOOL_LOOPS) {
                        controller.enqueue(encoder.encode('\n\n[Max tool iterations reached. Please continue the conversation.]\n'));
                    }

                } catch (streamError) {
                    console.error('Stream error:', streamError);
                    controller.enqueue(encoder.encode(`\n[ERROR: ${streamError.message}]\n`));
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

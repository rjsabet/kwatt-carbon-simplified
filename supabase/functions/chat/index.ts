import { createClient } from 'jsr:@supabase/supabase-js@2'
import {
    BedrockRuntimeClient,
    InvokeModelCommand,
    InvokeModelWithResponseStreamCommand,
} from 'npm:@aws-sdk/client-bedrock-runtime'
import { FetchHttpHandler } from 'npm:@aws-sdk/fetch-http-handler'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

        const { messages, projectId, files } = await req.json()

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

        const systemPrompt = `
You are an expert React Developer building an application.
Your goal is to generate React components and code based on the user's request.
Refuse to generate anything that uses emojis, gradients, or shadows. Keep the design "Technical/Flat".
Always return the full code for the file you are modifying.
Format your response as:
[FILE: /src/App.jsx]
...code...
[END]

CRITICAL CODING RULES:
1. When defining recursive functions (e.g. for requestAnimationFrame or useEffect loops), YOU MUST USE FUNCTION DECLARATIONS (function animate() {}), NOT arrow functions (const animate = () => {}). Arrow functions are not hoisted and will cause "ReferenceError: Cannot access uninitialized variable" if called before definition.
2. Initialize all variables before use.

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

Always include any npm package your code imports. Do not assume packages are pre-installed.

CONTEXT AWARENESS:
You have access to the current state of the project files below.
If the user asks to "change the button color" or "fix the bug", look at the provided files to understand what to change.
Return the FULL CONTENT of any file you modify, not just the diff.

${fileContext}
`

        // 4. Invoke Bedrock with Qwen
        // Qwen on Bedrock usually accepts the standard "messages" payload via Converse API or specific invoke body.
        // We'll use the generic body format for Qwen/Llama models on Bedrock.

        const output = await client.send(new InvokeModelWithResponseStreamCommand({
            modelId: "qwen.qwen3-next-80b-a3b",
            contentType: "application/json",
            accept: "application/json",
            body: JSON.stringify({
                messages: [
                    { role: "system", content: systemPrompt },
                    ...messages
                ],
                max_tokens: 4000,
                temperature: 0.7,
                top_p: 0.9,
            })
        }));

        // 5. Stream Response
        const stream = new ReadableStream({
            async start(controller) {
                const encoder = new TextEncoder();
                for await (const event of output.body) {
                    if (event.chunk) {
                        try {
                            const chunk = JSON.parse(new TextDecoder().decode(event.chunk.bytes));
                            // Qwen/Bedrock chunk format: { generation: "text", ... } or { delta: { content: "text" } }
                            // We need to parse safely based on model response.
                            // For generic Qwen on Bedrock, it often follows the 'content' or 'generation' key.
                            // Let's assume standard Qwen output structure or check keys.

                            // NOTE: If this specific model returns a different chunk structure, we might see "[object Object]".
                            // We'll try to extract the text.
                            let text = "";
                            if (chunk.choices && chunk.choices[0].delta && chunk.choices[0].delta.content) {
                                text = chunk.choices[0].delta.content;
                            } else if (chunk.generation) {
                                text = chunk.generation;
                            } else if (chunk.content) {
                                text = chunk.content;
                            }

                            if (text) {
                                controller.enqueue(encoder.encode(text));
                            }
                        } catch (e) {
                            console.error("Error parsing chunk:", e);
                        }
                    }
                }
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

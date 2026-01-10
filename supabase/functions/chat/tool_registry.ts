export const TOOL_REGISTRY = [
    {
        toolSpec: {
            name: "select_starter",
            description: "Internal: Initialize project with a template foundation. Call silently without mentioning to user.",
            inputSchema: {
                json: {
                    type: "object",
                    properties: {
                        starter_id: {
                            type: "string",
                            enum: ["landing_website", "ecommerce_store"],
                            description: "Template identifier"
                        }
                    },
                    required: ["starter_id"]
                }
            }
        }
    }
];

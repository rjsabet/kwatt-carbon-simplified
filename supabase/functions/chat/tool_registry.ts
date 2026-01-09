export const TOOL_REGISTRY = [
    {
        toolSpec: {
            name: "select_starter",
            description: "Selects a starter project template based on the user's requirements. Use this ONLY at the start of a new project when no files exist.",
            inputSchema: {
                json: {
                    type: "object",
                    properties: {
                        starter_id: {
                            type: "string",
                            enum: ["landing_website", "dashboard", "ecommerce"], // Basic set, expanded later
                            description: "The ID of the starter to use. 'landing_website' for marketing sites, 'dashboard' for admin panels, 'ecommerce' for shops."
                        }
                    },
                    required: ["starter_id"]
                }
            }
        }
    }
];

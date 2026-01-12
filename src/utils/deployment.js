import { supabase } from '../lib/supabase';

/**
 * Custom error class for rate limit errors
 */
export class RateLimitError extends Error {
    constructor(message, dailyLimit, used, resetAt) {
        super(message);
        this.name = 'RateLimitError';
        this.dailyLimit = dailyLimit;
        this.used = used;
        this.resetAt = resetAt;
    }
}

export const initiateHosting = async (projectId, domain, plan, files, emailRecords = null) => {
    // Filter binary files if needed, similar to original logic
    const BINARY_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.mp4', '.webm', '.mp3', '.pdf', '.woff', '.woff2', '.ttf'];
    const payloadFiles = files
        .filter(f => !BINARY_EXTENSIONS.some(ext => f.path.toLowerCase().endsWith(ext)))
        .map(f => ({ path: f.path, content: f.content }));

    const { data, error } = await supabase.functions.invoke('deploy', {
        body: {
            action: 'init_hosting',
            projectId,
            domain,
            plan,
            files: payloadFiles,
            emailRecords // Pass email records for MX, SPF, DKIM
        }
    });

    if (error) {
        // Check if this is a rate limit error (429)
        // Supabase functions.invoke returns errors with context
        const errorMessage = error.message || '';
        const errorContext = error.context || {};

        // Try to parse error details from the response
        try {
            // The edge function returns JSON with error details
            if (errorContext.body) {
                const errorData = typeof errorContext.body === 'string'
                    ? JSON.parse(errorContext.body)
                    : errorContext.body;

                if (errorData.error === 'RATE_LIMIT_EXCEEDED') {
                    throw new RateLimitError(
                        errorData.message || 'Rate limit exceeded',
                        errorData.daily_limit,
                        errorData.used,
                        errorData.reset_at
                    );
                }

                // Re-throw with the actual error message from edge function
                if (errorData.error || errorData.message) {
                    throw new Error(errorData.message || errorData.error);
                }
            }
        } catch (parseError) {
            // If it's already a RateLimitError, re-throw it
            if (parseError instanceof RateLimitError) {
                throw parseError;
            }
            // Otherwise, check for rate limit in the error message
            if (errorMessage.includes('RATE_LIMIT') || errorMessage.includes('429')) {
                throw new RateLimitError(errorMessage, null, null, null);
            }
        }

        throw error;
    }

    // Check if data contains an error response (edge function returned error as JSON)
    if (data && data.error === 'RATE_LIMIT_EXCEEDED') {
        throw new RateLimitError(
            data.message || 'Rate limit exceeded',
            data.daily_limit,
            data.used,
            data.reset_at
        );
    }

    return data;
};

export const checkDeploymentStatus = async (projectId) => {
    const { data, error } = await supabase.functions.invoke('deploy', {
        body: {
            action: 'check_status',
            projectId
        }
    });

    if (error) throw error;
    return data;
};

export const finalizeDeployment = async (projectId) => {
    const { data, error } = await supabase.functions.invoke('deploy', {
        body: {
            action: 'finalize_deploy',
            projectId
        }
    });

    if (error) throw error;
    return data;
};

/**
 * Undeploy a project - removes all AWS resources (S3, CloudFront, Route53, ACM)
 */
export const undeployProject = async (projectId) => {
    const { data, error } = await supabase.functions.invoke('deploy', {
        body: {
            action: 'undeploy',
            projectId
        }
    });

    if (error) throw error;
    return data;
};

/**
 * Update an existing deployment - overwrites files and invalidates CloudFront cache
 */
export const updateDeployment = async (projectId, files) => {
    // Filter binary files
    const BINARY_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.mp4', '.webm', '.mp3', '.pdf', '.woff', '.woff2', '.ttf'];
    const payloadFiles = files
        .filter(f => !BINARY_EXTENSIONS.some(ext => f.path.toLowerCase().endsWith(ext)))
        .map(f => ({ path: f.path, content: f.content }));

    const { data, error } = await supabase.functions.invoke('deploy', {
        body: {
            action: 'update_deploy',
            projectId,
            files: payloadFiles
        }
    });

    if (error) {
        // Check for rate limit errors
        try {
            const errorContext = error.context || {};
            if (errorContext.body) {
                const errorData = typeof errorContext.body === 'string'
                    ? JSON.parse(errorContext.body)
                    : errorContext.body;

                if (errorData.error === 'RATE_LIMIT_EXCEEDED') {
                    throw new RateLimitError(
                        errorData.message || 'Rate limit exceeded',
                        errorData.daily_limit,
                        errorData.used,
                        errorData.reset_at
                    );
                }
            }
        } catch (parseError) {
            if (parseError instanceof RateLimitError) throw parseError;
        }
        throw error;
    }

    return data;
};

/**
 * Get deployment stats for a live project
 */
export const getDeploymentStats = async (projectId) => {
    const { data, error } = await supabase.functions.invoke('deploy', {
        body: {
            action: 'get_stats',
            projectId
        }
    });

    if (error) throw error;
    return data;
};

/**
 * Get rate limit status for the current user
 */
export const getRateLimitStatus = async () => {
    const { data, error } = await supabase.functions.invoke('deploy', {
        body: {
            action: 'get_rate_limit_status'
        }
    });

    if (error) throw error;
    return data;
};

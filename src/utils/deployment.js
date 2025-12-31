import { supabase } from '../lib/supabase';

export const initiateHosting = async (projectId, domain, plan, files) => {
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
            files: payloadFiles
        }
    });

    if (error) throw error;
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

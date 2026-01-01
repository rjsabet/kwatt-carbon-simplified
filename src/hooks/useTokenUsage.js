import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';

/**
 * Custom hook for tracking token usage across projects
 */
export function useTokenUsage() {
    const { session } = useAuth();
    const [usage, setUsage] = useState({ input: 0, output: 0, total: 0 });
    const [loading, setLoading] = useState(true);

    const fetchUsage = useCallback(async () => {
        if (!session?.user?.id) {
            setLoading(false);
            return;
        }

        try {
            const { data, error } = await supabase
                .from('token_usage')
                .select('input_tokens, output_tokens')
                .eq('user_id', session.user.id)
                .setHeader('Accept', 'application/json'); // Explicitly set Accept header to avoid 406

            if (error) {
                console.error('Error fetching token usage:', error);
                setLoading(false);
                return;
            }

            if (data) {
                const totals = data.reduce((acc, row) => ({
                    input: acc.input + (row.input_tokens || 0),
                    output: acc.output + (row.output_tokens || 0)
                }), { input: 0, output: 0 });

                setUsage({
                    input: totals.input,
                    output: totals.output,
                    total: totals.input + totals.output
                });
            }
        } catch (err) {
            console.error('Error in fetchUsage:', err);
        } finally {
            setLoading(false);
        }
    }, [session]);

    const recordUsage = useCallback(async (inputTokens, outputTokens, projectId, model) => {
        if (!session?.user?.id) return;

        try {
            const { error } = await supabase.from('token_usage').insert({
                user_id: session.user.id,
                project_id: projectId,
                input_tokens: inputTokens,
                output_tokens: outputTokens,
                model: model || 'qwen.qwen3-next-80b-a3b'
            });

            if (error) {
                console.error('Error recording token usage:', error);
                return;
            }

            // Update local state immediately
            setUsage(prev => ({
                input: prev.input + inputTokens,
                output: prev.output + outputTokens,
                total: prev.total + inputTokens + outputTokens
            }));
        } catch (err) {
            console.error('Error in recordUsage:', err);
        }
    }, [session]);

    useEffect(() => {
        fetchUsage();
    }, [fetchUsage]);

    return { usage, loading, recordUsage, refreshUsage: fetchUsage };
}

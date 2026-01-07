import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../components/AuthProvider';

/**
 * Custom hook for managing user subscription and plan limits
 */
export function useSubscription() {
    const { session } = useAuth();
    const [subscription, setSubscription] = useState(null);
    const [limits, setLimits] = useState(null);
    const [usage, setUsage] = useState({ currentTokens: 0, inputTokens: 0, outputTokens: 0, projectCount: 0 });
    const [loading, setLoading] = useState(true);

    const fetchSubscription = useCallback(async () => {
        if (!session?.user?.id) {
            setLoading(false);
            return;
        }

        try {
            // Fetch subscription (handle duplicates by taking latest)
            const { data: subDataArray, error: subError } = await supabase
                .from('subscriptions')
                .select('*')
                .eq('user_id', session.user.id)
                .order('created_at', { ascending: false })
                .limit(1);

            if (subError) {
                console.error('Error fetching subscription:', subError);
            }

            // If no subscription exists
            if (!subDataArray || subDataArray.length === 0) {
                setSubscription(null);
                setLoading(false);
                return;
            }

            const subData = subDataArray[0];
            setSubscription(subData);

            // Fetch plan limits (including resets_monthly)
            const { data: limitsData, error: limitsError } = await supabase
                .from('plan_limits')
                .select('*')
                .eq('plan', subData.plan)
                .single();

            if (limitsError) {
                console.error('Error fetching plan limits:', limitsError);
            } else {
                setLimits(limitsData);
            }

            // Fetch current token usage - filter by billing period only if plan resets monthly
            let tokenQuery = supabase
                .from('token_usage')
                .select('input_tokens, output_tokens')
                .eq('user_id', session.user.id);

            // Only filter by date if this plan resets monthly
            if (limitsData?.resets_monthly !== false) {
                tokenQuery = tokenQuery.gte('created_at', subData.current_period_start);
            }

            const { data: tokenData, error: tokenError } = await tokenQuery;

            if (tokenError) {
                console.error('Error fetching token usage:', tokenError);
            }

            const tokenTotals = tokenData?.reduce((acc, row) => ({
                input: acc.input + (row.input_tokens || 0),
                output: acc.output + (row.output_tokens || 0)
            }), { input: 0, output: 0 }) || { input: 0, output: 0 };

            const totalTokens = tokenTotals.input + tokenTotals.output;

            // Fetch project count
            const { count: projectCount, error: projectError } = await supabase
                .from('projects')
                .select('*', { count: 'exact', head: true })
                .eq('user_id', session.user.id);

            if (projectError) {
                console.error('Error fetching project count:', projectError);
            }

            setUsage({
                currentTokens: totalTokens,
                inputTokens: tokenTotals.input,
                outputTokens: tokenTotals.output,
                projectCount: projectCount || 0
            });

        } catch (err) {
            console.error('Error in fetchSubscription:', err);
        } finally {
            setLoading(false);
        }
    }, [session]);

    useEffect(() => {
        fetchSubscription();
    }, [fetchSubscription]);

    // Helper functions
    const canCreateProject = useCallback(() => {
        if (!limits) return false;
        return usage.projectCount < limits.max_projects;
    }, [limits, usage.projectCount]);

    const canUseTokens = useCallback((amount = 0) => {
        if (!limits) return false;
        return (usage.currentTokens + amount) <= limits.monthly_tokens;
    }, [limits, usage.currentTokens]);

    const canDeploy = useCallback((method) => {
        if (!limits) return false;
        if (method === 'download') return limits.can_deploy_download;
        if (method === 'domain') return limits.can_deploy_domain;
        return false;
    }, [limits]);

    const getTokensRemaining = useCallback(() => {
        if (!limits) return 0;
        return Math.max(0, limits.monthly_tokens - usage.currentTokens);
    }, [limits, usage.currentTokens]);

    const getTokensUsedPercentage = useCallback(() => {
        if (!limits || limits.monthly_tokens === 0) return 0;
        return Math.min(100, (usage.currentTokens / limits.monthly_tokens) * 100);
    }, [limits, usage.currentTokens]);

    const getResetDate = useCallback(() => {
        // No reset date for plans that don't reset monthly (e.g., Preview lifetime)
        if (limits?.resets_monthly === false) return null;
        if (!subscription?.current_period_end) return null;
        return new Date(subscription.current_period_end);
    }, [subscription, limits]);

    // Create subscription for new user
    const createSubscription = useCallback(async (plan) => {
        if (!session?.user?.id) return { error: 'Not authenticated' };

        try {
            const { data, error } = await supabase
                .from('subscriptions')
                .insert({
                    user_id: session.user.id,
                    plan: plan,
                    status: 'active',
                    current_period_start: new Date().toISOString(),
                    current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
                })
                .select()
                .single();

            if (error) {
                console.error('Error creating subscription:', error);
                return { error: error.message };
            }

            setSubscription(data);
            await fetchSubscription(); // Refresh all data
            return { data };
        } catch (err) {
            console.error('Error in createSubscription:', err);
            return { error: err.message };
        }
    }, [session, fetchSubscription]);

    // Memoized plan display info
    const planDisplayInfo = useMemo(() => {
        if (!subscription || !limits) return null;

        const tokenDisplayText = {
            'preview': 'Smaller generation limits',
            'basic': 'Standard generation limits',
            'pro': 'Generous generation limits'
        };

        return {
            name: limits.display_name,
            plan: subscription.plan,
            tokenDescription: tokenDisplayText[subscription.plan] || 'Generation limits',
            maxProjects: limits.max_projects,
            monthlyTokens: limits.monthly_tokens,
            priceText: limits.price_cents === 0 ? 'FREE' : `$${(limits.price_cents / 100).toFixed(2)}/mo`
        };
    }, [subscription, limits]);

    return {
        subscription,
        limits,
        usage,
        loading,
        planDisplayInfo,
        canCreateProject,
        canUseTokens,
        canDeploy,
        getTokensRemaining,
        getTokensUsedPercentage,
        getResetDate,
        createSubscription,
        refreshSubscription: fetchSubscription
    };
}

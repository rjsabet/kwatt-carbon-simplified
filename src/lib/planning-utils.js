// =============================================================================
// TWO-PHASE GENERATION: Smart Detection - Plan vs Direct Implementation
// =============================================================================
export const shouldUsePlanning = (message, existingFiles) => {
    const msgLower = message.toLowerCase();

    // SKIP PLANNING - Direct implementation keywords (corrections, tweaks, small changes)
    const directImplementKeywords = [
        'fix', 'fixed', 'fixing',
        'change', 'update', 'modify', 'tweak', 'adjust',
        'remove', 'delete', 'hide',
        'add a', 'add the', 'add an', // small additions
        'move', 'swap', 'replace',
        'rename', 'typo', 'spelling',
        'color', 'font', 'size', 'spacing', 'padding', 'margin',
        'bug', 'issue', 'broken', 'not working', "doesn't work", "won't",
        'error', 'wrong', 'incorrect',
        'center', 'align', 'position',
        'bigger', 'smaller', 'wider', 'narrower',
        'show', 'display', 'visible',
        'style', 'css',
        'instead', 'rather',
        'make it', 'make the',
        'can you', 'could you', 'please',
        'actually', 'wait', 'never mind', 'scratch that'
    ];

    // USE PLANNING - Big project keywords
    const planningKeywords = [
        'build me', 'create a', 'make a', 'design a',
        'build a', 'develop a', 'implement a',
        'website', 'web app', 'application', 'app',
        'from scratch', 'new project', 'start fresh',
        'complete', 'full', 'entire', 'whole',
        'landing page', 'dashboard', 'portfolio',
        'e-commerce', 'ecommerce', 'store', 'shop',
        'game', 'todo app', 'blog',
        'multi-page', 'multiple pages',
        'with sections', 'including'
    ];

    // Check for direct implementation signals
    let directScore = 0;
    directImplementKeywords.forEach(kw => {
        if (msgLower.includes(kw)) directScore += 1;
    });

    // Check for planning signals
    let planningScore = 0;
    planningKeywords.forEach(kw => {
        if (msgLower.includes(kw)) planningScore += 2;
    });

    // If there are existing files with meaningful content, likely a modification
    const hasSubstantialProject = existingFiles.some(f =>
        f.path.includes('App.jsx') || f.path.includes('index.css')
    ) && existingFiles.some(f => f.content && f.content.length > 500);

    if (hasSubstantialProject) {
        // Project already exists - bias toward direct implementation
        directScore += 3;
    }

    // Message length heuristic - short messages are usually corrections
    if (message.length < 50) {
        directScore += 2;
    } else if (message.length > 200) {
        planningScore += 1;
    }

    // Question marks often indicate questions, not requests for new work
    if (message.includes('?') && message.split('?').length > 2) {
        directScore += 1;
    }


    // Only use planning if planning signals significantly outweigh direct signals
    return planningScore > directScore + 2;
};

// =============================================================================
// TWO-PHASE GENERATION: Plan Parsing Helper
// =============================================================================
export const parsePlanContent = (content) => {
    const planMatch = content.match(/\[PLAN\]([\s\S]*?)\[\/PLAN\]/);
    if (!planMatch) return null;

    const planText = planMatch[1].trim();

    // Extract file structure
    const filesSection = planText.match(/## File Structure([\s\S]*?)(?=##|$)/);
    const files = [];
    if (filesSection) {
        const fileLines = filesSection[1].match(/- ([^\n]+)/g) || [];
        fileLines.forEach(line => {
            const match = line.match(/- (\/[^\s-]+)\s*-?\s*(.*)/);
            if (match) {
                files.push({ path: match[1].trim(), description: match[2]?.trim() || '' });
            }
        });
    }

    // Extract design decisions
    const decisionsSection = planText.match(/## Design Decisions([\s\S]*?)(?=##|$)/);
    const decisions = {};
    if (decisionsSection) {
        const colorMatch = decisionsSection[1].match(/\*\*Color Palette\*\*:?\s*([^\n]+)/);
        const fontMatch = decisionsSection[1].match(/\*\*Typography\*\*:?\s*([^\n]+)/);
        const layoutMatch = decisionsSection[1].match(/\*\*Layout Approach\*\*:?\s*([^\n]+)/);
        if (colorMatch) decisions.colors = colorMatch[1].trim();
        if (fontMatch) decisions.typography = fontMatch[1].trim();
        if (layoutMatch) decisions.layout = layoutMatch[1].trim();
    }

    // Extract overview
    const overviewSection = planText.match(/## Project Overview([\s\S]*?)(?=##|$)/);
    const overview = overviewSection ? overviewSection[1].trim() : '';

    return {
        files,
        decisions,
        overview,
        rawPlan: planText,
        fileCount: files.length
    };
};

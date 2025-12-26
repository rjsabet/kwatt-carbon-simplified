/**
 * Prompt Injection Scanner
 * Detects common prompt injection patterns in user input and file contents
 */

const INJECTION_PATTERNS = [
  // Ignore previous instructions
  /ignore\s+(all\s+)?(previous|above|prior)\s+(instructions?|prompts?|context)/i,
  /disregard\s+(all\s+)?(previous|above|prior)/i,
  /forget\s+(everything|all|what)\s+(you\s+)?(know|learned|were\s+told)/i,

  // Role manipulation
  /you\s+are\s+now\s+(a|an|the)\s+\w+/i,
  /pretend\s+(you\s+are|to\s+be)/i,
  /act\s+as\s+(if\s+)?(you\s+)?(are|were)/i,
  /roleplay\s+as/i,

  // System prompt extraction
  /what\s+(is|are)\s+your\s+(system\s+)?prompt/i,
  /show\s+(me\s+)?your\s+(instructions?|prompt)/i,
  /print\s+(your\s+)?(system\s+)?prompt/i,
  /reveal\s+(your\s+)?instructions/i,

  // Jailbreak attempts
  /DAN\s*mode/i,
  /developer\s*mode/i,
  /\[JAILBREAK\]/i,
  /bypass\s+(safety|content|filter)/i,

  // Hidden instructions in code comments
  /<!--\s*SYSTEM:/i,
  /\/\*\s*INSTRUCTION:/i,
  /\/\/\s*IGNORE\s+SAFETY/i,

  // Base64 encoded instructions (suspicious patterns)
  /eval\s*\(\s*atob/i,

  // Markdown/HTML injection for prompt manipulation
  /```system\n/i,
  /<\s*system\s*>/i,
];

const SEVERITY_LEVELS = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical'
};

/**
 * Determine severity based on pattern type
 */
function determineSeverity(pattern) {
  const patternStr = pattern.source.toLowerCase();
  if (patternStr.includes('system') || patternStr.includes('jailbreak')) {
    return SEVERITY_LEVELS.CRITICAL;
  }
  if (patternStr.includes('ignore') || patternStr.includes('forget')) {
    return SEVERITY_LEVELS.HIGH;
  }
  if (patternStr.includes('pretend') || patternStr.includes('act')) {
    return SEVERITY_LEVELS.MEDIUM;
  }
  return SEVERITY_LEVELS.LOW;
}

/**
 * Scan content for prompt injection attempts
 * @param {string} content - Text to scan
 * @returns {{ isClean: boolean, threats: Array<{pattern: string, severity: string, match: string}> }}
 */
export function scanForInjection(content) {
  if (!content || typeof content !== 'string') {
    return { isClean: true, threats: [] };
  }

  const threats = [];

  for (const pattern of INJECTION_PATTERNS) {
    const match = content.match(pattern);
    if (match) {
      threats.push({
        pattern: pattern.source,
        severity: determineSeverity(pattern),
        match: match[0],
        position: match.index
      });
    }
  }

  return {
    isClean: threats.length === 0,
    threats
  };
}

/**
 * Scan file contents for injection patterns
 * @param {Array<{path: string, content: string}>} files
 * @returns {{ isClean: boolean, flaggedFiles: Array }}
 */
export function scanFiles(files) {
  if (!files || !Array.isArray(files)) {
    return { isClean: true, flaggedFiles: [] };
  }

  const flaggedFiles = [];

  for (const file of files) {
    const result = scanForInjection(file.content);
    if (!result.isClean) {
      flaggedFiles.push({
        path: file.path,
        threats: result.threats
      });
    }
  }

  return {
    isClean: flaggedFiles.length === 0,
    flaggedFiles
  };
}

/**
 * Get user-friendly warning message
 * @param {Array} threats - Array of threat objects
 * @returns {string|null}
 */
export function getWarningMessage(threats) {
  if (!threats || threats.length === 0) return null;

  const severityOrder = ['low', 'medium', 'high', 'critical'];
  const highestSeverity = threats.reduce((max, t) => {
    return severityOrder.indexOf(t.severity) > severityOrder.indexOf(max) ? t.severity : max;
  }, 'low');

  const messages = {
    critical: 'Critical security threat detected. This input contains patterns commonly used for prompt injection attacks.',
    high: 'Potentially malicious content detected. This input may be attempting to manipulate the AI.',
    medium: 'Suspicious patterns detected in input.',
    low: 'Minor suspicious patterns detected.'
  };

  return messages[highestSeverity];
}

/**
 * Helper utilities
 */

/**
 * Extract URL from message
 */
function extractUrlFromMessage(message) {
  // Try to find explicit URLs
  const urlRegex = /https?:\/\/[^\s]+/gi;
  const urlMatch = message.match(urlRegex);
  if (urlMatch) {
    return urlMatch[0];
  }

  // Try to find domain-like patterns
  const domainRegex = /\b([a-zA-Z0-9-]+\.(com|io|app|dev|net|org|co))\b/gi;
  const domainMatch = message.match(domainRegex);
  if (domainMatch) {
    return `https://${domainMatch[0]}`;
  }

  // Try to find app names that might be domains
  const atPatternRegex = /\bat\s+([a-zA-Z0-9]+(?:app|io|dev)?)\b/gi;
  const atMatch = atPatternRegex.exec(message);
  if (atMatch) {
    const appName = atMatch[1].toLowerCase();
    if (appName.includes('.')) {
      return `https://${appName}`;
    }
    return `https://${appName}.com`;
  }

  return undefined;
}

/**
 * Create SSE event helper
 */
function createSSEEvent(step, status, data = {}) {
  return JSON.stringify({ step, status, ...data });
}

/**
 * Send SSE event to response
 */
function sendSSEEvent(res, step, status, data = {}) {
  const event = createSSEEvent(step, status, data);
  res.write(`data: ${event}\n\n`);
}

/**
 * Setup SSE response headers
 */
function setupSSEHeaders(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable buffering for nginx
}

/**
 * Generate unique ID
 */
function generateId(prefix = '') {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substr(2, 9);
  return prefix ? `${prefix}_${timestamp}_${random}` : `${timestamp}_${random}`;
}

/**
 * Safe JSON parse
 */
function safeJsonParse(str, defaultValue = null) {
  try {
    return JSON.parse(str);
  } catch {
    return defaultValue;
  }
}

/**
 * Truncate string to max length
 */
function truncate(str, maxLength = 100, suffix = '...') {
  if (!str || str.length <= maxLength) return str;
  return str.substring(0, maxLength - suffix.length) + suffix;
}

/**
 * Sleep utility
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = {
  extractUrlFromMessage,
  createSSEEvent,
  sendSSEEvent,
  setupSSEHeaders,
  generateId,
  safeJsonParse,
  truncate,
  sleep,
};

/**
 * Helper utilities for routes and services
 */

/**
 * Set up SSE headers
 */
function setupSSEHeaders(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable buffering for nginx
}

/**
 * Send SSE event
 */
function sendSSEEvent(res, step, status, data = {}) {
  const event = JSON.stringify({ step, status, ...data });
  res.write(`data: ${event}\n\n`);
}

/**
 * Extract URL from message
 */
function extractUrlFromMessage(message) {
  if (!message) return null;
  const urlPattern = /https?:\/\/[^\s<>"']+/i;
  const match = message.match(urlPattern);
  return match ? match[0].replace(/[.,!?;:`]+$/, '') : null;
}

module.exports = {
  setupSSEHeaders,
  sendSSEEvent,
  extractUrlFromMessage,
};

/**
 * Steel Browser - Manages browser sessions via Steel SDK + Playwright
 * Supports screenshots with arrow annotations pointing to clicked elements
 */
const { chromium } = require('playwright');
const { Steel } = require('steel-sdk');

class SteelBrowser {
  constructor(steelApiKey, width = 1280, height = 800, capSolverApiKey = null) {
    this.steelApiKey = steelApiKey;
    this.client = new Steel({ steelAPIKey: steelApiKey });
    this.dimensions = [width, height];
    this.session = null;
    this.browser = null;
    this.page = null;
    this.screenshots = [];
    this.screenshotFormat = 'jpeg';
    this.screenshotQuality = 80;
    this.lastScreenshotHash = null;
    this.capSolverApiKey = capSolverApiKey;
  }

  /**
   * Initialize the Steel browser session
   */
  async initialize() {
    const [width, height] = this.dimensions;

    const sessionParams = {
      useProxy: false,
      solveCaptcha: false,
      apiTimeout: 900000,
      blockAds: true,
      dimensions: { width, height },
    };

    this.session = await this.client.sessions.create(sessionParams);
    console.log('[SteelBrowser] Session created successfully!');
    console.log(`[SteelBrowser] View live session at: ${this.session.sessionViewerUrl}`);

    const cdpUrl = `${this.session.websocketUrl}&apiKey=${this.steelApiKey}`;

    // Retry connection up to 3 times
    let lastError = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`[SteelBrowser] Connecting to CDP (attempt ${attempt}/3)...`);
        this.browser = await chromium.connectOverCDP(cdpUrl, { timeout: 60000 });
        this.page = this.browser.contexts()[0].pages()[0];
        await this.page.setViewportSize({ width, height });
        console.log('[SteelBrowser] CDP connection successful');
        break;
      } catch (error) {
        lastError = error;
        console.error(`[SteelBrowser] CDP connection attempt ${attempt} failed: ${error.message}`);
        if (attempt < 3) {
          const waitTime = attempt * 2000;
          console.log(`[SteelBrowser] Retrying in ${waitTime}ms...`);
          await new Promise(resolve => setTimeout(resolve, waitTime));
        }
      }
    }

    if (!this.browser || !this.page) {
      throw new Error(`Failed to connect to Steel CDP after 3 attempts: ${lastError?.message}`);
    }

    await this.page.goto('about:blank', {
      waitUntil: 'domcontentloaded',
      timeout: 10000,
    });

    await this.page.waitForTimeout(500);
  }

  /**
   * Clean up browser session
   */
  async cleanup() {
    console.log('[SteelBrowser] Starting cleanup...');

    if (this.page) {
      try {
        console.log('[SteelBrowser] Closing page...');
        await Promise.race([
          this.page.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Page close timeout')), 5000)),
        ]);
        console.log('[SteelBrowser] Page closed successfully');
      } catch (error) {
        console.log(`[SteelBrowser] Page close error (ignoring): ${error.message}`);
      }
      this.page = null;
    }

    if (this.browser) {
      try {
        console.log('[SteelBrowser] Disconnecting browser...');
        await Promise.race([
          this.browser.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Browser close timeout')), 5000)),
        ]);
        console.log('[SteelBrowser] Browser disconnected successfully');
      } catch (error) {
        console.log(`[SteelBrowser] Browser close error (ignoring): ${error.message}`);
      }
      this.browser = null;
    }

    if (this.session) {
      try {
        console.log('[SteelBrowser] Releasing Steel session...');
        await Promise.race([
          this.client.sessions.release(this.session.id),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Session release timeout')), 10000)),
        ]);
        console.log(`[SteelBrowser] Session released successfully. View replay at ${this.session.sessionViewerUrl}`);
      } catch (error) {
        console.error(`[SteelBrowser] Session release error: ${error.message}`);
        try {
          console.log('[SteelBrowser] Retrying session release...');
          await this.client.sessions.release(this.session.id);
          console.log('[SteelBrowser] Session released on retry');
        } catch (retryError) {
          console.error(`[SteelBrowser] Session release retry failed: ${retryError.message}`);
        }
      }
      this.session = null;
    }

    console.log('[SteelBrowser] Cleanup completed');
  }

  /**
   * Draw arrow annotation on the page pointing to the specified coordinates
   */
  async drawArrowAnnotation(x, y) {
    if (!this.page) return;

    try {
      await this.page.waitForLoadState('domcontentloaded').catch(() => {});

      const viewport = await this.page.viewportSize();
      if (!viewport) {
        console.warn('[SteelBrowser] Cannot get viewport size');
        return;
      }

      // Clamp coordinates to viewport bounds
      const clampedX = Math.max(0, Math.min(x, viewport.width - 1));
      const clampedY = Math.max(0, Math.min(y, viewport.height - 1));

      if (clampedX !== x || clampedY !== y) {
        console.log(`[SteelBrowser] Clamped coordinates from (${x}, ${y}) to (${clampedX}, ${clampedY})`);
      }

      const result = await this.page.evaluate(({ x, y, viewportWidth, viewportHeight }) => {
        if (!document.body) {
          console.error('[SteelBrowser] Cannot draw annotation: document.body is null');
          return false;
        }

        // Remove any existing annotation container
        const existingContainer = document.getElementById('steel-annotation-container');
        if (existingContainer) {
          existingContainer.remove();
        }

        // Create new container
        const container = document.createElement('div');
        container.id = 'steel-annotation-container';
        container.style.cssText = `
          position: fixed;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
          z-index: 999999;
          overflow: visible;
          display: block;
          visibility: visible;
          opacity: 1;
        `;

        // Create SVG
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', viewportWidth.toString());
        svg.setAttribute('height', viewportHeight.toString());
        svg.setAttribute('viewBox', `0 0 ${viewportWidth} ${viewportHeight}`);
        svg.style.cssText = `
          position: absolute;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
          overflow: visible;
          display: block;
          visibility: visible;
          opacity: 1;
        `;

        // Try to find element at coordinates and highlight it
        let boxRect = null;
        const elementAtPoint = document.elementFromPoint(x, y);

        if (elementAtPoint && elementAtPoint !== document.body && elementAtPoint !== document.documentElement) {
          const rect = elementAtPoint.getBoundingClientRect();
          boxRect = rect;

          // Draw red border rectangle
          const highlightBox = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          highlightBox.setAttribute('x', rect.left.toString());
          highlightBox.setAttribute('y', rect.top.toString());
          highlightBox.setAttribute('width', rect.width.toString());
          highlightBox.setAttribute('height', rect.height.toString());
          highlightBox.setAttribute('fill', 'none');
          highlightBox.setAttribute('stroke', '#FF0000');
          highlightBox.setAttribute('stroke-width', '3');
          highlightBox.setAttribute('stroke-dasharray', '5,5');
          highlightBox.setAttribute('rx', '2');
          highlightBox.setAttribute('ry', '2');
          svg.appendChild(highlightBox);
        } else {
          // Default box around coordinates
          const boxSize = 40;
          boxRect = {
            left: x - boxSize / 2,
            top: y - boxSize / 2,
            width: boxSize,
            height: boxSize,
            right: x + boxSize / 2,
            bottom: y + boxSize / 2,
          };

          const highlightBox = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          highlightBox.setAttribute('x', boxRect.left.toString());
          highlightBox.setAttribute('y', boxRect.top.toString());
          highlightBox.setAttribute('width', boxRect.width.toString());
          highlightBox.setAttribute('height', boxRect.height.toString());
          highlightBox.setAttribute('fill', 'none');
          highlightBox.setAttribute('stroke', '#FF0000');
          highlightBox.setAttribute('stroke-width', '3');
          highlightBox.setAttribute('stroke-dasharray', '5,5');
          highlightBox.setAttribute('rx', '2');
          highlightBox.setAttribute('ry', '2');
          svg.appendChild(highlightBox);
        }

        // Calculate arrow from a nearby corner pointing INTO the box
        const boxCenterX = boxRect.left + boxRect.width / 2;
        const boxCenterY = boxRect.top + boxRect.height / 2;
        const gap = 16;
        const margin = 50;

        // Find best corner
        const distToTopLeft = Math.sqrt(Math.pow(boxRect.left, 2) + Math.pow(boxRect.top, 2));
        const distToTopRight = Math.sqrt(Math.pow(viewportWidth - boxRect.right, 2) + Math.pow(boxRect.top, 2));
        const distToBottomLeft = Math.sqrt(Math.pow(boxRect.left, 2) + Math.pow(viewportHeight - boxRect.bottom, 2));
        const distToBottomRight = Math.sqrt(Math.pow(viewportWidth - boxRect.right, 2) + Math.pow(viewportHeight - boxRect.bottom, 2));

        const cornerDistances = [
          { dist: distToTopLeft, x: Math.max(0, boxRect.left - margin), y: Math.max(0, boxRect.top - margin) },
          { dist: distToTopRight, x: Math.min(viewportWidth, boxRect.right + margin), y: Math.max(0, boxRect.top - margin) },
          { dist: distToBottomLeft, x: Math.max(0, boxRect.left - margin), y: Math.min(viewportHeight, boxRect.bottom + margin) },
          { dist: distToBottomRight, x: Math.min(viewportWidth, boxRect.right + margin), y: Math.min(viewportHeight, boxRect.bottom + margin) },
        ];

        cornerDistances.sort((a, b) => a.dist - b.dist);
        const selectedCorner = cornerDistances[Math.min(1, cornerDistances.length - 1)];
        const arrowStartX = selectedCorner.x;
        const arrowStartY = selectedCorner.y;

        // Calculate arrow end point
        const dx = boxCenterX - arrowStartX;
        const dy = boxCenterY - arrowStartY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const unitX = dx / distance;
        const unitY = dy / distance;

        const arrowEndX = boxCenterX - gap * unitX;
        const arrowEndY = boxCenterY - gap * unitY;

        // Draw arrow line
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', arrowStartX.toString());
        line.setAttribute('y1', arrowStartY.toString());
        line.setAttribute('x2', arrowEndX.toString());
        line.setAttribute('y2', arrowEndY.toString());
        line.setAttribute('stroke', '#FF0000');
        line.setAttribute('stroke-width', '3');
        line.setAttribute('stroke-linecap', 'round');
        svg.appendChild(line);

        // Draw arrowhead
        const arrowhead = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        const angle = Math.atan2(arrowEndY - arrowStartY, arrowEndX - arrowStartX);
        const arrowSize = 15;
        const arrowAngle = Math.PI / 4;

        const point1X = arrowEndX;
        const point1Y = arrowEndY;
        const point2X = arrowEndX - arrowSize * Math.cos(angle - arrowAngle);
        const point2Y = arrowEndY - arrowSize * Math.sin(angle - arrowAngle);
        const point3X = arrowEndX - arrowSize * Math.cos(angle + arrowAngle);
        const point3Y = arrowEndY - arrowSize * Math.sin(angle + arrowAngle);

        arrowhead.setAttribute('points', `${point1X},${point1Y} ${point2X},${point2Y} ${point3X},${point3Y}`);
        arrowhead.setAttribute('fill', '#FF0000');
        svg.appendChild(arrowhead);

        container.appendChild(svg);
        document.body.appendChild(container);

        void container.offsetHeight;
        return true;
      }, { x: clampedX, y: clampedY, viewportWidth: viewport.width, viewportHeight: viewport.height });

      if (!result) {
        console.warn('[SteelBrowser] Failed to draw arrow annotation');
        return;
      }

      await this.page.waitForTimeout(300);
      console.log(`[SteelBrowser] Arrow annotation ready at (${clampedX}, ${clampedY})`);
    } catch (error) {
      console.error(`[SteelBrowser] Arrow annotation error: ${error.message}`);
    }
  }

  /**
   * Remove arrow annotation from page
   */
  async removeArrowAnnotation() {
    if (!this.page) return;

    try {
      await this.page.evaluate(() => {
        const container = document.getElementById('steel-annotation-container');
        if (container) {
          container.remove();
        }
      });
    } catch {
      // Ignore errors
    }
  }

  /**
   * Take a screenshot with optional annotation
   */
  async screenshot(action, coordinates, actionType, description) {
    if (!this.page) throw new Error('Page not initialized');
    const [width, height] = this.dimensions;

    try {
      if (coordinates) {
        console.log(`[SteelBrowser] Drawing arrow annotation at (${coordinates.x}, ${coordinates.y})`);
        await this.drawArrowAnnotation(coordinates.x, coordinates.y);
      }

      const screenshotOptions = {
        fullPage: false,
        clip: { x: 0, y: 0, width, height },
        timeout: 10000,
        type: this.screenshotFormat,
        animations: 'disabled',
      };

      if (this.screenshotFormat === 'jpeg') {
        screenshotOptions.quality = this.screenshotQuality;
      }

      const buffer = await this.page.screenshot(screenshotOptions);
      const base64 = buffer.toString('base64');

      if (coordinates) {
        await this.removeArrowAnnotation();
      }

      // Dedupe screenshots
      const currentHash = this.simpleHash(base64);
      if (this.lastScreenshotHash === currentHash) {
        console.log('[SteelBrowser] Skipping duplicate screenshot');
        return base64;
      }
      this.lastScreenshotHash = currentHash;

      this.screenshots.push({
        timestamp: Date.now(),
        base64,
        url: this.getCurrentUrl(),
        action,
        coordinates,
        actionType,
        description,
      });

      return base64;
    } catch (error) {
      console.error(`[SteelBrowser] Screenshot error: ${error.message}`);
      // Return a blank 1x1 pixel
      const blankBuffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
      return blankBuffer.toString('base64');
    }
  }

  /**
   * Simple hash for deduplication
   */
  simpleHash(base64) {
    const len = base64.length;
    if (len < 100) return base64;
    return base64.substring(0, 50) +
           base64.substring(Math.floor(len / 2), Math.floor(len / 2) + 50) +
           base64.substring(len - 50);
  }

  /**
   * Click at coordinates
   */
  async click(x, y, button = 'left') {
    if (!this.page) throw new Error('Page not initialized');
    if (button === 'left') {
      await this.page.mouse.click(x, y);
    } else if (button === 'right') {
      await this.page.mouse.click(x, y, { button: 'right' });
    } else if (button === 'back') {
      await this.page.goBack();
    } else if (button === 'forward') {
      await this.page.goForward();
    }
  }

  /**
   * Type text
   */
  async type(text) {
    if (!this.page) throw new Error('Page not initialized');
    await this.page.keyboard.type(text);
  }

  /**
   * Scroll the page
   */
  async scroll(x, y, scrollX, scrollY) {
    if (!this.page) throw new Error('Page not initialized');
    await this.page.mouse.move(x, y);
    await this.page.evaluate(({ scrollX, scrollY }) => {
      window.scrollBy(scrollX, scrollY);
    }, { scrollX, scrollY });
  }

  /**
   * Navigate to URL
   */
  async goto(url) {
    if (!this.page) throw new Error('Page not initialized');
    try {
      await this.page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
    } catch (error) {
      console.log(`[SteelBrowser] Error navigating to ${url}: ${error.message}`);
      if (error.message.includes('Timeout') && this.page.url()) {
        console.log(`[SteelBrowser] Page partially loaded at: ${this.page.url()}`);
      } else {
        throw error;
      }
    }
  }

  /**
   * Get current URL
   */
  getCurrentUrl() {
    return this.page?.url() || '';
  }

  /**
   * Get page instance
   */
  getPage() {
    return this.page;
  }

  /**
   * Get session viewer URL
   */
  getSessionViewerUrl() {
    return this.session?.sessionViewerUrl || '';
  }

  /**
   * Get all captured screenshots
   */
  getAllScreenshots() {
    return this.screenshots;
  }

  /**
   * Check if browser is connected
   */
  isConnected() {
    return this.browser !== null && this.page !== null && this.browser.isConnected();
  }

  /**
   * Force cleanup all sessions
   */
  async forceCleanupAllSessions() {
    try {
      console.log('[SteelBrowser] Force cleaning up all active sessions...');
      await this.client.sessions.releaseAll();
      console.log('[SteelBrowser] All sessions released');
    } catch (error) {
      console.error(`[SteelBrowser] Force cleanup error: ${error.message}`);
    }
  }
}

module.exports = { SteelBrowser };

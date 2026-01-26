/**
 * Screenshot Service - Handles browser-based screenshot generation using Claude Computer Use
 */
const OpenAI = require('openai');
const config = require('../config');
const { getStorageBucket } = require('../config/firebase');
const { SteelBrowser, ClaudeAgent } = require('../lib');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Plan screenshots based on research findings
 */
async function planScreenshotsFromResearch(researchData, userMessage, websiteUrl) {
  console.log('[ScreenshotService] Planning screenshots from research...');

  const planningPrompt = `Based on the research findings below, determine what screenshots are needed for a step-by-step guide.

User Request: ${userMessage}

Research Findings:
${researchData.findings.substring(0, 3000)}

${researchData.codebaseAnalysis ? `\nCodebase Analysis:\n${researchData.codebaseAnalysis.summary.substring(0, 1000)}` : ''}

Website URL: ${websiteUrl}

Analyze the research and identify 3-5 key steps that would benefit from screenshots. For each step, provide:
1. Step description (what the user needs to do)
2. What should be visible in the screenshot
3. Where in the process this screenshot belongs

Return a JSON array of screenshot plans, each with:
- stepNumber: number
- description: string (what step this is)
- action: string (what action to capture)
- context: string (what should be visible)

Example:
[
  {
    "stepNumber": 1,
    "description": "Navigate to registration page",
    "action": "Show the homepage with registration button visible",
    "context": "Homepage with sign-up or registration button"
  }
]`;

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are an expert at planning visual documentation. Analyze research and determine what screenshots are needed for a step-by-step guide. Return only valid JSON.' },
        { role: 'user', content: planningPrompt },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 1000,
    });

    const planText = response.choices[0].message.content;
    const planData = JSON.parse(planText);

    const plans = Array.isArray(planData) ? planData : (planData.screenshots || planData.plans || []);

    console.log(`[ScreenshotService] Planned ${plans.length} screenshots`);
    return plans;
  } catch (error) {
    console.error('[ScreenshotService] Error planning screenshots:', error);
    return [{
      stepNumber: 1,
      description: 'Main page view',
      action: 'Capture the main page',
      context: 'Homepage or main interface',
    }];
  }
}

/**
 * Generate browser automation prompt for Claude
 */
async function generateBrowserPrompt(userMessage, websiteUrl) {
  const systemPrompt = `You are an expert at creating SIMPLE and FOCUSED browser automation prompts for screenshot capture.

CRITICAL REQUIREMENTS:
- Keep the workflow SHORT (maximum 5-6 steps)
- Focus ONLY on the most important UI screens
- Avoid complex form filling - just navigate and capture key screens
- Each step should take < 5 seconds to complete
- Prioritize speed and reliability over completeness

The browser automation tool can:
- Navigate to URLs
- Click on buttons and links
- Scroll the page
- Take screenshots

Your prompt should include:
1. The starting URL
2. 3-5 key navigation steps to show the workflow
3. Screenshot capture points

Keep it SIMPLE and FAST.`;

  const userPrompt = `Create a SIMPLE browser automation prompt to demonstrate: "${userMessage}"

**Target URL:** ${websiteUrl}

Create a SHORT automation prompt (max 5-6 steps) that:
1. Navigates to the starting page and takes a screenshot
2. Finds and clicks on the main registration/action button
3. Takes 2-3 screenshots of key screens in the workflow
4. Avoids complex form filling (just show the forms, don't fill them)
5. Completes in under 60 seconds

IMPORTANT: Keep it simple! Just navigate and capture screens. Don't fill out entire forms or handle edge cases.

Return ONLY the browser automation prompt.`;

  const Anthropic = require('@anthropic-ai/sdk');
  const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 800,
    messages: [{ role: 'user', content: userPrompt }],
    system: systemPrompt,
  });

  const textContent = response.content.find(block => block.type === 'text');
  return textContent?.text || '';
}

/**
 * Upload screenshot to Firebase Storage
 */
async function uploadScreenshotToFirebase(base64Image, filename) {
  try {
    const bucket = getStorageBucket();
    const imageBuffer = Buffer.from(base64Image, 'base64');
    const filePath = `browser-screenshots/${filename}`;
    const file = bucket.file(filePath);

    await file.save(imageBuffer, {
      metadata: {
        contentType: 'image/jpeg',
        cacheControl: 'public, max-age=31536000',
      },
    });

    await file.makePublic();
    const publicUrl = `https://storage.googleapis.com/${bucket.name}/${filePath}`;

    console.log(`[ScreenshotService] Screenshot uploaded: ${publicUrl}`);
    return publicUrl;
  } catch (error) {
    console.error('[ScreenshotService] Error uploading screenshot:', error);
    throw error;
  }
}

/**
 * Generate alt text from screenshot using GPT-4 Vision
 */
async function generateAltTextFromScreenshot(imageDataUrl, url, context) {
  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Analyze this screenshot from ${url}. Context: ${context}. Generate a concise, descriptive alt text (max 150 characters) that describes what's visible in the screenshot, focusing on UI elements, content, and key visual information. The alt text should be suitable for documentation.`,
            },
            {
              type: 'image_url',
              image_url: { url: imageDataUrl },
            },
          ],
        },
      ],
      max_tokens: 200,
    });

    const altText = response.choices[0].message.content?.trim() || `Screenshot of ${url}`;
    return altText.substring(0, 150);
  } catch (error) {
    console.error('[ScreenshotService] Error generating alt text:', error);
    return `Screenshot of ${url}`;
  }
}

/**
 * Execute browser automation using Steel Browser + Claude Agent
 */
async function executeBrowserAutomation(prompt) {
  let browser = null;

  try {
    console.log('[ScreenshotService] Starting browser automation...');

    const steelApiKey = config.steel.apiKey;
    const anthropicApiKey = config.anthropic.apiKey;

    if (!steelApiKey) {
      return {
        success: false,
        error: 'STEEL_API_KEY is not configured',
      };
    }

    if (!anthropicApiKey) {
      return {
        success: false,
        error: 'ANTHROPIC_API_KEY is not configured',
      };
    }

    // Initialize browser
    console.log('[ScreenshotService] Initializing Steel browser...');
    browser = new SteelBrowser(steelApiKey, 1280, 800, config.capSolver.apiKey);
    await browser.initialize();
    console.log('[ScreenshotService] Browser initialized');
    console.log(`[ScreenshotService] Session viewer: ${browser.getSessionViewerUrl()}`);

    // Extract URL from prompt and pre-navigate
    const urlMatch = prompt.match(/https?:\/\/[^\s"`]+/i);
    if (urlMatch) {
      const targetUrl = urlMatch[0].replace(/[.,!?;:`]+$/, '');
      console.log(`[ScreenshotService] Pre-navigating to: ${targetUrl}`);
      try {
        await browser.goto(targetUrl);
        const page = browser.getPage();
        if (page) {
          await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        console.log(`[ScreenshotService] Pre-navigation complete: ${browser.getCurrentUrl()}`);
      } catch (navError) {
        console.warn('[ScreenshotService] Pre-navigation failed:', navError);
      }
    }

    // Execute task with Claude agent
    console.log('[ScreenshotService] Starting Claude agent...');
    const agent = new ClaudeAgent(anthropicApiKey, browser);
    const result = await agent.executeTask(prompt, 15);
    console.log(`[ScreenshotService] Task completed: ${result.substring(0, 100)}...`);

    // Get all screenshots
    const allScreenshots = browser.getAllScreenshots();
    console.log(`[ScreenshotService] Total screenshots captured: ${allScreenshots.length}`);

    // Filter to only valid annotated screenshots
    const annotatedScreenshots = allScreenshots.filter(s => {
      if (!s.coordinates) return false;
      const url = s.url || '';
      if (url === 'about:blank' || url === '' || url === 'chrome://newtab/') {
        return false;
      }
      return true;
    });
    console.log(`[ScreenshotService] Valid annotated screenshots: ${annotatedScreenshots.length}`);

    // Build step flow
    const stepFlow = annotatedScreenshots.slice(0, 10).map((screenshot, index) => ({
      step: index + 1,
      timestamp: screenshot.timestamp,
      url: screenshot.url,
      actionType: screenshot.actionType || 'unknown',
      description: screenshot.description || screenshot.action || 'Action',
      coordinates: screenshot.coordinates,
      imageUrl: `data:image/jpeg;base64,${screenshot.base64}`,
    }));

    const screenshots = annotatedScreenshots.slice(0, 10).map(s => ({
      timestamp: s.timestamp,
      url: s.url,
      action: s.action || '',
      image: s.base64,
      coordinates: s.coordinates,
      actionType: s.actionType,
      description: s.description || '',
    }));

    return {
      success: true,
      screenshots,
      stepFlow,
      sessionViewerUrl: browser.getSessionViewerUrl(),
    };

  } catch (error) {
    console.error('[ScreenshotService] Browser automation error:', error);

    const screenshots = browser?.getAllScreenshots() || [];
    const annotatedScreenshots = screenshots.filter(s => {
      if (!s.coordinates) return false;
      const url = s.url || '';
      if (url === 'about:blank' || url === '' || url === 'chrome://newtab/') return false;
      return true;
    });

    const stepFlow = annotatedScreenshots.map((screenshot, index) => ({
      step: index + 1,
      timestamp: screenshot.timestamp,
      url: screenshot.url,
      actionType: screenshot.actionType || 'unknown',
      description: screenshot.description || screenshot.action || 'Action',
      coordinates: screenshot.coordinates,
      imageUrl: `data:image/jpeg;base64,${screenshot.base64}`,
    }));

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      screenshots: annotatedScreenshots.map(s => ({
        timestamp: s.timestamp,
        url: s.url,
        action: s.action || '',
        image: s.base64,
        coordinates: s.coordinates,
        actionType: s.actionType,
        description: s.description || '',
      })),
      stepFlow,
      sessionViewerUrl: browser?.getSessionViewerUrl(),
    };

  } finally {
    if (browser) {
      console.log('[ScreenshotService] Cleaning up browser...');
      try {
        await browser.cleanup();
        console.log('[ScreenshotService] Browser cleanup completed');
      } catch (cleanupError) {
        console.error('[ScreenshotService] Browser cleanup error:', cleanupError);
      }
    }
  }
}

/**
 * Generate screenshots from research findings
 */
async function generateScreenshotsFromResearch(researchData, userMessage, articleTitle, websiteUrl, sendEvent = null) {
  console.log('[ScreenshotService] Generating screenshots based on research findings...');

  if (!websiteUrl) {
    console.log('[ScreenshotService] No website URL provided for screenshots');
    return [];
  }

  // Plan screenshots
  if (sendEvent) {
    sendEvent('screenshots', 'progress', { step: 'planning', message: 'Planning screenshots from research...' });
  }

  const screenshotPlan = await planScreenshotsFromResearch(researchData, userMessage, websiteUrl);

  if (screenshotPlan.length === 0) {
    console.log('[ScreenshotService] No screenshots planned from research');
    return [];
  }

  if (sendEvent) {
    sendEvent('screenshots', 'progress', {
      subStep: 'planning',
      message: `Planned ${screenshotPlan.length} screenshots`,
      progressStatus: 'complete',
      data: { count: screenshotPlan.length, steps: screenshotPlan.map(p => p.description) },
    });
  }

  // Check for Steel API key
  if (!config.steel.apiKey) {
    console.warn('[ScreenshotService] STEEL_API_KEY not configured, using fallback');
    return screenshotPlan.map((plan, index) => ({
      url: websiteUrl,
      label: plan.description || `Screenshot ${index + 1}`,
      altText: plan.context || `Screenshot of ${websiteUrl}`,
      context: plan.action || '',
      step: plan.stepNumber || (index + 1),
      note: 'Screenshot capture requires STEEL_API_KEY configuration',
    }));
  }

  // Generate browser prompt
  const browserPrompt = await generateBrowserPrompt(userMessage, websiteUrl);

  // Execute browser automation
  if (sendEvent) {
    sendEvent('screenshots', 'progress', { step: 'capturing', message: 'Capturing screenshots...' });
  }

  const automationResult = await executeBrowserAutomation(browserPrompt);

  if (!automationResult.success || !automationResult.stepFlow || automationResult.stepFlow.length === 0) {
    console.warn('[ScreenshotService] Browser automation failed or returned no screenshots');
    return screenshotPlan.map((plan, index) => ({
      url: websiteUrl,
      label: plan.description || `Screenshot ${index + 1}`,
      altText: plan.context || `Screenshot of ${websiteUrl}`,
      context: plan.action || '',
      step: plan.stepNumber || (index + 1),
      note: `Screenshot capture failed: ${automationResult.error || 'Unknown error'}`,
    }));
  }

  // Upload screenshots to Firebase Storage
  const screenshots = [];
  for (let i = 0; i < automationResult.stepFlow.length; i++) {
    const step = automationResult.stepFlow[i];
    try {
      let base64Data = '';
      if (step.imageUrl.startsWith('data:image/')) {
        base64Data = step.imageUrl.split(',')[1];
      } else {
        base64Data = step.imageUrl;
      }

      const filename = `screenshot_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 9)}.jpg`;
      const publicUrl = await uploadScreenshotToFirebase(base64Data, filename);

      // Generate alt text
      const dataUrl = `data:image/jpeg;base64,${base64Data}`;
      const altText = await generateAltTextFromScreenshot(dataUrl, step.url, step.description);

      screenshots.push({
        url: publicUrl,
        label: step.description || `Step ${step.step}`,
        altText: altText,
        context: step.actionType || '',
        step: step.step,
        actionDescription: step.description,
      });

      if (sendEvent) {
        sendEvent('screenshots', 'progress', {
          subStep: 'capturing',
          message: `Screenshot ${i + 1}/${automationResult.stepFlow.length} captured`,
          progressStatus: 'in_progress',
          data: { current: i + 1, total: automationResult.stepFlow.length, url: publicUrl },
        });
      }

      console.log(`[ScreenshotService] Screenshot ${i + 1} captured and uploaded`);
    } catch (error) {
      console.error(`[ScreenshotService] Error processing screenshot ${i + 1}:`, error);
    }
  }

  return screenshots;
}

module.exports = {
  planScreenshotsFromResearch,
  generateBrowserPrompt,
  uploadScreenshotToFirebase,
  generateAltTextFromScreenshot,
  executeBrowserAutomation,
  generateScreenshotsFromResearch,
};

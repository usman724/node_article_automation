/**
 * Screenshot Service - Handles browser-based screenshot generation using Claude Computer Use
 * Returns detailed structured responses with prompts, timing, and all automation data
 */
const OpenAI = require('openai');
const config = require('../config');
const { getStorageBucket } = require('../config/firebase');
const { SteelBrowser, ClaudeAgent } = require('../lib');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Plan screenshots based on research findings with detailed response
 */
async function planScreenshotsFromResearch(researchData, userMessage, websiteUrl) {
  const startTime = Date.now();
  console.log('[ScreenshotService] Planning screenshots from research...');

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    input: {
      userMessage,
      websiteUrl,
      researchFindings: researchData.findings?.substring(0, 500) + '...',
    },
    planning: {
      prompt: null,
      model: 'gpt-4o-mini',
      response: null,
      tokensUsed: null,
    },
    plans: [],
  };

  const planningPrompt = `Based on the research findings below, determine what screenshots are needed for a step-by-step guide.

User Request: ${userMessage}

Research Findings:
${researchData.findings?.substring(0, 3000) || 'No research findings'}

${researchData.analyses?.github ? `\nCodebase Analysis:\n${researchData.analyses.github.summary?.substring(0, 1000) || ''}` : ''}

Website URL: ${websiteUrl}

Analyze the research and identify 3-5 key steps that would benefit from screenshots. For each step, provide:
1. Step description (what the user needs to do)
2. What should be visible in the screenshot
3. Where in the process this screenshot belongs

Return a JSON object with a "screenshots" array, each with:
- stepNumber: number
- description: string (what step this is)
- action: string (what action to capture)
- context: string (what should be visible)

Example:
{
  "screenshots": [
    {
      "stepNumber": 1,
      "description": "Navigate to registration page",
      "action": "Show the homepage with registration button visible",
      "context": "Homepage with sign-up or registration button"
    }
  ]
}`;

  result.planning.prompt = planningPrompt;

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
    result.planning.response = planText;
    result.planning.tokensUsed = {
      prompt: response.usage?.prompt_tokens,
      completion: response.usage?.completion_tokens,
      total: response.usage?.total_tokens,
    };

    const planData = JSON.parse(planText);
    result.plans = Array.isArray(planData) ? planData : (planData.screenshots || planData.plans || []);

    console.log(`[ScreenshotService] Planned ${result.plans.length} screenshots`);
  } catch (error) {
    console.error('[ScreenshotService] Error planning screenshots:', error);
    result.success = false;
    result.error = error.message;
    result.plans = [{
      stepNumber: 1,
      description: 'Main page view',
      action: 'Capture the main page',
      context: 'Homepage or main interface',
    }];
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

/**
 * Generate browser automation prompt for Claude with detailed response
 */
async function generateBrowserPrompt(userMessage, websiteUrl) {
  const startTime = Date.now();

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    input: {
      userMessage,
      websiteUrl,
    },
    generation: {
      systemPrompt: null,
      userPrompt: null,
      model: 'claude-sonnet-4-20250514',
      response: null,
    },
    browserPrompt: '',
  };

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

  result.generation.systemPrompt = systemPrompt;
  result.generation.userPrompt = userPrompt;

  try {
    const Anthropic = require('@anthropic-ai/sdk');
    const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 800,
      messages: [{ role: 'user', content: userPrompt }],
      system: systemPrompt,
    });

    const textContent = response.content.find(block => block.type === 'text');
    result.browserPrompt = textContent?.text || '';
    result.generation.response = result.browserPrompt;
  } catch (error) {
    console.error('[ScreenshotService] Error generating browser prompt:', error);
    result.success = false;
    result.error = error.message;
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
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
 * Execute browser automation using Steel Browser + Claude Agent with detailed response
 */
async function executeBrowserAutomation(browserPromptResult) {
  const startTime = Date.now();
  let browser = null;

  const prompt = typeof browserPromptResult === 'string'
    ? browserPromptResult
    : browserPromptResult.browserPrompt;

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
      phases: {},
    },
    browser: {
      initialized: false,
      sessionViewerUrl: null,
      dimensions: [1280, 800],
    },
    navigation: {
      targetUrl: null,
      actualUrl: null,
      preNavigationSuccess: false,
    },
    agent: {
      model: 'claude-sonnet-4-20250514',
      maxIterations: 15,
      taskResult: null,
      actionsPerformed: [],
    },
    screenshots: {
      total: 0,
      annotated: 0,
      filtered: 0,
      items: [],
    },
    stepFlow: [],
    error: null,
  };

  try {
    console.log('[ScreenshotService] Starting browser automation...');

    const steelApiKey = config.steel.apiKey;
    const anthropicApiKey = config.anthropic.apiKey;

    if (!steelApiKey) {
      result.success = false;
      result.error = 'STEEL_API_KEY is not configured';
      return result;
    }

    if (!anthropicApiKey) {
      result.success = false;
      result.error = 'ANTHROPIC_API_KEY is not configured';
      return result;
    }

    // Initialize browser
    const browserInitStart = Date.now();
    console.log('[ScreenshotService] Initializing Steel browser...');
    browser = new SteelBrowser(steelApiKey, 1280, 800, config.capSolver.apiKey);
    await browser.initialize();
    result.browser.initialized = true;
    result.browser.sessionViewerUrl = browser.getSessionViewerUrl();
    result.timing.phases.browserInit = Date.now() - browserInitStart;
    console.log('[ScreenshotService] Browser initialized');

    // Extract URL from prompt and pre-navigate
    const navigationStart = Date.now();
    const urlMatch = prompt.match(/https?:\/\/[^\s"`]+/i);
    if (urlMatch) {
      const targetUrl = urlMatch[0].replace(/[.,!?;:`]+$/, '');
      result.navigation.targetUrl = targetUrl;
      console.log(`[ScreenshotService] Pre-navigating to: ${targetUrl}`);
      try {
        await browser.goto(targetUrl);
        const page = browser.getPage();
        if (page) {
          await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        result.navigation.actualUrl = browser.getCurrentUrl();
        result.navigation.preNavigationSuccess = true;
        console.log(`[ScreenshotService] Pre-navigation complete: ${result.navigation.actualUrl}`);
      } catch (navError) {
        console.warn('[ScreenshotService] Pre-navigation failed:', navError);
        result.navigation.preNavigationSuccess = false;
        result.navigation.error = navError.message;
      }
    }
    result.timing.phases.navigation = Date.now() - navigationStart;

    // Execute task with Claude agent
    const agentStart = Date.now();
    console.log('[ScreenshotService] Starting Claude agent...');
    const agent = new ClaudeAgent(anthropicApiKey, browser);
    const taskResult = await agent.executeTask(prompt, 15);
    result.agent.taskResult = taskResult.substring(0, 500);
    result.timing.phases.agentExecution = Date.now() - agentStart;
    console.log(`[ScreenshotService] Task completed: ${taskResult.substring(0, 100)}...`);

    // Get all screenshots
    const allScreenshots = browser.getAllScreenshots();
    result.screenshots.total = allScreenshots.length;
    console.log(`[ScreenshotService] Total screenshots captured: ${allScreenshots.length}`);

    // Filter to only valid screenshots (we USED to require coordinates, which often left only 2)
    // Now we accept any screenshot with a real page URL and base64 data.
    const validScreenshots = allScreenshots.filter(s => {
      const url = s.url || '';
      const hasImage = !!s.base64;
      if (!hasImage) return false;
      if (url === 'about:blank' || url === '' || url === 'chrome://newtab/') {
        return false;
      }
      return true;
    });
    result.screenshots.annotated = validScreenshots.length;
    result.screenshots.filtered = allScreenshots.length - validScreenshots.length;
    console.log(`[ScreenshotService] Valid screenshots after filtering: ${validScreenshots.length}`);

    // Build step flow with detailed info
    result.stepFlow = validScreenshots.slice(0, 10).map((screenshot, index) => ({
      step: index + 1,
      timestamp: screenshot.timestamp,
      timestampFormatted: new Date(screenshot.timestamp).toISOString(),
      url: screenshot.url,
      actionType: screenshot.actionType || 'unknown',
      description: screenshot.description || screenshot.action || 'Action',
      coordinates: screenshot.coordinates,
      hasAnnotation: !!screenshot.coordinates,
      imageUrl: `data:image/jpeg;base64,${screenshot.base64}`,
      imageSizeBytes: screenshot.base64.length * 0.75, // Approximate decoded size
    }));

    result.screenshots.items = validScreenshots.slice(0, 10).map(s => ({
      timestamp: s.timestamp,
      url: s.url,
      action: s.action || '',
      coordinates: s.coordinates,
      actionType: s.actionType,
      description: s.description || '',
      base64Length: s.base64.length,
    }));

    // Track actions performed
    result.agent.actionsPerformed = result.stepFlow.map(s => ({
      step: s.step,
      action: s.actionType,
      description: s.description,
      coordinates: s.coordinates,
    }));

  } catch (error) {
    console.error('[ScreenshotService] Browser automation error:', error);
    result.success = false;
    result.error = error instanceof Error ? error.message : 'Unknown error';

    // Try to get any screenshots captured before error
    if (browser) {
      const screenshots = browser.getAllScreenshots() || [];
      const validScreenshots = screenshots.filter(s => {
        const url = s.url || '';
        const hasImage = !!s.base64;
        if (!hasImage) return false;
        if (url === 'about:blank' || url === '' || url === 'chrome://newtab/') return false;
        return true;
      });

      result.screenshots.total = screenshots.length;
      result.screenshots.annotated = validScreenshots.length;

      result.stepFlow = validScreenshots.map((screenshot, index) => ({
        step: index + 1,
        timestamp: screenshot.timestamp,
        url: screenshot.url,
        actionType: screenshot.actionType || 'unknown',
        description: screenshot.description || screenshot.action || 'Action',
        coordinates: screenshot.coordinates,
        imageUrl: `data:image/jpeg;base64,${screenshot.base64}`,
      }));
    }

  } finally {
    if (browser) {
      const cleanupStart = Date.now();
      console.log('[ScreenshotService] Cleaning up browser...');
      try {
        await browser.cleanup();
        result.timing.phases.cleanup = Date.now() - cleanupStart;
        console.log('[ScreenshotService] Browser cleanup completed');
      } catch (cleanupError) {
        console.error('[ScreenshotService] Browser cleanup error:', cleanupError);
      }
    }
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

/**
 * Generate screenshots from research findings with complete detailed response
 */
async function generateScreenshotsFromResearch(researchData, userMessage, articleTitle, websiteUrl, sendEvent = null) {
  const startTime = Date.now();
  console.log('[ScreenshotService] Generating screenshots based on research findings...');

  // Complete result structure
  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
      phases: {},
    },
    input: {
      userMessage,
      articleTitle,
      websiteUrl,
      hasResearchData: !!researchData,
    },
    planning: null,
    browserPrompt: null,
    automation: null,
    screenshots: [],
    summary: {
      planned: 0,
      captured: 0,
      uploaded: 0,
      failed: 0,
    },
    errors: [],
  };

  if (!websiteUrl) {
    console.log('[ScreenshotService] No website URL provided for screenshots');
    result.success = false;
    result.error = 'No website URL provided';
    result.timing.completedAt = new Date().toISOString();
    result.timing.durationMs = Date.now() - startTime;
    return result;
  }

  // Phase 1: Plan screenshots
  const planningStart = Date.now();
  if (sendEvent) {
    sendEvent('screenshots', 'progress', { subStep: 'planning', message: 'Planning screenshots from research...', progressStatus: 'in_progress' });
  }

  const planningResult = await planScreenshotsFromResearch(researchData, userMessage, websiteUrl);
  result.planning = planningResult;
  result.summary.planned = planningResult.plans.length;
  result.timing.phases.planning = Date.now() - planningStart;

  if (planningResult.plans.length === 0) {
    console.log('[ScreenshotService] No screenshots planned from research');
    result.timing.completedAt = new Date().toISOString();
    result.timing.durationMs = Date.now() - startTime;
    return result;
  }

  if (sendEvent) {
    sendEvent('screenshots', 'progress', {
      subStep: 'planning',
      message: `Planned ${planningResult.plans.length} screenshots`,
      progressStatus: 'complete',
      data: {
        count: planningResult.plans.length,
        steps: planningResult.plans.map(p => p.description),
        promptUsed: planningResult.planning.prompt?.substring(0, 200) + '...',
      },
    });
  }

  // Check for Steel API key
  if (!config.steel.apiKey) {
    console.warn('[ScreenshotService] STEEL_API_KEY not configured, using fallback');
    result.success = false;
    result.error = 'STEEL_API_KEY not configured';
    result.screenshots = planningResult.plans.map((plan, index) => ({
      url: websiteUrl,
      label: plan.description || `Screenshot ${index + 1}`,
      altText: plan.context || `Screenshot of ${websiteUrl}`,
      context: plan.action || '',
      step: plan.stepNumber || (index + 1),
      note: 'Screenshot capture requires STEEL_API_KEY configuration',
      status: 'skipped',
    }));
    result.timing.completedAt = new Date().toISOString();
    result.timing.durationMs = Date.now() - startTime;
    return result;
  }

  // Phase 2: Generate browser prompt
  const promptStart = Date.now();
  if (sendEvent) {
    sendEvent('screenshots', 'progress', { subStep: 'prompt', message: 'Generating browser automation prompt...', progressStatus: 'in_progress' });
  }

  const browserPromptResult = await generateBrowserPrompt(userMessage, websiteUrl);
  result.browserPrompt = browserPromptResult;
  result.timing.phases.promptGeneration = Date.now() - promptStart;

  if (sendEvent) {
    sendEvent('screenshots', 'progress', {
      subStep: 'prompt',
      message: 'Browser prompt generated',
      progressStatus: 'complete',
      data: {
        promptLength: browserPromptResult.browserPrompt?.length || 0,
        promptPreview: browserPromptResult.browserPrompt?.substring(0, 200) + '...',
      },
    });
  }

  // Phase 3: Execute browser automation
  const automationStart = Date.now();
  if (sendEvent) {
    sendEvent('screenshots', 'progress', { subStep: 'automation', message: 'Executing browser automation...', progressStatus: 'in_progress' });
  }

  const automationResult = await executeBrowserAutomation(browserPromptResult);
  result.automation = automationResult;
  result.summary.captured = automationResult.stepFlow?.length || 0;
  result.timing.phases.automation = Date.now() - automationStart;

  if (!automationResult.success || !automationResult.stepFlow || automationResult.stepFlow.length === 0) {
    console.warn('[ScreenshotService] Browser automation failed or returned no screenshots');
    result.errors.push(automationResult.error || 'No screenshots captured');

    if (sendEvent) {
      sendEvent('screenshots', 'progress', {
        subStep: 'automation',
        message: `Automation ${automationResult.success ? 'completed but' : 'failed:'} ${automationResult.error || 'no screenshots'}`,
        progressStatus: 'error',
        data: { error: automationResult.error },
      });
    }

    // Return planned screenshots as fallback
    result.screenshots = planningResult.plans.map((plan, index) => ({
      url: websiteUrl,
      label: plan.description || `Screenshot ${index + 1}`,
      altText: plan.context || `Screenshot of ${websiteUrl}`,
      context: plan.action || '',
      step: plan.stepNumber || (index + 1),
      note: `Screenshot capture failed: ${automationResult.error || 'Unknown error'}`,
      status: 'failed',
    }));

    result.timing.completedAt = new Date().toISOString();
    result.timing.durationMs = Date.now() - startTime;
    return result;
  }

  if (sendEvent) {
    sendEvent('screenshots', 'progress', {
      subStep: 'automation',
      message: `Captured ${automationResult.stepFlow.length} screenshots`,
      progressStatus: 'complete',
      data: {
        captured: automationResult.stepFlow.length,
        sessionViewerUrl: automationResult.browser.sessionViewerUrl,
        actionsPerformed: automationResult.agent.actionsPerformed,
      },
    });
  }

  // Phase 4: Upload screenshots to Firebase Storage
  const uploadStart = Date.now();
  if (sendEvent) {
    sendEvent('screenshots', 'progress', { subStep: 'upload', message: 'Uploading screenshots...', progressStatus: 'in_progress' });
  }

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

      // Firestore does NOT allow undefined fields; normalize everything
      const screenshotData = {
        url: publicUrl || null,
        label: step.description || `Step ${step.step}`,
        altText: altText || null,
        context: step.actionType || '',
        step: step.step || i + 1,
        actionDescription: step.description || null,
        pageUrl: step.url || null,
        // coordinates can be object or null, but never undefined
        coordinates: step.coordinates || null,
        timestamp: step.timestamp || Date.now(),
        status: 'uploaded',
        uploadedAt: new Date().toISOString(),
      };

      result.screenshots.push(screenshotData);
      result.summary.uploaded++;

      if (sendEvent) {
        sendEvent('screenshots', 'progress', {
          subStep: 'upload',
          message: `Screenshot ${i + 1}/${automationResult.stepFlow.length} uploaded`,
          progressStatus: 'in_progress',
          data: {
            current: i + 1,
            total: automationResult.stepFlow.length,
            screenshot: screenshotData,
          },
        });
      }

      console.log(`[ScreenshotService] Screenshot ${i + 1} captured and uploaded: ${publicUrl}`);
    } catch (error) {
      console.error(`[ScreenshotService] Error processing screenshot ${i + 1}:`, error);
      result.errors.push({ step: i + 1, error: error.message });
      result.summary.failed++;

      result.screenshots.push({
        step: step.step,
        label: step.description || `Step ${step.step}`,
        status: 'failed',
        error: error.message,
      });
    }
  }

  result.timing.phases.upload = Date.now() - uploadStart;

  if (sendEvent) {
    sendEvent('screenshots', 'progress', {
      subStep: 'upload',
      message: `Upload complete: ${result.summary.uploaded} screenshots`,
      progressStatus: 'complete',
      data: {
        uploaded: result.summary.uploaded,
        failed: result.summary.failed,
      },
    });
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  console.log(`[ScreenshotService] Screenshot generation complete: ${result.summary.uploaded} uploaded, ${result.summary.failed} failed in ${result.timing.durationMs}ms`);

  return result;
}

module.exports = {
  planScreenshotsFromResearch,
  generateBrowserPrompt,
  uploadScreenshotToFirebase,
  generateAltTextFromScreenshot,
  executeBrowserAutomation,
  generateScreenshotsFromResearch,
};

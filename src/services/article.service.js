/**
 * Article Service - Generates and saves articles
 * Returns detailed structured responses with prompts, timing, and generation data
 */
const Anthropic = require('@anthropic-ai/sdk');
const { getFirestore, admin } = require('../config/firebase');
const config = require('../config');

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

/**
 * Generate article from research data with screenshots embedded - with detailed response
 */
async function generateArticleWithScreenshots(researchData, userMessage, articleType, screenshotResult) {
  const startTime = Date.now();
  console.log('[ArticleService] Generating article with screenshots...');

  // Extract screenshots array from the detailed result
  const screenshots = screenshotResult?.screenshots || screenshotResult || [];

  // Result structure - detailed for frontend display
  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    input: {
      userMessage,
      articleType,
      hasResearchData: !!researchData,
      screenshotCount: screenshots.length,
    },
    generation: {
      systemPrompt: null,
      userPrompt: null,
      model: 'claude-sonnet-4-20250514',
      maxTokens: 8000,
      response: null,
      tokensUsed: null,
    },
    article: {
      content: '',
      length: 0,
      wordCount: 0,
      hasScreenshotsEmbedded: false,
      embeddedScreenshotCount: 0,
    },
    dataUsed: {
      researchFindings: researchData?.findings?.substring(0, 500) + '...',
      analysesUsed: [],
      screenshotsProvided: screenshots.map(s => ({
        step: s.step,
        label: s.label,
        url: s.url,
      })),
    },
  };

  const systemPrompt = `You are an expert technical writer specializing in ${articleType} articles.
Create comprehensive, well-structured articles based on research data and screenshots.

CRITICAL RULES FOR SCREENSHOTS:
- You MUST embed screenshots DIRECTLY within the article content using markdown: ![alt text](url)
- Each screenshot MUST be placed IMMEDIATELY after the paragraph that describes the step it illustrates
- DO NOT create a separate "Screenshots" section at the top or bottom
- DO NOT just mention screenshots - actually embed them using markdown image syntax
- Match each screenshot to its corresponding step based on the context/description provided
- Screenshots should appear inline with the text, not in a separate section

CRITICAL URL REQUIREMENTS FOR SCREENSHOTS:
- You MUST use the FULL URL exactly as provided in the screenshots section
- URLs will be in the format: https://storage.googleapis.com/bucket-name/path/to/file.jpg
- DO NOT shorten URLs or use just the filename
- DO NOT replace the URL with a simplified filename like "screenshot_1.png" or "screenshot_1_registration_start.png"
- DO NOT extract just the filename from the URL
- Copy the URL EXACTLY as provided - it must start with "https://" or "http://"
- Example of CORRECT format: ![Alt text](https://storage.googleapis.com/bucket-name/browser-screenshots/screenshot_1234567890_0_abc123.jpg)
- Example of INCORRECT format: ![Alt text](screenshot_1.png) - this will NOT work

Guidelines:
- Use clear, concise language
- Structure with proper headings (## for main sections, ### for subsections)
- Include code examples when relevant
- Add step-by-step instructions when applicable
- Use markdown formatting
- Include relevant details from the research data
- Make it actionable and user-friendly`;

  result.generation.systemPrompt = systemPrompt;

  const articleRequest = userMessage || 'Generate article from integration data';

  // Build screenshots section for the prompt
  let screenshotsSection = '';
  if (screenshots && screenshots.length > 0) {
    screenshotsSection = `\n\n=== SCREENSHOTS TO EMBED (CRITICAL - MUST BE EMBEDDED IN STEPS) ===\n`;
    screenshots.forEach((screenshot, index) => {
      const stepNum = screenshot.step || (index + 1);
      const screenshotUrl = screenshot.url || '';
      
      // Validate URL is a full URL
      if (!screenshotUrl.startsWith('http://') && !screenshotUrl.startsWith('https://')) {
        console.warn(`[ArticleService] Invalid screenshot URL for step ${stepNum}: ${screenshotUrl}`);
      }
      
      screenshotsSection += `\nScreenshot for Step ${stepNum}:\n`;
      screenshotsSection += `- FULL URL (MUST USE EXACTLY AS PROVIDED): ${screenshotUrl}\n`;
      screenshotsSection += `- Markdown to use (COPY EXACTLY): ![${screenshot.altText || screenshot.label || 'Screenshot'}](${screenshotUrl})\n`;
      screenshotsSection += `- Description: ${screenshot.label || screenshot.description || 'Screenshot'}\n`;
      screenshotsSection += `- Context: ${screenshot.context || screenshot.actionDescription || 'Step illustration'}\n`;
      screenshotsSection += `- Alt Text: ${screenshot.altText || screenshot.label}\n`;
      screenshotsSection += `- MUST be placed AFTER the paragraph describing Step ${stepNum}\n`;
      screenshotsSection += `- CRITICAL: Use the FULL URL above, do NOT shorten it or use just the filename\n`;
    });
    screenshotsSection += `\n\nCRITICAL INSTRUCTIONS:\n`;
    screenshotsSection += `1. For each step that has a screenshot, write the step content first\n`;
    screenshotsSection += `2. Then IMMEDIATELY add the screenshot using the EXACT markdown format provided above\n`;
    screenshotsSection += `3. You MUST use the FULL URL exactly as provided - do NOT shorten it, do NOT use just the filename\n`;
    screenshotsSection += `4. The URL format should be: https://storage.googleapis.com/... (full Firebase Storage URL)\n`;
    screenshotsSection += `5. Then continue with the next paragraph or step\n`;
    screenshotsSection += `6. DO NOT put all screenshots at the top or bottom\n`;
    screenshotsSection += `7. DO NOT create a "Screenshots" section - embed them inline\n`;
    screenshotsSection += `8. Example format (using FULL URL):\n`;
    screenshotsSection += `   Step 1: Navigate to the website\n`;
    screenshotsSection += `   [paragraph describing step 1]\n`;
    screenshotsSection += `   ![Screenshot alt text](https://storage.googleapis.com/bucket-name/path/to/screenshot.jpg)\n`;
    screenshotsSection += `   [continue with next paragraph or step]\n`;
  }

  // Build research context
  let researchContext = '';
  if (researchData) {
    researchContext = `Research Findings:\n${researchData.findings || ''}`;

    // Check for new format (analyses object)
    if (researchData.analyses) {
      if (researchData.analyses.github?.analyzed) {
        researchContext += `\n\nCodebase Analysis:\n${researchData.analyses.github.summary || ''}`;
        result.dataUsed.analysesUsed.push('github');
      }
      if (researchData.analyses.jira?.analyzed) {
        researchContext += `\n\nJira Issues:\n${researchData.analyses.jira.summary || ''}`;
        result.dataUsed.analysesUsed.push('jira');
      }
      if (researchData.analyses.slack?.analyzed) {
        researchContext += `\n\nSlack Messages Summary:\n${researchData.analyses.slack.summary?.substring(0, 1000) || ''}`;
        result.dataUsed.analysesUsed.push('slack');
      }
      if (researchData.analyses.linear?.analyzed) {
        researchContext += `\n\nLinear Issues:\n${researchData.analyses.linear.summary || ''}`;
        result.dataUsed.analysesUsed.push('linear');
      }
    } else {
      // Old format compatibility
      if (researchData.codebaseAnalysis) {
        researchContext += `\n\nCodebase Analysis:\n${researchData.codebaseAnalysis.summary || ''}`;
        result.dataUsed.analysesUsed.push('github');
      }
      if (researchData.jiraAnalysis) {
        researchContext += `\n\nJira Issues:\n${researchData.jiraAnalysis.summary || ''}`;
        result.dataUsed.analysesUsed.push('jira');
      }
      if (researchData.slackAnalysis) {
        researchContext += `\n\nSlack Messages Summary:\n${researchData.slackAnalysis.summary?.substring(0, 1000) || ''}`;
        result.dataUsed.analysesUsed.push('slack');
      }
      if (researchData.linearAnalysis) {
        researchContext += `\n\nLinear Issues:\n${researchData.linearAnalysis.summary || ''}`;
        result.dataUsed.analysesUsed.push('linear');
      }
    }
  }

  const userContent = `Generate a ${articleType} article based on this research and available screenshots:

Article Request: ${articleRequest}

${researchContext}
${screenshotsSection}

Generate a complete, well-formatted ${articleType} article in markdown format.
Make sure to embed screenshots within the relevant steps using markdown image syntax.`;

  result.generation.userPrompt = userContent;

  try {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 8000,
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content: userContent,
        },
      ],
    });

    const article = response.content[0].text;
    result.article.content = article;
    result.article.length = article.length;
    result.article.wordCount = article.split(/\s+/).length;

    // Check how many screenshots were embedded
    const imageMatches = article.match(/!\[.*?\]\(.*?\)/g) || [];
    result.article.embeddedScreenshotCount = imageMatches.length;
    result.article.hasScreenshotsEmbedded = imageMatches.length > 0;

    result.generation.tokensUsed = {
      input: response.usage?.input_tokens,
      output: response.usage?.output_tokens,
    };

    console.log(`[ArticleService] Article generated (${article.length} chars, ${result.article.wordCount} words, ${result.article.embeddedScreenshotCount} screenshots embedded)`);
  } catch (error) {
    console.error('[ArticleService] Error generating article:', error);
    result.success = false;
    result.error = error.message;
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

/**
 * Save article to Firebase with detailed response
 */
async function saveArticleToFirebase(articleResult, metadata) {
  const startTime = Date.now();
  console.log('[ArticleService] Saving article to Firebase...');

  // Extract article content from result if needed
  const articleContent = typeof articleResult === 'string'
    ? articleResult
    : articleResult?.article?.content || articleResult;

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    articleId: null,
    collection: config.collections.articles,
    metadata: {
      title: metadata.title,
      articleType: metadata.articleType,
      contentLength: articleContent?.length || 0,
    },
  };

  const db = getFirestore();
  const articleId = `article_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  const articleData = {
    id: articleId,
    title: metadata.title || 'Generated Article',
    content: articleContent,
    articleType: metadata.articleType || 'helpdesk',
    integrations: metadata.integrations || [],
    documentIds: metadata.documentIds || [],
    prompt: metadata.prompt || null,
    researchData: metadata.researchData || {},
    screenshots: metadata.screenshots || [],
    generationDetails: metadata.generationDetails || {},
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  try {
    await db.collection(config.collections.articles).doc(articleId).set(articleData);
    result.articleId = articleId;
    console.log(`[ArticleService] Article saved with ID: ${articleId}`);
  } catch (error) {
    console.error('[ArticleService] Error saving article:', error);
    result.success = false;
    result.error = error.message;
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

/**
 * Get all articles with detailed metadata
 */
async function getArticles() {
  const startTime = Date.now();
  const db = getFirestore();

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    count: 0,
    articles: [],
  };

  try {
    const snapshot = await db.collection(config.collections.articles)
      .orderBy('createdAt', 'desc')
      .get();

    snapshot.forEach(doc => {
      const data = doc.data();
      const screenshots = data.screenshots || [];
      result.articles.push({
        id: doc.id,
        title: data.title,
        articleType: data.articleType,
        integrations: data.integrations || [],
        createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
        contentPreview: data.content?.substring(0, 200) || '',
        contentLength: data.content?.length || 0,
        researchConfidence: data.researchData?.confidence || 'MEDIUM',
        screenshotsGenerated: screenshots.length > 0,
        screenshotCount: screenshots.length,
      });
    });

    result.count = result.articles.length;
  } catch (error) {
    result.success = false;
    result.error = error.message;
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

/**
 * Get article by ID with full details
 */
async function getArticleById(articleId) {
  const startTime = Date.now();
  const db = getFirestore();

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    found: false,
    article: null,
  };

  try {
    const doc = await db.collection(config.collections.articles).doc(articleId).get();

    if (doc.exists) {
      const data = doc.data();
      result.found = true;
      result.article = {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
      };
    }
  } catch (error) {
    result.success = false;
    result.error = error.message;
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

module.exports = {
  generateArticleWithScreenshots,
  saveArticleToFirebase,
  getArticles,
  getArticleById,
};

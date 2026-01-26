/**
 * Article Service - Generates and saves articles
 */
const Anthropic = require('@anthropic-ai/sdk');
const { getFirestore, admin } = require('../config/firebase');
const config = require('../config');

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

/**
 * Generate article from research data with screenshots embedded
 */
async function generateArticleWithScreenshots(researchData, userMessage, articleType, screenshots) {
  console.log('[ArticleService] Generating article with screenshots...');

  const systemPrompt = `You are an expert technical writer specializing in ${articleType} articles.
Create comprehensive, well-structured articles based on research data and screenshots.

CRITICAL RULES FOR SCREENSHOTS:
- You MUST embed screenshots DIRECTLY within the article content using markdown: ![alt text](url)
- Each screenshot MUST be placed IMMEDIATELY after the paragraph that describes the step it illustrates
- DO NOT create a separate "Screenshots" section at the top or bottom
- DO NOT just mention screenshots - actually embed them using markdown image syntax
- Match each screenshot to its corresponding step based on the context/description provided
- Screenshots should appear inline with the text, not in a separate section

Guidelines:
- Use clear, concise language
- Structure with proper headings (## for main sections, ### for subsections)
- Include code examples when relevant
- Add step-by-step instructions when applicable
- Use markdown formatting
- Include relevant details from the research data
- Make it actionable and user-friendly`;

  const articleRequest = userMessage || 'Generate article from integration data';

  // Build screenshots section for the prompt
  let screenshotsSection = '';
  if (screenshots && screenshots.length > 0) {
    screenshotsSection = `\n\n=== SCREENSHOTS TO EMBED (CRITICAL - MUST BE EMBEDDED IN STEPS) ===\n`;
    screenshots.forEach((screenshot, index) => {
      const stepNum = screenshot.step || (index + 1);
      screenshotsSection += `\nScreenshot for Step ${stepNum}:\n`;
      screenshotsSection += `- Markdown to use: ![${screenshot.altText || screenshot.label || 'Screenshot'}](${screenshot.url})\n`;
      screenshotsSection += `- Description: ${screenshot.label || screenshot.description || 'Screenshot'}\n`;
      screenshotsSection += `- Context: ${screenshot.context || screenshot.actionDescription || 'Step illustration'}\n`;
      screenshotsSection += `- Alt Text: ${screenshot.altText || screenshot.label}\n`;
      screenshotsSection += `- MUST be placed AFTER the paragraph describing Step ${stepNum}\n`;
    });
    screenshotsSection += `\n\nCRITICAL INSTRUCTIONS:\n`;
    screenshotsSection += `1. For each step that has a screenshot, write the step content first\n`;
    screenshotsSection += `2. Then IMMEDIATELY add the screenshot using: ![alt text](url)\n`;
    screenshotsSection += `3. Then continue with the next paragraph or step\n`;
    screenshotsSection += `4. DO NOT put all screenshots at the top or bottom\n`;
    screenshotsSection += `5. DO NOT create a "Screenshots" section - embed them inline\n`;
    screenshotsSection += `6. Example format:\n`;
    screenshotsSection += `   Step 1: Navigate to the website\n`;
    screenshotsSection += `   [paragraph describing step 1]\n`;
    screenshotsSection += `   ![Screenshot alt text](screenshot_url)\n`;
    screenshotsSection += `   [continue with next paragraph or step]\n`;
  }

  const userContent = `Generate a ${articleType} article based on this research and available screenshots:

Article Request: ${articleRequest}

Research Findings:
${researchData.findings}

${researchData.codebaseAnalysis ? `\nCodebase Analysis:\n${researchData.codebaseAnalysis.summary}` : ''}
${researchData.jiraAnalysis ? `\nJira Issues:\n${researchData.jiraAnalysis.summary}` : ''}
${researchData.slackAnalysis ? `\nSlack Messages Summary:\n${researchData.slackAnalysis.summary.substring(0, 1000)}` : ''}
${researchData.linearAnalysis ? `\nLinear Issues:\n${researchData.linearAnalysis.summary}` : ''}
${screenshotsSection}

Generate a complete, well-formatted ${articleType} article in markdown format.
Make sure to embed screenshots within the relevant steps using markdown image syntax.`;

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
    console.log(`[ArticleService] Article generated with screenshots (${article.length} characters)`);
    return article;
  } catch (error) {
    console.error('[ArticleService] Error generating article:', error);
    throw new Error(`Failed to generate article: ${error.message}`);
  }
}

/**
 * Save article to Firebase
 */
async function saveArticleToFirebase(article, metadata) {
  console.log('[ArticleService] Saving article to Firebase...');

  const db = getFirestore();
  const articleId = `article_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const articleData = {
    id: articleId,
    title: metadata.title || 'Generated Article',
    content: article,
    articleType: metadata.articleType || 'helpdesk',
    integrations: metadata.integrations || [],
    documentIds: metadata.documentIds || [],
    prompt: metadata.prompt || null,
    researchData: metadata.researchData || {},
    screenshots: metadata.screenshots || [],
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  try {
    await db.collection(config.collections.articles).doc(articleId).set(articleData);
    console.log(`[ArticleService] Article saved with ID: ${articleId}`);
    return articleId;
  } catch (error) {
    console.error('[ArticleService] Error saving article:', error);
    throw new Error(`Failed to save article: ${error.message}`);
  }
}

/**
 * Get all articles
 */
async function getArticles() {
  const db = getFirestore();
  const snapshot = await db.collection(config.collections.articles)
    .orderBy('createdAt', 'desc')
    .get();

  const articles = [];
  snapshot.forEach(doc => {
    const data = doc.data();
    const screenshots = data.screenshots || [];
    articles.push({
      id: doc.id,
      title: data.title,
      articleType: data.articleType,
      integrations: data.integrations || [],
      createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
      contentPreview: data.content?.substring(0, 200) || '',
      researchConfidence: data.researchData?.confidence || 'MEDIUM',
      screenshotsGenerated: screenshots.length > 0,
      screenshotCount: screenshots.length,
    });
  });

  return articles;
}

/**
 * Get article by ID
 */
async function getArticleById(articleId) {
  const db = getFirestore();
  const doc = await db.collection(config.collections.articles).doc(articleId).get();

  if (!doc.exists) {
    return null;
  }

  const data = doc.data();
  return {
    id: doc.id,
    ...data,
    createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
    updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt,
  };
}

module.exports = {
  generateArticleWithScreenshots,
  saveArticleToFirebase,
  getArticles,
  getArticleById,
};

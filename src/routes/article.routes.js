/**
 * Article Routes - API endpoints for article generation
 */
const express = require('express');
const router = express.Router();

const { integrationService, researchService, screenshotService, articleService } = require('../services');
const { setupSSEHeaders, sendSSEEvent, extractUrlFromMessage } = require('../utils');

/**
 * POST /generate-article
 * Generate article from integrations (streaming response with SSE)
 */
router.post('/generate-article', async (req, res) => {
  try {
    const { prompt, userMessage, integrations, documentIds, generateScreenshot, articleType, websiteUrl } = req.body;

    // Validate input
    if (!prompt && !userMessage) {
      return res.status(400).json({
        success: false,
        error: 'Either "prompt" or "userMessage" is required to generate an article',
      });
    }

    // Set up SSE headers
    setupSSEHeaders(res);

    // Helper function to send SSE event
    const sendEvent = (step, status, data = {}) => {
      sendSSEEvent(res, step, status, data);
    };

    try {
      // Step 1: Fetch integration data
      sendEvent('fetch_data', 'starting', { message: 'Fetching integration data...' });
      const integrationData = await integrationService.fetchIntegrationData(
        integrations || 'all',
        documentIds || null
      );

      if (integrationData.length === 0) {
        sendEvent('error', 'error', { error: 'No data found for the specified integrations and document IDs' });
        return res.end();
      }

      sendEvent('fetch_data', 'complete', {
        data: {
          count: integrationData.length,
          sources: integrationData.map(d => d.source),
          summary: `Fetched ${integrationData.length} data source(s)`,
        },
      });

      // Step 2: Perform research
      const researchPrompt = prompt || userMessage;
      sendEvent('research', 'starting', { message: 'Starting research phase...' });
      const researchData = await researchService.performResearch(
        integrationData,
        researchPrompt,
        articleType || 'helpdesk',
        sendEvent
      );

      sendEvent('research', 'complete', {
        data: {
          confidence: researchData.confidence,
          findings: researchData.findings.substring(0, 500) + '...',
          gaps: researchData.gaps,
          summary: `Research complete with ${researchData.confidence} confidence`,
        },
      });

      // Determine article title
      const articleTitle = prompt || userMessage || 'Generated Article';

      // Step 3: Generate screenshots (if requested)
      let screenshots = [];
      if (generateScreenshot) {
        let screenshotUrl = websiteUrl;
        if (!screenshotUrl) {
          screenshotUrl = extractUrlFromMessage(prompt || userMessage || '');
        }

        sendEvent('screenshots', 'starting', { message: 'Planning screenshots...' });
        screenshots = await screenshotService.generateScreenshotsFromResearch(
          researchData,
          researchPrompt,
          articleTitle,
          screenshotUrl,
          sendEvent
        );

        sendEvent('screenshots', 'complete', {
          data: {
            count: screenshots.length,
            screenshots: screenshots.map(s => ({ url: s.url, label: s.label, step: s.step })),
          },
        });
      }

      // Step 4: Generate article
      const articlePrompt = prompt || userMessage;
      sendEvent('article', 'starting', { message: 'Generating article...' });
      const article = await articleService.generateArticleWithScreenshots(
        researchData,
        articlePrompt,
        articleType || 'helpdesk',
        screenshots
      );

      sendEvent('article', 'complete', {
        data: {
          length: article.length,
          preview: article.substring(0, 200) + '...',
        },
      });

      // Step 5: Save to Firebase
      sendEvent('save', 'starting', { message: 'Saving article...' });
      const articleId = await articleService.saveArticleToFirebase(article, {
        title: articleTitle,
        articleType: articleType || 'helpdesk',
        integrations: Array.isArray(integrations) ? integrations : [integrations || 'all'],
        documentIds: documentIds || [],
        prompt: prompt || null,
        researchData: {
          confidence: researchData.confidence,
          gaps: researchData.gaps,
          findings: researchData.findings.substring(0, 1000),
        },
        screenshots,
      });

      sendEvent('save', 'complete', { articleId });

      // Send final completion event
      sendEvent('final', 'complete', {
        success: true,
        articleId,
        article,
        metadata: {
          title: articleTitle,
          articleType: articleType || 'helpdesk',
          integrations: Array.isArray(integrations) ? integrations : [integrations || 'all'],
          documentIds: documentIds || [],
          prompt: prompt || null,
          researchConfidence: researchData.confidence,
          screenshotsGenerated: screenshots.length > 0,
        },
      });
    } catch (error) {
      sendEvent('error', 'error', { error: error.message });
    } finally {
      res.end();
    }
  } catch (error) {
    console.error('[ArticleRoutes] API Error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /articles
 * Get all generated articles
 */
router.get('/articles', async (req, res) => {
  try {
    const articles = await articleService.getArticles();

    res.json({
      success: true,
      count: articles.length,
      articles,
    });
  } catch (error) {
    console.error('[ArticleRoutes] Error fetching articles:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /articles/:id
 * Get specific article by ID
 */
router.get('/articles/:id', async (req, res) => {
  try {
    const article = await articleService.getArticleById(req.params.id);

    if (!article) {
      return res.status(404).json({
        success: false,
        error: 'Article not found',
      });
    }

    res.json({
      success: true,
      article,
    });
  } catch (error) {
    console.error('[ArticleRoutes] Error fetching article:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

module.exports = router;

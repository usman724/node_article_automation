/**
 * Test Routes - Individual phase testing endpoints
 * Allows testing each phase of article generation independently
 */
const express = require('express');
const router = express.Router();

const { integrationService, researchService, screenshotService, articleService, searchService } = require('../services');

/**
 * POST /test/fetch-data
 * Test Phase 1: Fetch Integration Data
 */
router.post('/fetch-data', async (req, res) => {
  try {
    const { integrations, documentIds } = req.body;

    console.log('[TestRoute] Testing fetch-data phase...');
    console.log('[TestRoute] Input:', { integrations, documentIds });

    const result = await integrationService.fetchIntegrationData(
      integrations || 'all',
      documentIds || null
    );

    res.json({
      success: true,
      phase: 'fetch_data',
      result: {
        success: result.success,
        timing: result.timing,
        summary: result.summary,
        sources: result.sources,
        rawDataCount: result.rawData.length,
        sampleData: result.rawData.slice(0, 3).map(d => ({
          id: d.id,
          source: d.source,
          type: d.type,
          preview: JSON.stringify(d).substring(0, 200) + '...',
        })),
        errors: result.errors,
      },
    });
  } catch (error) {
    console.error('[TestRoute] Fetch data error:', error);
    res.status(500).json({
      success: false,
      phase: 'fetch_data',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    });
  }
});

/**
 * POST /test/research
 * Test Phase 2: Research (requires fetch_data result or mock data)
 */
router.post('/research', async (req, res) => {
  try {
    const { userMessage, articleType, integrationData } = req.body;

    if (!userMessage) {
      return res.status(400).json({
        success: false,
        phase: 'research',
        error: 'userMessage is required',
      });
    }

    console.log('[TestRoute] Testing research phase...');
    console.log('[TestRoute] Input:', { userMessage, articleType, hasIntegrationData: !!integrationData });

    // If integrationData is provided, use it; otherwise fetch it
    let integrationResult;
    if (integrationData) {
      // Use provided integration data
      integrationResult = {
        success: true,
        rawData: integrationData,
        timing: { durationMs: 0 },
        summary: { totalDocuments: integrationData.length },
      };
    } else {
      // Fetch integration data first
      const { integrations = 'all', documentIds = null } = req.body;
      integrationResult = await integrationService.fetchIntegrationData(integrations, documentIds);
    }

    const result = await researchService.performResearch(
      integrationResult,
      userMessage,
      articleType || 'helpdesk',
      null // No SSE events for testing
    );

    res.json({
      success: true,
      phase: 'research',
      result: {
        success: result.success,
        timing: result.timing,
        input: result.input,
        plan: result.plan ? {
          kind: result.plan.kind,
          enabledSources: result.plan.enabledSources,
          tasks: result.plan.tasks,
          classification: result.plan.classification,
        } : null,
        analyses: Object.fromEntries(
          Object.entries(result.analyses).map(([key, value]) => [
            key,
            value ? {
              analyzed: value.analyzed,
              timing: value.timing,
              stats: value.stats,
              summary: value.summary?.substring(0, 500) + '...',
            } : null,
          ])
        ),
        searches: result.searches,
        synthesis: {
          model: result.synthesis.model,
          promptUsed: result.synthesis.prompt?.substring(0, 500) + '...',
          fullPrompt: result.synthesis.prompt,
          tokensUsed: result.synthesis.tokensUsed,
        },
        findings: result.findings?.substring(0, 1000) + '...',
        confidence: result.confidence,
        confidenceFactors: result.confidenceFactors,
        gaps: result.gaps,
        recommendations: result.recommendations,
        dataUsed: result.dataUsed,
        errors: result.errors || [],
      },
    });
  } catch (error) {
    console.error('[TestRoute] Research error:', error);
    res.status(500).json({
      success: false,
      phase: 'research',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    });
  }
});

/**
 * POST /test/screenshots
 * Test Phase 3: Screenshot Generation (requires research result)
 */
router.post('/screenshots', async (req, res) => {
  try {
    const { userMessage, websiteUrl, researchData, articleTitle } = req.body;

    if (!websiteUrl) {
      return res.status(400).json({
        success: false,
        phase: 'screenshots',
        error: 'websiteUrl is required for screenshot testing',
      });
    }

    console.log('[TestRoute] Testing screenshots phase...');
    console.log('[TestRoute] Input:', { userMessage, websiteUrl, hasResearchData: !!researchData });

    // If researchData is provided, use it; otherwise create minimal mock
    let researchResult = researchData;
    if (!researchResult) {
      researchResult = {
        findings: userMessage || 'Test research findings',
        analyses: {},
        confidence: 'MEDIUM',
      };
    }

    const result = await screenshotService.generateScreenshotsFromResearch(
      researchResult,
      userMessage || 'Test article',
      articleTitle || 'Test Article',
      websiteUrl,
      null // No SSE events for testing
    );

    res.json({
      success: true,
      phase: 'screenshots',
      result: {
        success: result.success,
        timing: result.timing,
        input: result.input,
        planning: result.planning,
        browserPrompt: result.browserPrompt,
        automation: result.automation,
        summary: result.summary,
        screenshots: result.screenshots?.map(s => ({
          step: s.step,
          url: s.url,
          label: s.label,
          altText: s.altText,
          status: s.status,
          pageUrl: s.pageUrl,
        })) || [],
        errors: result.errors,
      },
    });
  } catch (error) {
    console.error('[TestRoute] Screenshots error:', error);
    res.status(500).json({
      success: false,
      phase: 'screenshots',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    });
  }
});

/**
 * POST /test/article
 * Test Phase 4: Article Generation (requires research result)
 */
router.post('/article', async (req, res) => {
  try {
    const { userMessage, articleType, researchData, screenshots } = req.body;

    if (!userMessage) {
      return res.status(400).json({
        success: false,
        phase: 'article',
        error: 'userMessage is required',
      });
    }

    console.log('[TestRoute] Testing article generation phase...');
    console.log('[TestRoute] Input:', { userMessage, articleType, hasResearchData: !!researchData, screenshotCount: screenshots?.length || 0 });

    // If researchData is provided, use it; otherwise create minimal mock
    let researchResult = researchData;
    if (!researchResult) {
      researchResult = {
        findings: 'Test research findings for article generation',
        analyses: {},
        confidence: 'MEDIUM',
      };
    }

    const screenshotResult = screenshots || [];

    const result = await articleService.generateArticleWithScreenshots(
      researchResult,
      userMessage,
      articleType || 'helpdesk',
      screenshotResult
    );

    res.json({
      success: true,
      phase: 'article',
      result: {
        success: result.success,
        timing: result.timing,
        input: result.input,
        generation: {
          model: result.generation.model,
          maxTokens: result.generation.maxTokens,
          systemPrompt: result.generation.systemPrompt,
          userPrompt: result.generation.userPrompt?.substring(0, 500) + '...',
          tokensUsed: result.generation.tokensUsed,
        },
        article: {
          content: result.article.content,
          length: result.article.length,
          wordCount: result.article.wordCount,
          hasScreenshotsEmbedded: result.article.hasScreenshotsEmbedded,
          embeddedScreenshotCount: result.article.embeddedScreenshotCount,
        },
        dataUsed: result.dataUsed,
      },
    });
  } catch (error) {
    console.error('[TestRoute] Article generation error:', error);
    res.status(500).json({
      success: false,
      phase: 'article',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    });
  }
});

/**
 * POST /test/search
 * Test Search Service (web search, codebase search, SEO)
 */
router.post('/search', async (req, res) => {
  try {
    const { type, query, urls, orgId, userWants } = req.body;

    console.log('[TestRoute] Testing search service...');
    console.log('[TestRoute] Input:', { type, query, urls, orgId, userWants });

    let result = {};

    if (type === 'web' || !type) {
      if (!urls || urls.length === 0) {
        return res.status(400).json({
          success: false,
          phase: 'search',
          error: 'urls array is required for web search',
        });
      }
      result.webSearch = await searchService.performWebSearch(
        [query || userWants || ''],
        urls,
        null
      );
    }

    if (type === 'codebase' || !type) {
      if (!orgId || !query) {
        return res.status(400).json({
          success: false,
          phase: 'search',
          error: 'orgId and query are required for codebase search',
        });
      }
      result.codebaseSearch = await searchService.searchCodebase(query, orgId, 20);
    }

    if (type === 'seo' || !type) {
      if (!userWants) {
        return res.status(400).json({
          success: false,
          phase: 'search',
          error: 'userWants is required for SEO analysis',
        });
      }
      result.seoKeywords = await searchService.analyzeSEOKeywords(userWants);
    }

    res.json({
      success: true,
      phase: 'search',
      result,
    });
  } catch (error) {
    console.error('[TestRoute] Search error:', error);
    res.status(500).json({
      success: false,
      phase: 'search',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    });
  }
});

/**
 * GET /test
 * Get test endpoints documentation
 */
router.get('/', (req, res) => {
  res.json({
    message: 'Article Generation Phase Testing Endpoints',
    endpoints: {
      'POST /test/fetch-data': {
        description: 'Test Phase 1: Fetch Integration Data',
        body: {
          integrations: 'string or array (e.g., "github" or ["github", "jira"])',
          documentIds: 'array of document IDs (optional)',
        },
        example: {
          integrations: 'github',
          documentIds: ['github_muhammadmueenarif_topstartnow_1769347876377'],
        },
      },
      'POST /test/research': {
        description: 'Test Phase 2: Research Analysis',
        body: {
          userMessage: 'string (required)',
          articleType: 'string (optional, default: "helpdesk")',
          integrationData: 'array (optional, if not provided will fetch)',
          integrations: 'string or array (if fetching)',
          documentIds: 'array (if fetching)',
        },
        example: {
          userMessage: 'How to register a company',
          articleType: 'helpdesk',
          integrations: 'github',
          documentIds: ['github_muhammadmueenarif_topstartnow_1769347876377'],
        },
      },
      'POST /test/screenshots': {
        description: 'Test Phase 3: Screenshot Generation',
        body: {
          websiteUrl: 'string (required)',
          userMessage: 'string (optional)',
          researchData: 'object (optional)',
          articleTitle: 'string (optional)',
        },
        example: {
          websiteUrl: 'https://www.topstartnow.com',
          userMessage: 'How to register a company',
        },
      },
      'POST /test/article': {
        description: 'Test Phase 4: Article Generation',
        body: {
          userMessage: 'string (required)',
          articleType: 'string (optional)',
          researchData: 'object (optional)',
          screenshots: 'array (optional)',
        },
        example: {
          userMessage: 'How to register a company',
          articleType: 'helpdesk',
        },
      },
      'POST /test/search': {
        description: 'Test Search Service',
        body: {
          type: 'string (optional: "web", "codebase", "seo", or omit for all)',
          query: 'string (for codebase search)',
          urls: 'array (for web search)',
          orgId: 'string (for codebase search)',
          userWants: 'string (for SEO analysis)',
        },
        example: {
          type: 'web',
          urls: ['https://www.topstartnow.com'],
          query: 'registration',
        },
      },
    },
  });
});

module.exports = router;

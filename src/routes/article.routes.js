/**
 * Article Routes - API endpoints for article generation
 * Returns detailed structured responses at each step for frontend display
 */
const express = require('express');
const router = express.Router();

const { integrationService, researchService, screenshotService, articleService } = require('../services');
const { setupSSEHeaders, sendSSEEvent, extractUrlFromMessage } = require('../utils');

/**
 * POST /generate-article
 * Generate article from integrations (streaming response with SSE)
 * Returns comprehensive data at each step including timing, prompts used, and all data
 */
router.post('/generate-article', async (req, res) => {
  const requestStartTime = Date.now();
  const requestId = `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  try {
    const { prompt, userMessage, integrations, documentIds, generateScreenshot, articleType, websiteUrl } = req.body;

    // Validate input
    if (!prompt && !userMessage) {
      return res.status(400).json({
        success: false,
        error: 'Either "prompt" or "userMessage" is required to generate an article',
        requestId,
      });
    }

    // Set up SSE headers
    setupSSEHeaders(res);

    // Helper function to send SSE event with complete data
    const sendEvent = (step, status, data = {}) => {
      const eventData = {
        requestId,
        timestamp: new Date().toISOString(),
        elapsedMs: Date.now() - requestStartTime,
        ...data,
      };
      sendSSEEvent(res, step, status, eventData);
    };

    // Send initial event
    sendEvent('init', 'started', {
      message: 'Article generation started',
      input: {
        prompt: prompt || userMessage,
        integrations: integrations || 'all',
        documentIds: documentIds || [],
        generateScreenshot: !!generateScreenshot,
        articleType: articleType || 'helpdesk',
        websiteUrl: websiteUrl || null,
      },
    });

    try {
      // =========================================
      // STEP 1: FETCH INTEGRATION DATA
      // =========================================
      sendEvent('fetch_data', 'starting', { message: 'Fetching integration data...' });

      const integrationResult = await integrationService.fetchIntegrationData(
        integrations || 'all',
        documentIds || null
      );

      if (!integrationResult.success || integrationResult.rawData.length === 0) {
        sendEvent('fetch_data', 'error', {
          error: 'No data found for the specified integrations and document IDs',
          result: integrationResult,
        });
        sendEvent('error', 'error', { error: 'No data found' });
        return res.end();
      }

      // Send complete fetch result with detailed source breakdown
      sendEvent('fetch_data', 'complete', {
        result: {
          success: integrationResult.success,
          timing: integrationResult.timing,
          summary: integrationResult.summary,
          sources: Object.fromEntries(
            Object.entries(integrationResult.sources).map(([key, value]) => [
              key,
              {
                searched: value.searched,
                found: value.found,
                count: value.count,
                metadata: value.metadata,
                // Include sample data for each source
                sampleData: value.data.slice(0, 2).map(d => ({
                  id: d.id,
                  source: d.source,
                  type: d.type,
                  preview: JSON.stringify(d).substring(0, 200) + '...',
                })),
              },
            ])
          ),
          errors: integrationResult.errors,
          // Include sample of raw data for frontend display
          sampleData: integrationResult.rawData.slice(0, 3).map(d => ({
            id: d.id,
            source: d.source,
            type: d.type,
            preview: JSON.stringify(d).substring(0, 200) + '...',
          })),
        },
      });

      // =========================================
      // STEP 2: PERFORM RESEARCH
      // =========================================
      const researchPrompt = prompt || userMessage;
      sendEvent('research', 'starting', { message: 'Starting research phase...' });

      const researchResult = await researchService.performResearch(
        integrationResult,
        researchPrompt,
        articleType || 'helpdesk',
        sendEvent
      );

      // Send research plan event immediately after plan is built
      if (researchResult.plan) {
        sendEvent('research', 'plan', {
          plan: {
            kind: researchResult.plan.kind,
            enabledSources: researchResult.plan.enabledSources,
            tasks: researchResult.plan.tasks,
            classification: researchResult.plan.classification,
          },
          message: `Research plan: ${researchResult.plan.kind} query with ${researchResult.plan.enabledSources.length} enabled sources`,
        });
      }

      // Send complete research result with all search data
      sendEvent('research', 'complete', {
        result: {
          success: researchResult.success,
          timing: researchResult.timing,
          input: researchResult.input,
          plan: researchResult.plan ? {
            kind: researchResult.plan.kind,
            enabledSources: researchResult.plan.enabledSources,
            tasks: researchResult.plan.tasks,
            classification: researchResult.plan.classification,
          } : null,
          analyses: Object.fromEntries(
            Object.entries(researchResult.analyses).map(([key, value]) => [
              key,
              value ? {
                analyzed: value.analyzed,
                timing: value.timing,
                stats: value.stats,
                // Include sample items for display
                sampleItems: value.issues?.slice(0, 3) || value.messages?.slice(0, 3) || value.codeSnippets?.slice(0, 3) || [],
              } : null,
            ])
          ),
          searches: researchResult.searches ? {
            webSearch: researchResult.searches.webSearch,
            codebaseSearch: researchResult.searches.codebaseSearch,
            seoKeywords: researchResult.searches.seoKeywords,
          } : null,
          synthesis: {
            model: researchResult.synthesis.model,
            promptUsed: researchResult.synthesis.prompt?.substring(0, 500) + '...',
            fullPrompt: researchResult.synthesis.prompt, // Full prompt for frontend display
            tokensUsed: researchResult.synthesis.tokensUsed,
          },
          findings: researchResult.findings?.substring(0, 1000) + '...',
          confidence: researchResult.confidence,
          confidenceFactors: researchResult.confidenceFactors,
          gaps: researchResult.gaps,
          recommendations: researchResult.recommendations,
          dataUsed: researchResult.dataUsed,
          errors: researchResult.errors || [],
        },
      });

      // =========================================
      // STEP 3: GENERATE SCREENSHOTS (IF REQUESTED)
      // =========================================
      const articleTitle = prompt || userMessage || 'Generated Article';
      let screenshotResult = { success: true, screenshots: [] };

      if (generateScreenshot) {
        let screenshotUrl = websiteUrl;
        if (!screenshotUrl) {
          screenshotUrl = extractUrlFromMessage(prompt || userMessage || '');
        }

        sendEvent('screenshots', 'starting', { message: 'Generating screenshots...' });

        screenshotResult = await screenshotService.generateScreenshotsFromResearch(
          researchResult,
          researchPrompt,
          articleTitle,
          screenshotUrl,
          sendEvent
        );

        // Send complete screenshot result
        sendEvent('screenshots', 'complete', {
          result: {
            success: screenshotResult.success,
            timing: screenshotResult.timing,
            input: screenshotResult.input,
            planning: screenshotResult.planning ? {
              timing: screenshotResult.planning.timing,
              promptUsed: screenshotResult.planning.planning?.prompt?.substring(0, 300) + '...',
              plans: screenshotResult.planning.plans,
            } : null,
            browserPrompt: screenshotResult.browserPrompt ? {
              timing: screenshotResult.browserPrompt.timing,
              systemPrompt: screenshotResult.browserPrompt.generation?.systemPrompt?.substring(0, 200) + '...',
              userPrompt: screenshotResult.browserPrompt.generation?.userPrompt?.substring(0, 200) + '...',
              generatedPrompt: screenshotResult.browserPrompt.browserPrompt?.substring(0, 300) + '...',
            } : null,
            automation: screenshotResult.automation ? {
              success: screenshotResult.automation.success,
              timing: screenshotResult.automation.timing,
              browser: screenshotResult.automation.browser,
              navigation: screenshotResult.automation.navigation,
              agent: {
                model: screenshotResult.automation.agent?.model,
                actionsPerformed: screenshotResult.automation.agent?.actionsPerformed,
              },
              screenshotStats: screenshotResult.automation.screenshots,
            } : null,
            summary: screenshotResult.summary,
            screenshots: screenshotResult.screenshots?.map(s => ({
              step: s.step,
              url: s.url,
              label: s.label,
              altText: s.altText,
              status: s.status,
              pageUrl: s.pageUrl,
              coordinates: s.coordinates,
            })) || [],
            errors: screenshotResult.errors,
          },
        });
      }

      // =========================================
      // STEP 4: GENERATE ARTICLE
      // =========================================
      const articlePrompt = prompt || userMessage;
      sendEvent('article', 'starting', { message: 'Generating article...' });

      const articleResult = await articleService.generateArticleWithScreenshots(
        researchResult,
        articlePrompt,
        articleType || 'helpdesk',
        screenshotResult
      );

      // Send complete article generation result
      sendEvent('article', 'complete', {
        result: {
          success: articleResult.success,
          timing: articleResult.timing,
          input: articleResult.input,
          generation: {
            model: articleResult.generation.model,
            maxTokens: articleResult.generation.maxTokens,
            systemPromptUsed: articleResult.generation.systemPrompt?.substring(0, 300) + '...',
            userPromptUsed: articleResult.generation.userPrompt?.substring(0, 500) + '...',
            tokensUsed: articleResult.generation.tokensUsed,
          },
          article: {
            length: articleResult.article.length,
            wordCount: articleResult.article.wordCount,
            hasScreenshotsEmbedded: articleResult.article.hasScreenshotsEmbedded,
            embeddedScreenshotCount: articleResult.article.embeddedScreenshotCount,
            preview: articleResult.article.content?.substring(0, 500) + '...',
          },
          dataUsed: articleResult.dataUsed,
        },
      });

      // =========================================
      // STEP 5: SAVE TO FIREBASE
      // =========================================
      sendEvent('save', 'starting', { message: 'Saving article...' });

      const saveResult = await articleService.saveArticleToFirebase(articleResult, {
        title: articleTitle,
        articleType: articleType || 'helpdesk',
        integrations: Array.isArray(integrations) ? integrations : [integrations || 'all'],
        documentIds: documentIds || [],
        prompt: prompt || null,
        researchData: {
          confidence: researchResult.confidence,
          gaps: researchResult.gaps,
          findings: researchResult.findings?.substring(0, 1000),
          timing: researchResult.timing,
        },
        screenshots: screenshotResult.screenshots || [],
        generationDetails: {
          articleTiming: articleResult.timing,
          tokensUsed: articleResult.generation.tokensUsed,
        },
      });

      sendEvent('save', 'complete', {
        result: {
          success: saveResult.success,
          timing: saveResult.timing,
          articleId: saveResult.articleId,
          collection: saveResult.collection,
          metadata: saveResult.metadata,
        },
      });

      // =========================================
      // FINAL: SEND COMPLETE RESPONSE
      // =========================================
      const totalDuration = Date.now() - requestStartTime;

      sendEvent('final', 'complete', {
        success: true,
        requestId,
        totalDurationMs: totalDuration,
        articleId: saveResult.articleId,
        article: articleResult.article.content,
        summary: {
          title: articleTitle,
          articleType: articleType || 'helpdesk',
          integrations: Array.isArray(integrations) ? integrations : [integrations || 'all'],
          documentIds: documentIds || [],
          prompt: prompt || null,
        },
        pipeline: {
          fetchData: {
            durationMs: integrationResult.timing.durationMs,
            sourcesSearched: integrationResult.summary.sourcesSearched,
            sourcesFound: integrationResult.summary.sourcesFound,
            documentsFound: integrationResult.summary.totalDocuments,
          },
          research: {
            durationMs: researchResult.timing.durationMs,
            confidence: researchResult.confidence,
            analysesPerformed: Object.keys(researchResult.analyses).filter(k => researchResult.analyses[k]?.analyzed),
            synthesisTokens: researchResult.synthesis.tokensUsed?.total,
          },
          screenshots: {
            durationMs: screenshotResult.timing?.durationMs || 0,
            planned: screenshotResult.summary?.planned || 0,
            captured: screenshotResult.summary?.captured || 0,
            uploaded: screenshotResult.summary?.uploaded || 0,
          },
          article: {
            durationMs: articleResult.timing.durationMs,
            length: articleResult.article.length,
            wordCount: articleResult.article.wordCount,
            screenshotsEmbedded: articleResult.article.embeddedScreenshotCount,
            tokensUsed: articleResult.generation.tokensUsed,
          },
          save: {
            durationMs: saveResult.timing.durationMs,
          },
        },
      });

    } catch (error) {
      sendEvent('error', 'error', {
        error: error.message,
        stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
      });
    } finally {
      res.end();
    }
  } catch (error) {
    console.error('[ArticleRoutes] API Error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      requestId,
    });
  }
});

/**
 * GET /articles
 * Get all generated articles
 */
router.get('/articles', async (req, res) => {
  try {
    const result = await articleService.getArticles();
    res.json(result);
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
    const result = await articleService.getArticleById(req.params.id);

    if (!result.found) {
      return res.status(404).json({
        success: false,
        error: 'Article not found',
      });
    }

    res.json(result);
  } catch (error) {
    console.error('[ArticleRoutes] Error fetching article:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

module.exports = router;

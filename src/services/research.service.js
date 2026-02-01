/**
 * Research Service - Analyzes integration data and synthesizes findings
 * Returns detailed structured responses with prompts, timing, and all data used
 */
const OpenAI = require('openai');
const config = require('../config');
const searchService = require('./search.service');
const { buildResearchExecutionPlan, ResearchSource } = require('../utils/researchPlan');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Perform research on fetched data with detailed response
 * @returns {Object} Complete research result with all data, prompts, and timing
 */
async function performResearch(integrationResult, userMessage, articleType, sendEvent = null) {
  const startTime = Date.now();
  console.log('[ResearchService] Starting research phase...');

  // Extract rawData from the new integration result format
  const integrationData = integrationResult.rawData || integrationResult;

  // Build research execution plan (classify query and determine enabled sources)
  const planStart = Date.now();
  const researchPlan = await buildResearchExecutionPlan(userMessage, articleType);
  const enabledSources = new Set(researchPlan.enabledSources);
  console.log(`[ResearchService] Research plan: kind=${researchPlan.kind}, enabledSources=${Array.from(enabledSources).join(', ')}`);

  // Result structure - detailed for frontend display
  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
      phases: {
        planning: Date.now() - planStart,
      },
    },
    input: {
      userMessage,
      articleType,
      totalDocuments: integrationData.length,
    },
    plan: {
      kind: researchPlan.kind,
      enabledSources: researchPlan.enabledSources,
      tasks: researchPlan.tasks,
      classification: researchPlan.classification,
    },
    analyses: {
      github: null,
      jira: null,
      slack: null,
      linear: null,
      discord: null,
      crisp: null,
      helpscout: null,
      missive: null,
      featurebase: null,
    },
    synthesis: {
      prompt: null,
      model: 'gpt-4o-mini',
      response: null,
      tokensUsed: null,
    },
    findings: '',
    confidence: 'MEDIUM',
    confidenceFactors: [],
    gaps: [],
    recommendations: [],
    dataUsed: {
      totalSources: 0,
      sourceBreakdown: {},
      sampleData: [],
    },
  };

  // Analyze by source type
  const dataBySource = {
    github: integrationData.filter(d => d.source === 'github'),
    jira: integrationData.filter(d => d.source === 'jira'),
    slack: integrationData.filter(d => d.source === 'slack'),
    linear: integrationData.filter(d => d.source === 'linear'),
    discord: integrationData.filter(d => d.source === 'discord'),
    crisp: integrationData.filter(d => d.source === 'crisp'),
    helpscout: integrationData.filter(d => d.source === 'helpscout'),
    missive: integrationData.filter(d => d.source === 'missive'),
    featurebase: integrationData.filter(d => d.source === 'featurebase'),
  };

  // GitHub/Codebase analysis (only if enabled)
  if (enabledSources.has(ResearchSource.GITHUB) && dataBySource.github.length > 0) {
    const phaseStart = Date.now();
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'github',
        message: 'Analyzing GitHub codebase...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing codebase from GitHub data...');
    const codebaseJobs = dataBySource.github.filter(d => d.type === 'codebase_job');
    const regularGitHub = dataBySource.github.filter(d => d.type !== 'codebase_job');

    let codebaseText = '';
    let totalChunks = 0;
    let totalFiles = 0;
    const repositories = [];
    const codeSnippets = [];

    if (codebaseJobs.length > 0) {
      for (const job of codebaseJobs) {
        const repoInfo = job.repository || job.jobData?.repoInfo || {};
        const repoName = repoInfo.owner && repoInfo.repo
          ? `${repoInfo.owner}/${repoInfo.repo}`
          : job.orgId;

        repositories.push({
          name: repoName,
          branch: repoInfo.branch || 'main',
          url: repoInfo.url || null,
          totalFiles: job.stats?.totalFiles || job.jobData?.totalFiles || 0,
          indexedChunks: job.codeChunks?.length || 0,
          indexedFiles: job.codeFiles?.length || 0,
        });

        codebaseText += `Repository: ${repoName}\n`;
        codebaseText += `Branch: ${repoInfo.branch || 'main'}\n`;
        codebaseText += `Total Files: ${job.stats?.totalFiles || job.jobData?.totalFiles || 0}\n`;

        if (job.codeChunks && job.codeChunks.length > 0) {
          totalChunks += job.codeChunks.length;
          codebaseText += `Code Chunks: ${job.codeChunks.length}\n`;

          // Collect code snippets for display
          job.codeChunks.slice(0, 10).forEach((chunk, idx) => {
            codebaseText += `  ${idx + 1}. ${chunk.path}:${chunk.name} (${chunk.type})\n`;
            if (chunk.signature) {
              codebaseText += `     Signature: ${chunk.signature.substring(0, 100)}\n`;
            }
            codeSnippets.push({
              path: chunk.path,
              name: chunk.name,
              type: chunk.type,
              language: chunk.language,
              signature: chunk.signature,
              code: chunk.code?.substring(0, 300),
            });
          });
        }

        if (job.codeFiles && job.codeFiles.length > 0) {
          totalFiles += job.codeFiles.length;
        }

        codebaseText += '\n';
      }
    }

    regularGitHub.forEach(d => {
      if (d.repo && d.owner) {
        repositories.push({
          name: `${d.owner}/${d.repo}`,
          description: d.description,
          indexedFiles: d.indexedFiles || 0,
          indexedChunks: d.indexedChunks || 0,
        });
        codebaseText += `Repository: ${d.owner}/${d.repo}\nDescription: ${d.description || ''}\n\n`;
        totalFiles += d.indexedFiles || 0;
        totalChunks += d.indexedChunks || 0;
      }
    });

    result.analyses.github = {
      analyzed: true,
      timing: { durationMs: Date.now() - phaseStart },
      stats: {
        totalRepositories: repositories.length,
        totalFiles: totalFiles,
        totalChunks: totalChunks,
      },
      repositories,
      codeSnippets: codeSnippets.slice(0, 10),
      summary: codebaseText,
      hasCodeContent: codebaseJobs.length > 0 && totalChunks > 0,
    };

    result.timing.phases.github = Date.now() - phaseStart;

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'github',
        message: 'GitHub analysis complete',
        progressStatus: 'complete',
        data: result.analyses.github.stats,
      });
    }
  }

  // Jira analysis (only if enabled)
  if (enabledSources.has(ResearchSource.JIRA) && dataBySource.jira.length > 0) {
    const phaseStart = Date.now();
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'jira',
        message: 'Analyzing Jira issues...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing Jira issues...');
    const issues = dataBySource.jira.map(d => ({
      id: d.id,
      key: d.key || d.id,
      summary: d.summary || '',
      description: d.description || '',
      status: d.status || '',
      priority: d.priority || '',
      assignee: d.assignee,
      labels: d.labels || [],
    }));

    const statusBreakdown = {};
    const priorityBreakdown = {};
    issues.forEach(i => {
      statusBreakdown[i.status] = (statusBreakdown[i.status] || 0) + 1;
      priorityBreakdown[i.priority] = (priorityBreakdown[i.priority] || 0) + 1;
    });

    result.analyses.jira = {
      analyzed: true,
      timing: { durationMs: Date.now() - phaseStart },
      stats: {
        totalIssues: issues.length,
        statusBreakdown,
        priorityBreakdown,
      },
      issues: issues.slice(0, 20),
      summary: issues.map(i => `${i.key}: ${i.summary} (${i.status})`).join('\n'),
    };

    result.timing.phases.jira = Date.now() - phaseStart;

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'jira',
        message: 'Jira analysis complete',
        progressStatus: 'complete',
        data: result.analyses.jira.stats,
      });
    }
  }

  // Slack analysis (only if enabled)
  if (enabledSources.has(ResearchSource.SLACK) && dataBySource.slack.length > 0) {
    const phaseStart = Date.now();
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'slack',
        message: 'Analyzing Slack messages...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing Slack messages...');
    const messages = dataBySource.slack.map(d => ({
      id: d.id,
      text: d.text || '',
      userId: d.userId || '',
      channel: d.channel || '',
      timestamp: d.timestamp || '',
    }));

    const channelBreakdown = {};
    messages.forEach(m => {
      if (m.channel) {
        channelBreakdown[m.channel] = (channelBreakdown[m.channel] || 0) + 1;
      }
    });

    result.analyses.slack = {
      analyzed: true,
      timing: { durationMs: Date.now() - phaseStart },
      stats: {
        totalMessages: messages.length,
        channelBreakdown,
      },
      messages: messages.slice(0, 50),
      summary: messages.map(m => m.text).join('\n').substring(0, 2000),
    };

    result.timing.phases.slack = Date.now() - phaseStart;

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'slack',
        message: 'Slack analysis complete',
        progressStatus: 'complete',
        data: result.analyses.slack.stats,
      });
    }
  }

  // Linear analysis (only if enabled)
  if (enabledSources.has(ResearchSource.LINEAR) && dataBySource.linear.length > 0) {
    const phaseStart = Date.now();
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'linear',
        message: 'Analyzing Linear issues...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing Linear issues...');
    const issues = dataBySource.linear.map(d => ({
      id: d.id,
      identifier: d.identifier || d.id,
      title: d.title || '',
      description: d.description || '',
      state: d.state || '',
      priority: d.priority || '',
      labels: d.labels || [],
    }));

    const stateBreakdown = {};
    issues.forEach(i => {
      stateBreakdown[i.state] = (stateBreakdown[i.state] || 0) + 1;
    });

    result.analyses.linear = {
      analyzed: true,
      timing: { durationMs: Date.now() - phaseStart },
      stats: {
        totalIssues: issues.length,
        stateBreakdown,
      },
      issues: issues.slice(0, 20),
      summary: issues.map(i => `${i.identifier}: ${i.title} (${i.state})`).join('\n'),
    };

    result.timing.phases.linear = Date.now() - phaseStart;

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'linear',
        message: 'Linear analysis complete',
        progressStatus: 'complete',
        data: result.analyses.linear.stats,
      });
    }
  }

  // Analyze other sources (discord, crisp, helpscout, missive, featurebase) - only if enabled
  const otherSourcesMap = {
    discord: ResearchSource.DISCORD,
    crisp: ResearchSource.CRISP,
    helpscout: ResearchSource.HELPSCOUT,
    missive: ResearchSource.MISSIVE,
    featurebase: ResearchSource.FEATUREBASE,
  };

  for (const [source, researchSource] of Object.entries(otherSourcesMap)) {
    if (enabledSources.has(researchSource) && dataBySource[source].length > 0) {
      const phaseStart = Date.now();
      result.analyses[source] = {
        analyzed: true,
        timing: { durationMs: Date.now() - phaseStart },
        stats: { totalItems: dataBySource[source].length },
        items: dataBySource[source].slice(0, 20),
      };
      result.timing.phases[source] = Date.now() - phaseStart;
    }
  }

  // Perform additional searches (web search, codebase search, SEO)
  const searchStart = Date.now();
  let webSearchResult = null;
  let codebaseSearchResult = null;
  let seoKeywordsResult = null;

  // Web search if URLs are available or needed
  const extractedUrls = [];
  if (userMessage) {
    // Extract URLs from user message
    const urlPattern = /https?:\/\/[^\s<>"']+/gi;
    const matches = userMessage.match(urlPattern);
    if (matches) {
      extractedUrls.push(...matches);
    }

    // Infer official docs URLs
    const inferredUrls = searchService.inferOfficialDocsUrls(userMessage);
    extractedUrls.push(...inferredUrls);
  }

  // Extract URLs from codebase
  if (result.analyses.github?.codeSnippets) {
    const codebaseUrls = searchService.extractUrlsFromCodebase({
      codeSnippets: result.analyses.github.codeSnippets,
    });
    extractedUrls.push(...codebaseUrls);
  }

  const uniqueUrls = Array.from(new Set(extractedUrls));

  if (uniqueUrls.length > 0 && sendEvent) {
    sendEvent('research', 'progress', {
      subStep: 'web_search',
      message: `Searching ${uniqueUrls.length} URLs...`,
      progressStatus: 'in_progress',
    });
  }

  // Web search (only if enabled)
  if (enabledSources.has(ResearchSource.WEB_SEARCH) && uniqueUrls.length > 0) {
    try {
      webSearchResult = await searchService.performWebSearch(
        [userMessage || ''],
        uniqueUrls.slice(0, 15),
        null
      );
      result.timing.phases.webSearch = Date.now() - searchStart;

      if (sendEvent) {
        sendEvent('research', 'progress', {
          subStep: 'web_search',
          message: `Web search complete: ${webSearchResult.summary.urlsSuccessful} URLs processed`,
          progressStatus: 'complete',
          data: webSearchResult.summary,
        });
      }
    } catch (error) {
      console.error('[ResearchService] Web search error:', error);
      result.errors = result.errors || [];
      result.errors.push({ phase: 'web_search', error: error.message });
    }
  }

  // SEO keyword analysis (only if enabled)
  if (enabledSources.has(ResearchSource.SEO) && userMessage) {
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'seo',
        message: 'Analyzing SEO keywords...',
        progressStatus: 'in_progress',
      });
    }

    try {
      seoKeywordsResult = await searchService.analyzeSEOKeywords(userMessage);
      result.timing.phases.seo = Date.now() - searchStart;

      if (sendEvent) {
        sendEvent('research', 'progress', {
          subStep: 'seo',
          message: 'SEO analysis complete',
          progressStatus: 'complete',
          data: {
            primaryKeywords: seoKeywordsResult.primaryKeywords,
            longTailKeywords: seoKeywordsResult.longTailKeywords,
          },
        });
      }
    } catch (error) {
      console.error('[ResearchService] SEO analysis error:', error);
    }
  }

  // Codebase semantic search (only if enabled and orgId available)
  if (enabledSources.has(ResearchSource.CODEBASE_SEARCH)) {
    const githubData = integrationData.filter(d => d.source === 'github' && d.type === 'codebase_job');
    if (githubData.length > 0 && userMessage) {
      const orgId = githubData[0].orgId;
      if (orgId && sendEvent) {
        sendEvent('research', 'progress', {
          subStep: 'codebase_search',
          message: 'Performing semantic codebase search...',
          progressStatus: 'in_progress',
        });
      }

      try {
        codebaseSearchResult = await searchService.searchCodebase(userMessage, orgId, 20);
        result.timing.phases.codebaseSearch = Date.now() - searchStart;

        if (sendEvent) {
          sendEvent('research', 'progress', {
            subStep: 'codebase_search',
            message: `Codebase search complete: ${codebaseSearchResult.summary.chunksFound} chunks found`,
            progressStatus: 'complete',
            data: codebaseSearchResult.summary,
          });
        }
      } catch (error) {
        console.error('[ResearchService] Codebase search error:', error);
        result.errors = result.errors || [];
        result.errors.push({ phase: 'codebase_search', error: error.message });
      }
    }
  }

  // Synthesize findings using AI (now with all search results)
  const synthesisStart = Date.now();
  if (sendEvent) {
    sendEvent('research', 'progress', {
      subStep: 'synthesis',
      message: 'Synthesizing research findings...',
      progressStatus: 'in_progress',
    });
  }

  console.log('[ResearchService] Synthesizing research findings...');

  // Build detailed context for synthesis
  let codebaseDetails = 'No codebase data';
  if (result.analyses.github) {
    codebaseDetails = `Found ${result.analyses.github.stats.totalRepositories} repositories with ${result.analyses.github.stats.totalFiles} files and ${result.analyses.github.stats.totalChunks} chunks indexed.\n\n${result.analyses.github.summary}`;

    if (result.analyses.github.codeSnippets.length > 0) {
      codebaseDetails += '\n\nCode Chunks Details:\n';
      result.analyses.github.codeSnippets.forEach((chunk, idx) => {
        codebaseDetails += `\n${idx + 1}. File: ${chunk.path}\n`;
        codebaseDetails += `   Function/Class: ${chunk.name} (${chunk.type})\n`;
        if (chunk.signature) {
          codebaseDetails += `   Signature: ${chunk.signature}\n`;
        }
        if (chunk.code) {
          codebaseDetails += `   Code: ${chunk.code}...\n`;
        }
      });
    }
  }

  // Build comprehensive synthesis prompt with all data sources
  let synthesisPrompt = `Based on the following integration data and research, create a comprehensive research summary for generating a ${articleType} article.

User Request: ${userMessage || 'Generate article from integration data'}

Integration Data:
Codebase: ${codebaseDetails}

${result.analyses.jira ? `Jira: Found ${result.analyses.jira.stats.totalIssues} issues\n${result.analyses.jira.summary.substring(0, 1000)}` : 'Jira: No Jira data'}

${result.analyses.slack ? `Slack: Found ${result.analyses.slack.stats.totalMessages} messages\n${result.analyses.slack.summary.substring(0, 500)}` : 'Slack: No Slack data'}

${result.analyses.linear ? `Linear: Found ${result.analyses.linear.stats.totalIssues} issues\n${result.analyses.linear.summary.substring(0, 1000)}` : 'Linear: No Linear data'}`;

  // Add web search results
  if (webSearchResult && webSearchResult.results.length > 0) {
    synthesisPrompt += `\n\nWeb Research Results (${webSearchResult.results.length} sources):\n`;
    webSearchResult.results.slice(0, 5).forEach((result, idx) => {
      synthesisPrompt += `${idx + 1}. ${result.title} (${result.url})\n`;
      synthesisPrompt += `   ${result.snippet.substring(0, 300)}...\n\n`;
    });
  }

  // Add codebase search results
  if (codebaseSearchResult && codebaseSearchResult.results.chunks.length > 0) {
    synthesisPrompt += `\n\nSemantic Codebase Search Results (${codebaseSearchResult.results.chunks.length} relevant chunks):\n`;
    codebaseSearchResult.results.chunks.slice(0, 5).forEach((chunk, idx) => {
      synthesisPrompt += `${idx + 1}. ${chunk.path}:${chunk.name} (similarity: ${chunk.similarity.toFixed(3)})\n`;
      if (chunk.signature) {
        synthesisPrompt += `   ${chunk.signature.substring(0, 200)}...\n\n`;
      }
    });
  }

  // Add SEO keywords
  if (seoKeywordsResult && seoKeywordsResult.primaryKeywords.length > 0) {
    synthesisPrompt += `\n\nSEO Keywords:\n`;
    synthesisPrompt += `Primary: ${seoKeywordsResult.primaryKeywords.join(', ')}\n`;
    synthesisPrompt += `Long-tail: ${seoKeywordsResult.longTailKeywords.join(', ')}\n`;
  }

  synthesisPrompt += `\n\nProvide a structured research summary with:
1. Key findings from each integration (especially codebase structure and functionality)
2. Common themes and patterns
3. Important technical details to include in the article
4. Code examples and implementation details when relevant
5. Any gaps in information
6. Relevant information from web research
7. SEO considerations based on keywords`;

  // Store the prompt for transparency
  result.synthesis.prompt = synthesisPrompt;

  try {
    const synthesisResponse = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are an expert research synthesizer. Create clear, structured research summaries.' },
        { role: 'user', content: synthesisPrompt },
      ],
      max_tokens: 2000,
    });

    result.synthesis.response = synthesisResponse.choices[0].message.content || '';
    result.synthesis.tokensUsed = {
      prompt: synthesisResponse.usage?.prompt_tokens,
      completion: synthesisResponse.usage?.completion_tokens,
      total: synthesisResponse.usage?.total_tokens,
    };
    result.findings = result.synthesis.response;

    // Assess confidence with detailed factors
    const confidenceFactors = [];
    let confidenceScore = 0;

    if (integrationData.length > 10) {
      confidenceScore += 3;
      confidenceFactors.push({ factor: 'Data volume', score: 3, reason: `${integrationData.length} documents found` });
    } else if (integrationData.length > 3) {
      confidenceScore += 2;
      confidenceFactors.push({ factor: 'Data volume', score: 2, reason: `${integrationData.length} documents found` });
    } else {
      confidenceScore += 1;
      confidenceFactors.push({ factor: 'Data volume', score: 1, reason: `Only ${integrationData.length} documents found` });
      result.gaps.push('Limited data from integrations');
    }

    if (result.analyses.github?.hasCodeContent) {
      confidenceScore += 2;
      confidenceFactors.push({ factor: 'Code content', score: 2, reason: 'Has indexed code chunks' });
    }

    if (Object.values(result.analyses).filter(a => a?.analyzed).length > 2) {
      confidenceScore += 2;
      confidenceFactors.push({ factor: 'Multi-source', score: 2, reason: 'Data from multiple sources' });
    }

    result.confidenceFactors = confidenceFactors;
    result.confidence = confidenceScore >= 6 ? 'HIGH' : confidenceScore >= 4 ? 'MEDIUM' : 'LOW';

    result.timing.phases.synthesis = Date.now() - synthesisStart;

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'synthesis',
        message: 'Research synthesis complete',
        progressStatus: 'complete',
        data: {
          confidence: result.confidence,
          tokensUsed: result.synthesis.tokensUsed,
        },
      });
    }
  } catch (error) {
    console.error('[ResearchService] Error synthesizing findings:', error);
    result.synthesis.error = error.message;
    result.findings = 'Research completed but synthesis failed. Using raw data.';
    result.gaps.push('AI synthesis failed');
  }

  // Store search results in result
  result.searches = {
    webSearch: webSearchResult ? {
      success: webSearchResult.success,
      timing: webSearchResult.timing,
      summary: webSearchResult.summary,
      results: webSearchResult.results.slice(0, 5).map(r => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
        relevance: r.relevance,
        source: r.source,
      })),
    } : null,
    codebaseSearch: codebaseSearchResult ? {
      success: codebaseSearchResult.success,
      timing: codebaseSearchResult.timing,
      summary: codebaseSearchResult.summary,
      topChunks: codebaseSearchResult.results.chunks.slice(0, 5),
      topFiles: codebaseSearchResult.results.files.slice(0, 3),
    } : null,
    seoKeywords: seoKeywordsResult ? {
      success: seoKeywordsResult.success,
      timing: seoKeywordsResult.timing,
      primaryKeywords: seoKeywordsResult.primaryKeywords,
      longTailKeywords: seoKeywordsResult.longTailKeywords,
      keywords: seoKeywordsResult.keywords,
    } : null,
  };

  // Build data usage summary
  result.dataUsed.totalSources = Object.values(result.analyses).filter(a => a?.analyzed).length;
  for (const [source, analysis] of Object.entries(result.analyses)) {
    if (analysis?.analyzed) {
      result.dataUsed.sourceBreakdown[source] = analysis.stats;
    }
  }

  // Add search data to dataUsed
  if (webSearchResult) {
    result.dataUsed.webSearchResults = webSearchResult.summary.urlsSuccessful;
  }
  if (codebaseSearchResult) {
    result.dataUsed.codebaseSearchResults = codebaseSearchResult.summary.chunksFound;
  }

  // Add sample data for frontend display
  result.dataUsed.sampleData = integrationData.slice(0, 5).map(d => ({
    id: d.id,
    source: d.source,
    type: d.type,
    preview: JSON.stringify(d).substring(0, 200) + '...',
  }));

  // Generate recommendations
  if (result.confidence === 'LOW') {
    result.recommendations.push('Consider adding more data sources for better article quality');
  }
  if (!result.analyses.github?.hasCodeContent) {
    result.recommendations.push('Index codebase for technical documentation');
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  console.log(`[ResearchService] Research complete in ${result.timing.durationMs}ms with ${result.confidence} confidence`);

  return result;
}

module.exports = {
  performResearch,
};

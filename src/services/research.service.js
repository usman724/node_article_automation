/**
 * Research Service - Analyzes integration data and synthesizes findings
 */
const OpenAI = require('openai');
const config = require('../config');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Perform research on fetched data (streaming version with progress callbacks)
 */
async function performResearch(integrationData, userMessage, articleType, sendEvent = null) {
  console.log('[ResearchService] Starting research phase...');

  const researchFindings = {
    integrationData: integrationData,
    codebaseAnalysis: null,
    jiraAnalysis: null,
    slackAnalysis: null,
    linearAnalysis: null,
    webSearch: null,
    confidence: 'MEDIUM',
    gaps: [],
    findings: '',
  };

  // Analyze by source type
  const githubData = integrationData.filter(d => d.source === 'github');
  const jiraData = integrationData.filter(d => d.source === 'jira');
  const slackData = integrationData.filter(d => d.source === 'slack');
  const linearData = integrationData.filter(d => d.source === 'linear');

  // Codebase analysis (from GitHub)
  if (githubData.length > 0) {
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'github',
        message: 'Analyzing GitHub codebase...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing codebase from GitHub data...');
    const codebaseJobs = githubData.filter(d => d.type === 'codebase_job');
    const regularGitHub = githubData.filter(d => d.type !== 'codebase_job');

    let codebaseText = '';
    let totalChunks = 0;
    let totalFiles = 0;

    if (codebaseJobs.length > 0) {
      for (const job of codebaseJobs) {
        const repoInfo = job.jobData?.repoInfo;
        const repoName = repoInfo ? `${repoInfo.owner}/${repoInfo.repo}` : job.orgId;

        codebaseText += `Repository: ${repoName}\n`;
        codebaseText += `Branch: ${repoInfo?.branch || 'main'}\n`;
        codebaseText += `Total Files in Job: ${job.jobData?.totalFiles || 0}\n`;

        if (job.codeChunks && job.codeChunks.length > 0) {
          totalChunks += job.codeChunks.length;
          codebaseText += `Code Chunks Found: ${job.codeChunks.length}\n`;
          job.codeChunks.slice(0, 5).forEach((chunk, idx) => {
            codebaseText += `  ${idx + 1}. ${chunk.path}:${chunk.name} (${chunk.type})\n`;
            if (chunk.signature) {
              codebaseText += `     Signature: ${chunk.signature.substring(0, 100)}\n`;
            }
          });
        }

        if (job.codeFiles && job.codeFiles.length > 0) {
          totalFiles += job.codeFiles.length;
          codebaseText += `Code Files Found: ${job.codeFiles.length}\n`;
        }

        codebaseText += '\n';
      }
    }

    regularGitHub.forEach(d => {
      if (d.repo && d.owner) {
        codebaseText += `Repository: ${d.owner}/${d.repo}\nDescription: ${d.description || ''}\nIndexed Files: ${d.indexedFiles || 0}\nIndexed Chunks: ${d.indexedChunks || 0}\n\n`;
        totalFiles += d.indexedFiles || 0;
        totalChunks += d.indexedChunks || 0;
      }
    });

    researchFindings.codebaseAnalysis = {
      repos: githubData.length,
      totalIndexedFiles: totalFiles,
      totalIndexedChunks: totalChunks,
      summary: codebaseText,
      hasCodeContent: codebaseJobs.length > 0 && (codebaseJobs[0].codeChunks?.length > 0 || codebaseJobs[0].codeFiles?.length > 0),
    };

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'github',
        message: 'GitHub analysis complete',
        progressStatus: 'complete',
        data: { repos: githubData.length, files: totalFiles, chunks: totalChunks },
      });
    }
  }

  // Jira analysis
  if (jiraData.length > 0) {
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'jira',
        message: 'Analyzing Jira issues...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing Jira issues...');
    const issues = jiraData.map(d => ({
      key: d.key || d.id,
      summary: d.summary || '',
      description: d.description || '',
      status: d.status || '',
      priority: d.priority || '',
    }));

    researchFindings.jiraAnalysis = {
      totalIssues: issues.length,
      issues: issues.slice(0, 20),
      summary: issues.map(i => `${i.key}: ${i.summary} (${i.status})`).join('\n'),
    };

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'jira',
        message: 'Jira analysis complete',
        progressStatus: 'complete',
        data: { totalIssues: issues.length },
      });
    }
  }

  // Slack analysis
  if (slackData.length > 0) {
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'slack',
        message: 'Analyzing Slack messages...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing Slack messages...');
    const messages = slackData.map(d => ({
      text: d.text || '',
      userId: d.userId || '',
      timestamp: d.timestamp || '',
    }));

    researchFindings.slackAnalysis = {
      totalMessages: messages.length,
      messages: messages.slice(0, 50),
      summary: messages.map(m => m.text).join('\n').substring(0, 2000),
    };

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'slack',
        message: 'Slack analysis complete',
        progressStatus: 'complete',
        data: { totalMessages: messages.length },
      });
    }
  }

  // Linear analysis
  if (linearData.length > 0) {
    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'linear',
        message: 'Analyzing Linear issues...',
        progressStatus: 'in_progress',
      });
    }

    console.log('[ResearchService] Analyzing Linear issues...');
    const issues = linearData.map(d => ({
      identifier: d.identifier || d.id,
      title: d.title || '',
      description: d.description || '',
      state: d.state || '',
    }));

    researchFindings.linearAnalysis = {
      totalIssues: issues.length,
      issues: issues.slice(0, 20),
      summary: issues.map(i => `${i.identifier}: ${i.title} (${i.state})`).join('\n'),
    };

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'linear',
        message: 'Linear analysis complete',
        progressStatus: 'complete',
        data: { totalIssues: issues.length },
      });
    }
  }

  // Synthesize findings using AI
  if (sendEvent) {
    sendEvent('research', 'progress', {
      subStep: 'synthesis',
      message: 'Synthesizing research findings...',
      progressStatus: 'in_progress',
    });
  }

  console.log('[ResearchService] Synthesizing research findings...');

  let codebaseDetails = 'No codebase data';
  if (researchFindings.codebaseAnalysis) {
    codebaseDetails = `Found ${researchFindings.codebaseAnalysis.repos} repositories with ${researchFindings.codebaseAnalysis.totalIndexedFiles} files and ${researchFindings.codebaseAnalysis.totalIndexedChunks} chunks indexed.\n\n${researchFindings.codebaseAnalysis.summary}`;

    const githubCodebaseData = integrationData.filter(d => d.source === 'github' && d.type === 'codebase_job');
    if (githubCodebaseData.length > 0 && githubCodebaseData[0].codeChunks) {
      codebaseDetails += '\n\nCode Chunks Details:\n';
      githubCodebaseData[0].codeChunks.slice(0, 10).forEach((chunk, idx) => {
        codebaseDetails += `\n${idx + 1}. File: ${chunk.path}\n`;
        codebaseDetails += `   Function/Class: ${chunk.name} (${chunk.type})\n`;
        if (chunk.signature) {
          codebaseDetails += `   Signature: ${chunk.signature}\n`;
        }
        if (chunk.code) {
          codebaseDetails += `   Code: ${chunk.code.substring(0, 200)}...\n`;
        }
      });
    }
  }

  const synthesisPrompt = `Based on the following integration data, create a comprehensive research summary for generating a ${articleType} article.

User Request: ${userMessage || 'Generate article from integration data'}

Integration Data:
Codebase: ${codebaseDetails}

${researchFindings.jiraAnalysis ? `Jira: Found ${researchFindings.jiraAnalysis.totalIssues} issues\n${researchFindings.jiraAnalysis.summary.substring(0, 1000)}` : 'Jira: No Jira data'}

${researchFindings.slackAnalysis ? `Slack: Found ${researchFindings.slackAnalysis.totalMessages} messages\n${researchFindings.slackAnalysis.summary.substring(0, 500)}` : 'Slack: No Slack data'}

${researchFindings.linearAnalysis ? `Linear: Found ${researchFindings.linearAnalysis.totalIssues} issues\n${researchFindings.linearAnalysis.summary.substring(0, 1000)}` : 'Linear: No Linear data'}

Provide a structured research summary with:
1. Key findings from each integration (especially codebase structure and functionality)
2. Common themes and patterns
3. Important technical details to include in the article
4. Code examples and implementation details when relevant
5. Any gaps in information`;

  try {
    const synthesisResponse = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are an expert research synthesizer. Create clear, structured research summaries.' },
        { role: 'user', content: synthesisPrompt },
      ],
      max_tokens: 2000,
    });

    researchFindings.findings = synthesisResponse.choices[0].message.content || '';

    // Assess confidence
    if (integrationData.length > 10) {
      researchFindings.confidence = 'HIGH';
    } else if (integrationData.length > 3) {
      researchFindings.confidence = 'MEDIUM';
    } else {
      researchFindings.confidence = 'LOW';
      researchFindings.gaps.push('Limited data from integrations');
    }

    if (sendEvent) {
      sendEvent('research', 'progress', {
        subStep: 'synthesis',
        message: 'Research synthesis complete',
        progressStatus: 'complete',
        data: { confidence: researchFindings.confidence },
      });
    }
  } catch (error) {
    console.error('[ResearchService] Error synthesizing findings:', error);
    researchFindings.findings = 'Research completed but synthesis failed. Using raw data.';
  }

  console.log('[ResearchService] Research phase complete');
  return researchFindings;
}

module.exports = {
  performResearch,
};

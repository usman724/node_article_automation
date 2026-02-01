/**
 * Research Plan Utility - Classifies queries and determines which research sources to enable
 * Based on query type and article type, dynamically enables/disables research sources
 */

const OpenAI = require('openai');
const config = require('../config');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Content kinds that queries can be classified into
 */
const ContentKind = {
  BLOG: 'blog',
  HELPDESK: 'helpdesk',
  CODE_RESEARCH: 'code_research',
  CONTENT_GAP: 'content_gap',
  DATABASE_SEARCH: 'database_search',
  CHANGELOG: 'changelog',
  GENERIC: 'generic',
};

/**
 * Research source IDs
 */
const ResearchSource = {
  GITHUB: 'github',
  JIRA: 'jira',
  SLACK: 'slack',
  LINEAR: 'linear',
  DISCORD: 'discord',
  CRISP: 'crisp',
  HELPSCOUT: 'helpscout',
  MISSIVE: 'missive',
  FEATUREBASE: 'featurebase',
  WEB_SEARCH: 'web_search',
  CODEBASE_SEARCH: 'codebase_search',
  SEO: 'seo',
};

/**
 * Classify query using AI to determine content kind
 * @param {string} userMessage - User's query/prompt
 * @param {string} articleType - Article type from request (helpdesk, blog, etc.)
 * @returns {Promise<string>} Content kind
 */
async function classifyQueryWithAI(userMessage, articleType) {
  console.log('[ResearchPlan] Classifying query with AI...');

  const classificationPrompt = `Classify the following query into one of these content kinds:

Content Kinds:
- "blog" - Blog articles, thought leadership, industry trends, educational content
- "helpdesk" - Help documentation, how-to guides, troubleshooting, user support content
- "code_research" - Understanding codebase, finding code, technical implementation details
- "content_gap" - Finding missing content, identifying gaps in documentation
- "database_search" - Searching through tickets, messages, or other structured data
- "changelog" - Release notes, updates, what's new, version changes
- "generic" - General purpose, unclear intent, or doesn't fit other categories

Query: "${userMessage}"
Article Type Provided: "${articleType || 'not specified'}"

Consider:
- If articleType is "blog", likely "blog"
- If articleType is "helpdesk", likely "helpdesk"
- If query asks about code, functions, or implementation → "code_research"
- If query asks what's missing or what customers need → "content_gap"
- If query asks to search/find in tickets/messages → "database_search"
- If query asks about changes, updates, releases → "changelog"

Return ONLY the content kind (one word, lowercase, no quotes, no explanation).`;

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are an expert at classifying content queries. Return only the content kind.',
        },
        { role: 'user', content: classificationPrompt },
      ],
      max_tokens: 50,
      temperature: 0.3,
    });

    const kind = response.choices[0].message.content.trim().toLowerCase();
    
    // Validate and normalize
    const validKinds = Object.values(ContentKind);
    if (validKinds.includes(kind)) {
      console.log(`[ResearchPlan] Query classified as: ${kind}`);
      return kind;
    }

    // Fallback based on articleType
    if (articleType === 'blog') return ContentKind.BLOG;
    if (articleType === 'helpdesk') return ContentKind.HELPDESK;
    
    console.log(`[ResearchPlan] Invalid classification "${kind}", defaulting to generic`);
    return ContentKind.GENERIC;
  } catch (error) {
    console.error('[ResearchPlan] Error classifying query:', error);
    // Fallback based on articleType
    if (articleType === 'blog') return ContentKind.BLOG;
    if (articleType === 'helpdesk') return ContentKind.HELPDESK;
    return ContentKind.GENERIC;
  }
}

/**
 * Get enabled research sources for a content kind
 * @param {string} kind - Content kind
 * @returns {Set<string>} Set of enabled research source IDs
 */
function getEnabledSourcesForKind(kind) {
  const enabledSources = new Set();

  switch (kind) {
    case ContentKind.BLOG:
      // Blog articles: web search, SEO, org context, codebase (for technical blogs)
      enabledSources.add(ResearchSource.WEB_SEARCH);
      enabledSources.add(ResearchSource.SEO);
      enabledSources.add(ResearchSource.GITHUB); // For technical blogs
      enabledSources.add(ResearchSource.CODEBASE_SEARCH);
      enabledSources.add(ResearchSource.LINEAR); // For product context
      break;

    case ContentKind.HELPDESK:
      // Helpdesk: tickets, help center, internal docs, codebase, org context, web
      enabledSources.add(ResearchSource.JIRA);
      enabledSources.add(ResearchSource.LINEAR);
      enabledSources.add(ResearchSource.SLACK);
      enabledSources.add(ResearchSource.CRISP);
      enabledSources.add(ResearchSource.HELPSCOUT);
      enabledSources.add(ResearchSource.MISSIVE);
      enabledSources.add(ResearchSource.FEATUREBASE);
      enabledSources.add(ResearchSource.GITHUB);
      enabledSources.add(ResearchSource.CODEBASE_SEARCH);
      enabledSources.add(ResearchSource.WEB_SEARCH);
      break;

    case ContentKind.CODE_RESEARCH:
      // Code research: codebase, GitHub commits, org context
      enabledSources.add(ResearchSource.GITHUB);
      enabledSources.add(ResearchSource.CODEBASE_SEARCH);
      enabledSources.add(ResearchSource.LINEAR); // For context
      break;

    case ContentKind.CONTENT_GAP:
      // Content gap: help center, tickets, internal docs
      enabledSources.add(ResearchSource.JIRA);
      enabledSources.add(ResearchSource.LINEAR);
      enabledSources.add(ResearchSource.SLACK);
      enabledSources.add(ResearchSource.CRISP);
      enabledSources.add(ResearchSource.HELPSCOUT);
      enabledSources.add(ResearchSource.MISSIVE);
      enabledSources.add(ResearchSource.FEATUREBASE);
      break;

    case ContentKind.DATABASE_SEARCH:
      // Database search: all integration sources
      enabledSources.add(ResearchSource.GITHUB);
      enabledSources.add(ResearchSource.JIRA);
      enabledSources.add(ResearchSource.LINEAR);
      enabledSources.add(ResearchSource.SLACK);
      enabledSources.add(ResearchSource.DISCORD);
      enabledSources.add(ResearchSource.CRISP);
      enabledSources.add(ResearchSource.HELPSCOUT);
      enabledSources.add(ResearchSource.MISSIVE);
      enabledSources.add(ResearchSource.FEATUREBASE);
      enabledSources.add(ResearchSource.CODEBASE_SEARCH);
      break;

    case ContentKind.CHANGELOG:
      // Changelog: GitHub commits, codebase, internal docs, org context
      enabledSources.add(ResearchSource.GITHUB);
      enabledSources.add(ResearchSource.CODEBASE_SEARCH);
      enabledSources.add(ResearchSource.LINEAR);
      enabledSources.add(ResearchSource.JIRA);
      break;

    case ContentKind.GENERIC:
    default:
      // Generic: most sources except SEO
      enabledSources.add(ResearchSource.GITHUB);
      enabledSources.add(ResearchSource.JIRA);
      enabledSources.add(ResearchSource.LINEAR);
      enabledSources.add(ResearchSource.SLACK);
      enabledSources.add(ResearchSource.CODEBASE_SEARCH);
      enabledSources.add(ResearchSource.WEB_SEARCH);
      break;
  }

  return enabledSources;
}

/**
 * Build research task list based on enabled sources
 * @param {Set<string>} enabledSources - Set of enabled research source IDs
 * @returns {Array<Object>} Array of task objects with id and label
 */
function buildTaskList(enabledSources) {
  const tasks = [];

  // Base tasks (always shown)
  tasks.push({
    id: 'thinking',
    label: 'Plan research strategy',
    source: null,
  });

  tasks.push({
    id: 'review_documentation',
    label: 'Check for similar existing content',
    source: null,
  });

  // Source-specific tasks
  const sourceTaskMap = {
    [ResearchSource.GITHUB]: {
      id: 'github',
      label: 'Analyze codebase and repositories',
      source: ResearchSource.GITHUB,
    },
    [ResearchSource.JIRA]: {
      id: 'jira',
      label: 'Review Jira issues and tickets',
      source: ResearchSource.JIRA,
    },
    [ResearchSource.LINEAR]: {
      id: 'linear',
      label: 'Review Linear issues',
      source: ResearchSource.LINEAR,
    },
    [ResearchSource.SLACK]: {
      id: 'slack',
      label: 'Analyze Slack messages',
      source: ResearchSource.SLACK,
    },
    [ResearchSource.DISCORD]: {
      id: 'discord',
      label: 'Analyze Discord messages',
      source: ResearchSource.DISCORD,
    },
    [ResearchSource.CRISP]: {
      id: 'crisp',
      label: 'Review Crisp conversations',
      source: ResearchSource.CRISP,
    },
    [ResearchSource.HELPSCOUT]: {
      id: 'helpscout',
      label: 'Review HelpScout conversations',
      source: ResearchSource.HELPSCOUT,
    },
    [ResearchSource.MISSIVE]: {
      id: 'missive',
      label: 'Review Missive conversations',
      source: ResearchSource.MISSIVE,
    },
    [ResearchSource.FEATUREBASE]: {
      id: 'featurebase',
      label: 'Review Featurebase feedback',
      source: ResearchSource.FEATUREBASE,
    },
    [ResearchSource.WEB_SEARCH]: {
      id: 'web_search',
      label: 'Search the web',
      source: ResearchSource.WEB_SEARCH,
    },
    [ResearchSource.CODEBASE_SEARCH]: {
      id: 'codebase_search',
      label: 'Perform semantic codebase search',
      source: ResearchSource.CODEBASE_SEARCH,
    },
    [ResearchSource.SEO]: {
      id: 'seo',
      label: 'Analyze SEO keywords',
      source: ResearchSource.SEO,
    },
  };

  // Add tasks for enabled sources in a logical order
  const orderedSources = [
    ResearchSource.GITHUB,
    ResearchSource.CODEBASE_SEARCH,
    ResearchSource.JIRA,
    ResearchSource.LINEAR,
    ResearchSource.SLACK,
    ResearchSource.DISCORD,
    ResearchSource.CRISP,
    ResearchSource.HELPSCOUT,
    ResearchSource.MISSIVE,
    ResearchSource.FEATUREBASE,
    ResearchSource.WEB_SEARCH,
    ResearchSource.SEO,
  ];

  for (const source of orderedSources) {
    if (enabledSources.has(source) && sourceTaskMap[source]) {
      tasks.push(sourceTaskMap[source]);
    }
  }

  // Final task (always shown)
  tasks.push({
    id: 'synthesis',
    label: 'Summarize research findings',
    source: null,
  });

  return tasks;
}

/**
 * Build research execution plan
 * @param {string} userMessage - User's query/prompt
 * @param {string} articleType - Article type (helpdesk, blog, etc.)
 * @returns {Promise<Object>} Research execution plan
 */
async function buildResearchExecutionPlan(userMessage, articleType) {
  const startTime = Date.now();
  console.log('[ResearchPlan] Building research execution plan...');

  // Classify query
  const kind = await classifyQueryWithAI(userMessage, articleType);

  // Get enabled sources
  const enabledSources = getEnabledSourcesForKind(kind);

  // Build task list
  const tasks = buildTaskList(enabledSources);

  const plan = {
    kind,
    enabledSources: Array.from(enabledSources),
    tasks,
    classification: {
      userMessage,
      articleType,
      classifiedKind: kind,
      classificationTimeMs: Date.now() - startTime,
    },
  };

  console.log(`[ResearchPlan] Plan built: kind=${kind}, enabledSources=${enabledSources.size}, tasks=${tasks.length}`);

  return plan;
}

module.exports = {
  ContentKind,
  ResearchSource,
  classifyQueryWithAI,
  getEnabledSourcesForKind,
  buildTaskList,
  buildResearchExecutionPlan,
};

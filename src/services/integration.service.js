/**
 * Integration Service - Handles fetching data from various integrations
 * Returns detailed structured responses with timing and metadata
 */
const { getFirestore } = require('../config/firebase');
const config = require('../config');

/**
 * Fetch integration data from Firebase with detailed response
 * @returns {Object} Detailed response with timing, sources, and data
 */
async function fetchIntegrationData(integrations, documentIds) {
  const startTime = Date.now();
  const db = getFirestore();

  console.log(`[IntegrationService] Fetching data for integrations: ${JSON.stringify(integrations)}, documentIds: ${JSON.stringify(documentIds)}`);

  // Result structure - detailed for frontend display
  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    summary: {
      totalSources: 0,
      totalDocuments: 0,
      sourcesSearched: [],
      sourcesFound: [],
    },
    sources: {
      github: { searched: false, found: false, count: 0, data: [], metadata: {} },
      jira: { searched: false, found: false, count: 0, data: [], metadata: {} },
      slack: { searched: false, found: false, count: 0, data: [], metadata: {} },
      linear: { searched: false, found: false, count: 0, data: [], metadata: {} },
      discord: { searched: false, found: false, count: 0, data: [], metadata: {} },
      crisp: { searched: false, found: false, count: 0, data: [], metadata: {} },
      helpscout: { searched: false, found: false, count: 0, data: [], metadata: {} },
      missive: { searched: false, found: false, count: 0, data: [], metadata: {} },
      featurebase: { searched: false, found: false, count: 0, data: [], metadata: {} },
    },
    rawData: [], // All data combined for backward compatibility
    errors: [],
  };

  // Determine which sources to fetch
  const sourcesToFetch = integrations === 'all' || (Array.isArray(integrations) && integrations.includes('all'))
    ? ['github', 'jira', 'slack', 'linear', 'discord', 'crisp', 'helpscout', 'missive', 'featurebase']
    : Array.isArray(integrations) ? integrations : [integrations];

  result.summary.sourcesSearched = sourcesToFetch;

  // Check if we're fetching from codebase_index_jobs collection
  const isCodebaseJob = documentIds && Array.isArray(documentIds) &&
    documentIds.some(id => id.includes('github_') && id.includes('_'));

  // Fetch GitHub/Codebase data
  if (isCodebaseJob || (integrations === 'github' && documentIds) || sourcesToFetch.includes('github')) {
    result.sources.github.searched = true;
    const githubStartTime = Date.now();

    try {
      if (isCodebaseJob || (integrations === 'github' && documentIds)) {
        // Fetch from codebase_index_jobs collection
        console.log('[IntegrationService] Fetching from codebase_index_jobs collection...');

        for (const docId of (documentIds || [])) {
          try {
            const jobDoc = await db.collection(config.collections.codebaseJobs).doc(docId).get();
            if (jobDoc.exists) {
              const jobData = jobDoc.data();
              const orgId = jobData.orgId || docId.split('_').slice(0, -1).join('_');

              // Fetch code chunks
              const chunksSnapshot = await db.collection(config.collections.codeChunks)
                .where('orgId', '==', orgId)
                .limit(100)
                .get();

              const chunks = [];
              chunksSnapshot.forEach(doc => {
                const chunkData = doc.data();
                chunks.push({
                  id: doc.id,
                  path: chunkData.path,
                  name: chunkData.name,
                  type: chunkData.type,
                  code: chunkData.code?.substring(0, 500),
                  signature: chunkData.signature,
                  language: chunkData.language,
                });
              });

              // Fetch code files
              const filesSnapshot = await db.collection(config.collections.codeFiles)
                .where('orgId', '==', orgId)
                .limit(50)
                .get();

              const files = [];
              filesSnapshot.forEach(doc => {
                const fileData = doc.data();
                files.push({
                  id: doc.id,
                  path: fileData.path,
                  content: fileData.content?.substring(0, 1000),
                  language: fileData.metadata?.language,
                  size: fileData.size,
                });
              });

              const repoInfo = jobData.repoInfo || {};
              const githubEntry = {
                id: docId,
                source: 'github',
                type: 'codebase_job',
                orgId: orgId,
                repository: {
                  owner: repoInfo.owner,
                  repo: repoInfo.repo,
                  branch: repoInfo.branch || 'main',
                  url: repoInfo.owner && repoInfo.repo ? `https://github.com/${repoInfo.owner}/${repoInfo.repo}` : null,
                },
                stats: {
                  totalFiles: jobData.totalFiles || 0,
                  indexedFiles: files.length,
                  indexedChunks: chunks.length,
                  currentIndex: jobData.currentIndex || 0,
                },
                codeChunks: chunks,
                codeFiles: files,
                indexedAt: jobData.createdAt?.toDate?.()?.toISOString() || null,
              };

              result.sources.github.data.push(githubEntry);
              result.rawData.push(githubEntry);

              console.log(`[IntegrationService] Found job: ${docId}, chunks: ${chunks.length}, files: ${files.length}`);
            }
          } catch (error) {
            console.error(`[IntegrationService] Error fetching job ${docId}:`, error);
            result.errors.push({ source: 'github', docId, error: error.message });
          }
        }
      }

      // Also fetch from editor collection for github if not codebase job
      if (!isCodebaseJob) {
        const editorSnapshot = await db.collection(config.collections.editor)
          .where('source', '==', 'github')
          .limit(50)
          .get();

        editorSnapshot.forEach(doc => {
          const data = doc.data();
          const entry = {
            id: doc.id,
            source: 'github',
            type: 'editor_entry',
            ...data,
          };
          result.sources.github.data.push(entry);
          result.rawData.push(entry);
        });
      }

      result.sources.github.count = result.sources.github.data.length;
      result.sources.github.found = result.sources.github.count > 0;
      result.sources.github.metadata = {
        fetchTimeMs: Date.now() - githubStartTime,
        collections: ['codebase_index_jobs', 'code_chunks', 'code_files', 'editor_anycollectionname'],
      };

      if (result.sources.github.found) {
        result.summary.sourcesFound.push('github');
      }
    } catch (error) {
      console.error('[IntegrationService] GitHub fetch error:', error);
      result.errors.push({ source: 'github', error: error.message });
    }
  }

  // Fetch other integrations
  const otherSources = sourcesToFetch.filter(s => s !== 'github');

  for (const source of otherSources) {
    result.sources[source].searched = true;
    const sourceStartTime = Date.now();

    try {
      let query = db.collection(config.collections.editor).where('source', '==', source);

      if (documentIds && Array.isArray(documentIds) && documentIds.length > 0 && !isCodebaseJob) {
        // Batch queries for document IDs (Firestore limit is 10)
        const { FieldPath } = require('firebase-admin/firestore');
        const batches = [];
        for (let i = 0; i < documentIds.length; i += 10) {
          batches.push(documentIds.slice(i, i + 10));
        }

        for (const batch of batches) {
          const batchSnapshot = await query.where(FieldPath.documentId(), 'in', batch).get();
          batchSnapshot.forEach(doc => {
            const data = doc.data();
            const entry = formatSourceEntry(source, doc.id, data);
            result.sources[source].data.push(entry);
            result.rawData.push(entry);
          });
        }
      } else {
        const snapshot = await query.limit(100).get();
        snapshot.forEach(doc => {
          const data = doc.data();
          const entry = formatSourceEntry(source, doc.id, data);
          result.sources[source].data.push(entry);
          result.rawData.push(entry);
        });
      }

      result.sources[source].count = result.sources[source].data.length;
      result.sources[source].found = result.sources[source].count > 0;
      result.sources[source].metadata = {
        fetchTimeMs: Date.now() - sourceStartTime,
        collection: config.collections.editor,
      };

      if (result.sources[source].found) {
        result.summary.sourcesFound.push(source);
      }
    } catch (error) {
      console.error(`[IntegrationService] ${source} fetch error:`, error);
      result.errors.push({ source, error: error.message });
    }
  }

  // Calculate totals
  result.summary.totalSources = result.summary.sourcesFound.length;
  result.summary.totalDocuments = result.rawData.length;
  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  console.log(`[IntegrationService] Fetch complete: ${result.summary.totalDocuments} documents from ${result.summary.totalSources} sources in ${result.timing.durationMs}ms`);

  return result;
}

/**
 * Format source entry based on source type
 */
function formatSourceEntry(source, id, data) {
  const baseEntry = {
    id,
    source,
    fetchedAt: new Date().toISOString(),
  };

  switch (source) {
    case 'jira':
      return {
        ...baseEntry,
        type: 'issue',
        key: data.key || id,
        summary: data.summary || '',
        description: data.description || '',
        status: data.status || '',
        priority: data.priority || '',
        assignee: data.assignee || null,
        reporter: data.reporter || null,
        created: data.created || null,
        updated: data.updated || null,
        labels: data.labels || [],
        components: data.components || [],
        rawData: data,
      };

    case 'slack':
      return {
        ...baseEntry,
        type: 'message',
        text: data.text || '',
        userId: data.userId || data.user || '',
        channel: data.channel || '',
        timestamp: data.timestamp || data.ts || '',
        threadTs: data.threadTs || null,
        reactions: data.reactions || [],
        rawData: data,
      };

    case 'linear':
      return {
        ...baseEntry,
        type: 'issue',
        identifier: data.identifier || id,
        title: data.title || '',
        description: data.description || '',
        state: data.state || '',
        priority: data.priority || '',
        assignee: data.assignee || null,
        team: data.team || null,
        labels: data.labels || [],
        rawData: data,
      };

    case 'discord':
      return {
        ...baseEntry,
        type: 'message',
        content: data.content || '',
        author: data.author || '',
        channel: data.channel || '',
        timestamp: data.timestamp || '',
        rawData: data,
      };

    case 'crisp':
      return {
        ...baseEntry,
        type: 'conversation',
        sessionId: data.sessionId || '',
        messages: data.messages || [],
        visitor: data.visitor || {},
        rawData: data,
      };

    case 'helpscout':
      return {
        ...baseEntry,
        type: 'conversation',
        subject: data.subject || '',
        status: data.status || '',
        customer: data.customer || {},
        threads: data.threads || [],
        rawData: data,
      };

    case 'missive':
      return {
        ...baseEntry,
        type: 'conversation',
        subject: data.subject || '',
        messages: data.messages || [],
        rawData: data,
      };

    case 'featurebase':
      return {
        ...baseEntry,
        type: 'feedback',
        title: data.title || '',
        description: data.description || '',
        status: data.status || '',
        votes: data.votes || 0,
        rawData: data,
      };

    default:
      return {
        ...baseEntry,
        type: 'unknown',
        rawData: data,
      };
  }
}

/**
 * Search integrations with query (for targeted searches)
 */
async function searchIntegrations(query, sources = ['all'], options = {}) {
  const startTime = Date.now();
  const { limit = 50, includeContent = true } = options;

  const result = {
    success: true,
    query,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    results: [],
    totalMatches: 0,
  };

  // Fetch all and filter (in production, use full-text search)
  const fetchResult = await fetchIntegrationData(sources, null);

  const queryLower = query.toLowerCase();

  for (const item of fetchResult.rawData) {
    const searchableText = JSON.stringify(item).toLowerCase();
    if (searchableText.includes(queryLower)) {
      result.results.push({
        ...item,
        matchScore: calculateMatchScore(searchableText, queryLower),
      });
    }
  }

  // Sort by match score
  result.results.sort((a, b) => b.matchScore - a.matchScore);
  result.results = result.results.slice(0, limit);
  result.totalMatches = result.results.length;

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

/**
 * Calculate simple match score
 */
function calculateMatchScore(text, query) {
  const occurrences = (text.match(new RegExp(query, 'gi')) || []).length;
  return occurrences;
}

module.exports = {
  fetchIntegrationData,
  searchIntegrations,
  formatSourceEntry,
};

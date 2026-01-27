/**
 * Search Service - Provides web search, codebase search, and other research tools
 * Returns detailed structured responses with timing and metadata
 */
const OpenAI = require('openai');
const config = require('../config');
const { getFirestore } = require('../config/firebase');

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Perform web search by fetching content from URLs
 */
async function performWebSearch(questions, urls, brandWebsite) {
  const startTime = Date.now();
  console.log('[SearchService] Performing web search...');

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    input: {
      questions,
      urls: urls.slice(0, 15), // Limit to 15 URLs
      brandWebsite,
    },
    results: [],
    summary: {
      totalUrls: urls.length,
      urlsProcessed: 0,
      urlsSuccessful: 0,
      urlsFailed: 0,
    },
    errors: [],
  };

  for (const url of urls.slice(0, 15)) {
    try {
      console.log(`[SearchService] Fetching content from: ${url}`);
      result.summary.urlsProcessed++;

      // Use Jina AI reader for better content extraction
      const jinaUrl = `https://r.jina.ai/${url}`;
      let content = '';
      let title = '';

      try {
        const jinaResponse = await fetch(jinaUrl, {
          headers: {
            'Accept': 'text/plain',
            'X-Return-Format': 'markdown',
          },
          signal: AbortSignal.timeout(10000),
        });

        if (jinaResponse.ok) {
          content = await jinaResponse.text();
          const titleMatch = content.match(/^#\s+(.+)$/m) || content.match(/^(.{10,100})$/m);
          title = titleMatch ? titleMatch[1].trim() : new URL(url).hostname;
          content = content.substring(0, 5000);
        } else {
          // Fallback: direct fetch
          const directResponse = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ResearchBot/1.0)' },
            signal: AbortSignal.timeout(10000),
          });

          if (directResponse.ok) {
            const html = await directResponse.text();
            const titleMatch = html.match(/<title[^>]*>(.*?)<\/title>/i);
            title = titleMatch ? titleMatch[1].trim() : new URL(url).hostname;

            content = html
              .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
              .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .substring(0, 5000);
          } else {
            throw new Error(`HTTP ${directResponse.status}`);
          }
        }

        // Calculate relevance score
        const relevanceScore = calculateRelevanceScore(content, questions);

        // Determine source
        let source = 'user_provided';
        if (brandWebsite) {
          try {
            const urlHostname = new URL(url).hostname;
            const brandHostname = new URL(brandWebsite).hostname;
            if (urlHostname === brandHostname || urlHostname.replace('www.', '') === brandHostname.replace('www.', '')) {
              source = 'sitemap_discovery';
            }
          } catch {
            // Invalid URL, skip
          }
        }

        result.results.push({
          title: title || `Content from ${new URL(url).hostname}`,
          url,
          snippet: content.substring(0, 500),
          content: content,
          relevance: relevanceScore,
          source,
          hostname: new URL(url).hostname,
        });

        result.summary.urlsSuccessful++;
      } catch (fetchError) {
        console.warn(`[SearchService] Failed to fetch ${url}:`, fetchError);
        result.errors.push({ url, error: fetchError.message });
        result.summary.urlsFailed++;
      }
    } catch (error) {
      console.warn(`[SearchService] Failed to process URL ${url}:`, error);
      result.errors.push({ url, error: error.message });
      result.summary.urlsFailed++;
    }
  }

  // Sort by relevance
  result.results.sort((a, b) => b.relevance - a.relevance);

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  console.log(`[SearchService] Web search complete: ${result.summary.urlsSuccessful} successful, ${result.summary.urlsFailed} failed`);

  return result;
}

/**
 * Calculate relevance score for content based on questions
 */
function calculateRelevanceScore(content, questions) {
  const contentLower = content.toLowerCase();
  const questionTerms = questions.join(' ').toLowerCase().split(/\s+/).filter(term => term.length > 3);
  
  let score = 0;
  for (const term of questionTerms) {
    const occurrences = (contentLower.match(new RegExp(term, 'gi')) || []).length;
    score += occurrences;
  }
  
  // Normalize score (0-1 range)
  return Math.min(1, score / (questionTerms.length * 5));
}

/**
 * Search codebase using semantic search (vector search)
 */
async function searchCodebase(query, orgId, topK = 20) {
  const startTime = Date.now();
  console.log(`[SearchService] Searching codebase: "${query}" (orgId: ${orgId})`);

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    input: {
      query,
      orgId,
      topK,
    },
    results: {
      chunks: [],
      files: [],
      totalMatches: 0,
    },
    summary: {
      chunksFound: 0,
      filesFound: 0,
    },
    errors: [],
  };

  try {
    const db = getFirestore();

    // Generate embedding for query
    const embeddingStart = Date.now();
    let queryEmbedding = null;
    try {
      const embeddingResponse = await openai.embeddings.create({
        model: 'text-embedding-3-small',
        input: query,
      });
      queryEmbedding = embeddingResponse.data[0].embedding;
      const embeddingTime = Date.now() - embeddingStart;
      console.log(`[SearchService] Generated embedding in ${embeddingTime}ms`);
    } catch (error) {
      console.error('[SearchService] Embedding generation error:', error);
      result.success = false;
      result.errors.push({ phase: 'embedding', error: error.message });
      result.timing.completedAt = new Date().toISOString();
      result.timing.durationMs = Date.now() - startTime;
      return result;
    }

    // Fetch ALL code chunks for orgId (no artificial 100/200 limit)
    // We paginate in batches to avoid hitting Firestore hard limits.
    const chunks = [];
    try {
      let query = db.collection(config.collections.codeChunks)
        .where('orgId', '==', orgId);

      let lastDoc = null;
      const batchSize = 500; // Reasonable batch size; we loop until exhausted

      while (true) {
        let q = query.orderBy('__name__').limit(batchSize);
        if (lastDoc) {
          q = q.startAfter(lastDoc);
        }

        const snapshot = await q.get();
        if (snapshot.empty) {
          break;
        }

        snapshot.forEach(doc => {
          const chunkData = doc.data();
          if (chunkData.embedding && Array.isArray(chunkData.embedding)) {
            chunks.push({
              id: doc.id,
              path: chunkData.path,
              name: chunkData.name,
              type: chunkData.type,
              code: chunkData.code,
              signature: chunkData.signature,
              embedding: chunkData.embedding,
              language: chunkData.language,
            });
          }
        });

        lastDoc = snapshot.docs[snapshot.docs.length - 1];

        // Safety guard: don't pull more than 5000 chunks in one search
        if (chunks.length >= 5000) {
          console.warn('[SearchService] Reached 5000 chunk limit for codebase search, stopping pagination');
          break;
        }
      }
    } catch (error) {
      console.error('[SearchService] Error fetching chunks:', error);
      result.success = false;
      result.errors.push({ phase: 'fetch_chunks', error: error.message });
      result.timing.completedAt = new Date().toISOString();
      result.timing.durationMs = Date.now() - startTime;
      return result;
    }

    console.log(`[SearchService] Found ${chunks.length} chunks with embeddings for orgId=${orgId}`);

    // Calculate cosine similarity
    const similarities = chunks.map(chunk => {
      const similarity = cosineSimilarity(queryEmbedding, chunk.embedding);
      return {
        ...chunk,
        similarity,
      };
    });

    // Sort by similarity and take top K
    similarities.sort((a, b) => b.similarity - a.similarity);
    const topChunks = similarities.slice(0, topK);

    result.results.chunks = topChunks.map(chunk => ({
      path: chunk.path,
      name: chunk.name,
      type: chunk.type,
      signature: chunk.signature,
      code: chunk.code?.substring(0, 500),
      similarity: chunk.similarity,
      language: chunk.language,
    }));

    result.summary.chunksFound = topChunks.length;
    result.results.totalMatches = topChunks.length;

    // Group by file
    const filesMap = new Map();
    topChunks.forEach(chunk => {
      if (!filesMap.has(chunk.path)) {
        filesMap.set(chunk.path, {
          path: chunk.path,
          chunks: [],
          maxSimilarity: chunk.similarity,
        });
      }
      filesMap.get(chunk.path).chunks.push({
        name: chunk.name,
        type: chunk.type,
        similarity: chunk.similarity,
      });
      if (chunk.similarity > filesMap.get(chunk.path).maxSimilarity) {
        filesMap.get(chunk.path).maxSimilarity = chunk.similarity;
      }
    });

    result.results.files = Array.from(filesMap.values())
      .sort((a, b) => b.maxSimilarity - a.maxSimilarity)
      .slice(0, 10);

    result.summary.filesFound = result.results.files.length;

  } catch (error) {
    console.error('[SearchService] Codebase search error:', error);
    result.success = false;
    result.errors.push({ error: error.message });
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  console.log(`[SearchService] Codebase search complete: ${result.summary.chunksFound} chunks, ${result.summary.filesFound} files`);

  return result;
}

/**
 * Calculate cosine similarity between two vectors
 */
function cosineSimilarity(vecA, vecB) {
  if (vecA.length !== vecB.length) return 0;

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dotProduct / denominator;
}

/**
 * Analyze SEO keywords
 */
async function analyzeSEOKeywords(userWants) {
  const startTime = Date.now();
  console.log('[SearchService] Analyzing SEO keywords...');

  const result = {
    success: true,
    timing: {
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: 0,
    },
    input: {
      userWants,
    },
    keywords: [],
    primaryKeywords: [],
    longTailKeywords: [],
  };

  try {
    const prompt = `Analyze the following user request and extract relevant SEO keywords:

User Request: ${userWants}

Provide:
1. Primary keywords (1-3 main terms)
2. Long-tail keywords (3-5 specific phrases)
3. Related terms (5-10 related keywords)

Return as JSON:
{
  "primary": ["keyword1", "keyword2"],
  "longTail": ["long tail phrase 1", "long tail phrase 2"],
  "related": ["term1", "term2"]
}`;

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are an SEO expert. Extract relevant keywords from user requests.' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 300,
    });

    const data = JSON.parse(response.choices[0].message.content);
    result.primaryKeywords = data.primary || [];
    result.longTailKeywords = data.longTail || [];
    result.keywords = [...result.primaryKeywords, ...result.longTailKeywords, ...(data.related || [])];

  } catch (error) {
    console.error('[SearchService] SEO analysis error:', error);
    result.success = false;
    result.error = error.message;
  }

  result.timing.completedAt = new Date().toISOString();
  result.timing.durationMs = Date.now() - startTime;

  return result;
}

/**
 * Infer official documentation URLs for well-known integrations
 */
function inferOfficialDocsUrls(userWants) {
  const urls = [];
  const lowerWants = userWants.toLowerCase();

  const knownIntegrations = {
    'stripe': ['https://stripe.com/docs', 'https://stripe.com/docs/api'],
    'slack': ['https://api.slack.com/docs', 'https://api.slack.com/authentication/oauth-v2'],
    'google oauth': ['https://developers.google.com/identity/protocols/oauth2'],
    'oauth': ['https://oauth.net/2/'],
    'saml': ['https://en.wikipedia.org/wiki/Security_Assertion_Markup_Language'],
    'twilio': ['https://www.twilio.com/docs'],
    'sendgrid': ['https://docs.sendgrid.com/'],
    'aws': ['https://docs.aws.amazon.com/'],
    'azure': ['https://docs.microsoft.com/azure'],
    'github': ['https://docs.github.com/'],
    'shopify': ['https://shopify.dev/docs'],
    'wordpress': ['https://developer.wordpress.org/'],
    'salesforce': ['https://developer.salesforce.com/docs'],
    'zendesk': ['https://developer.zendesk.com/documentation'],
    'intercom': ['https://developers.intercom.com/'],
    'hubspot': ['https://developers.hubspot.com/docs/api/overview'],
  };

  for (const [keyword, docUrls] of Object.entries(knownIntegrations)) {
    if (lowerWants.includes(keyword)) {
      urls.push(...docUrls);
      break;
    }
  }

  return urls;
}

/**
 * Extract URLs from codebase data
 */
function extractUrlsFromCodebase(codebaseData) {
  const urls = [];
  const urlPattern = /https?:\/\/[^\s<>"']+/gi;

  if (!codebaseData || !codebaseData.codeSnippets) return urls;

  for (const snippet of codebaseData.codeSnippets.slice(0, 10)) {
    const code = snippet.code || snippet.signature || '';
    const matches = code.match(urlPattern);
    if (matches) {
      urls.push(...matches);
    }
  }

  return Array.from(new Set(urls));
}

module.exports = {
  performWebSearch,
  searchCodebase,
  analyzeSEOKeywords,
  inferOfficialDocsUrls,
  extractUrlsFromCodebase,
};

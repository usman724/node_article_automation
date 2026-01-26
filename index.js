require('dotenv').config();
const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');
const OpenAI = require('openai');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Initialize Firebase Admin SDK
function initializeFirebase() {
  if (admin.apps.length > 0) {
    return admin.apps[0];
  }

  // Try full JSON service account
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    try {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
      return admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'notionbear-3e1e0.appspot.com',
      });
    } catch (error) {
      console.warn('Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:', error);
    }
  }

  // Try individual env vars
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'notionbear-3e1e0.appspot.com',
    });
  }

  throw new Error('Firebase Admin SDK not configured. Set FIREBASE_SERVICE_ACCOUNT_KEY or individual env vars.');
}

// Initialize Firebase
const firebaseApp = initializeFirebase();
const db = admin.firestore();
const FIREBASE_COLLECTION = 'editor_anycollectionname';
const ARTICLES_COLLECTION = 'generated_articles';

// Initialize AI clients
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Fetch integration data from Firebase
 */
async function fetchIntegrationData(integrations, documentIds) {
  console.log(`📥 Fetching data for integrations: ${JSON.stringify(integrations)}, documentIds: ${JSON.stringify(documentIds)}`);
  
  const allData = [];
  
  // Check if we're fetching from codebase_index_jobs collection
  const isCodebaseJob = documentIds && Array.isArray(documentIds) && 
    documentIds.some(id => id.includes('github_') && id.includes('_'));
  
  if (isCodebaseJob || (integrations === 'github' && documentIds)) {
    // Fetch from codebase_index_jobs collection
    console.log('📦 Fetching from codebase_index_jobs collection...');
    
    for (const docId of documentIds) {
      try {
        const jobDoc = await db.collection('codebase_index_jobs').doc(docId).get();
        if (jobDoc.exists) {
          const jobData = jobDoc.data();
          console.log(`✅ Found job: ${docId}, orgId: ${jobData.orgId}, files: ${jobData.files?.length || 0}`);
          
          // Extract orgId from job
          const orgId = jobData.orgId || docId.split('_').slice(0, -1).join('_');
          
          // Fetch code chunks for this orgId
          try {
            const chunksSnapshot = await db.collection('code_chunks')
              .where('orgId', '==', orgId)
              .limit(100) // Limit to 100 chunks for context
              .get();
            
            const chunks = [];
            chunksSnapshot.forEach(doc => {
              const chunkData = doc.data();
              chunks.push({
                path: chunkData.path,
                name: chunkData.name,
                type: chunkData.type,
                code: chunkData.code?.substring(0, 500), // Limit code length
                signature: chunkData.signature
              });
            });
            
            console.log(`✅ Found ${chunks.length} code chunks for orgId: ${orgId}`);
            
            // Fetch code files for this orgId
            const filesSnapshot = await db.collection('code_files')
              .where('orgId', '==', orgId)
              .limit(50)
              .get();
            
            const files = [];
            filesSnapshot.forEach(doc => {
              const fileData = doc.data();
              files.push({
                path: fileData.path,
                content: fileData.content?.substring(0, 1000), // Limit content length
                language: fileData.metadata?.language
              });
            });
            
            console.log(`✅ Found ${files.length} code files for orgId: ${orgId}`);
            
            allData.push({
              id: docId,
              source: 'github',
              type: 'codebase_job',
              orgId: orgId,
              jobData: {
                totalFiles: jobData.totalFiles || 0,
                currentIndex: jobData.currentIndex || 0,
                repoInfo: jobData.repoInfo || null
              },
              codeChunks: chunks,
              codeFiles: files
            });
          } catch (error) {
            console.error(`Error fetching chunks/files for ${orgId}:`, error);
            // Still add job data even if chunks/files fail
            allData.push({
              id: docId,
              source: 'github',
              type: 'codebase_job',
              orgId: orgId,
              jobData: jobData
            });
          }
        } else {
          console.warn(`⚠️ Job document ${docId} not found in codebase_index_jobs`);
        }
      } catch (error) {
        console.error(`Error fetching job ${docId}:`, error);
      }
    }
  }
  
  // Also fetch from editor_anycollectionname if needed
  const sourcesToFetch = integrations === 'all' || (Array.isArray(integrations) && integrations.includes('all'))
    ? ['github', 'jira', 'slack', 'linear', 'discord', 'crisp', 'helpscout', 'missive', 'featurebase']
    : Array.isArray(integrations) ? integrations : [integrations];

  for (const source of sourcesToFetch) {
    // Skip github if we already fetched from codebase_index_jobs
    if (source === 'github' && isCodebaseJob) continue;
    
    try {
      let query = db.collection(FIREBASE_COLLECTION).where('source', '==', source);
      
      // If specific document IDs provided, filter by them
      if (documentIds && Array.isArray(documentIds) && documentIds.length > 0) {
        // Firestore 'in' query limit is 10, so we need to batch
        const batches = [];
        for (let i = 0; i < documentIds.length; i += 10) {
          const batch = documentIds.slice(i, i + 10);
          batches.push(batch);
        }
        
        const batchResults = await Promise.all(
          batches.map(batch => query.where(admin.firestore.FieldPath.documentId(), 'in', batch).get())
        );
        
        batchResults.forEach(snapshot => {
          snapshot.forEach(doc => {
            allData.push({ id: doc.id, ...doc.data() });
          });
        });
      } else {
        // Get all documents for this source
        const snapshot = await query.get();
        snapshot.forEach(doc => {
          allData.push({ id: doc.id, ...doc.data() });
        });
      }
    } catch (error) {
      console.error(`Error fetching ${source} data:`, error);
    }
  }

  console.log(`✅ Fetched ${allData.length} documents from Firebase`);
  return allData;
}

/**
 * Perform research on the fetched data (streaming version)
 */
async function performResearchStreaming(integrationData, userMessage, articleType, sendEvent) {
  console.log('🔍 Starting research phase (streaming)...');
  
  const researchFindings = {
    integrationData: integrationData,
    codebaseAnalysis: null,
    jiraAnalysis: null,
    slackAnalysis: null,
    linearAnalysis: null,
    webSearch: null,
    confidence: 'MEDIUM',
    gaps: [],
    findings: ''
  };

  // Analyze by source type
  const githubData = integrationData.filter(d => d.source === 'github');
  const jiraData = integrationData.filter(d => d.source === 'jira');
  const slackData = integrationData.filter(d => d.source === 'slack');
  const linearData = integrationData.filter(d => d.source === 'linear');

  // Codebase analysis (from GitHub) - return immediately when done
  if (githubData.length > 0) {
    sendEvent('research', 'progress', { 
      subStep: 'github', 
      message: 'Analyzing GitHub codebase...',
      progressStatus: 'in_progress'
    });
    
    console.log('💻 Analyzing codebase from GitHub data...');
    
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
      hasCodeContent: codebaseJobs.length > 0 && (codebaseJobs[0].codeChunks?.length > 0 || codebaseJobs[0].codeFiles?.length > 0)
    };
    
    // Return GitHub analysis immediately
    sendEvent('research', 'progress', {
      subStep: 'github',
      message: 'GitHub analysis complete',
      progressStatus: 'complete',
      data: {
        repos: githubData.length,
        files: totalFiles,
        chunks: totalChunks
      }
    });
  }

  // Jira analysis - return immediately when done
  if (jiraData.length > 0) {
    sendEvent('research', 'progress', {
      subStep: 'jira',
      message: 'Analyzing Jira issues...',
      progressStatus: 'in_progress'
    });
    
    console.log('🎫 Analyzing Jira issues...');
    const issues = jiraData.map(d => ({
      key: d.key || d.id,
      summary: d.summary || '',
      description: d.description || '',
      status: d.status || '',
      priority: d.priority || ''
    }));

    researchFindings.jiraAnalysis = {
      totalIssues: issues.length,
      issues: issues.slice(0, 20),
      summary: issues.map(i => `${i.key}: ${i.summary} (${i.status})`).join('\n')
    };
    
    sendEvent('research', 'progress', {
      subStep: 'jira',
      message: 'Jira analysis complete',
      progressStatus: 'complete',
      data: { totalIssues: issues.length }
    });
  }

  // Slack analysis
  if (slackData.length > 0) {
    sendEvent('research', 'progress', {
      subStep: 'slack',
      message: 'Analyzing Slack messages...',
      progressStatus: 'in_progress'
    });
    
    console.log('💬 Analyzing Slack messages...');
    const messages = slackData.map(d => ({
      text: d.text || '',
      userId: d.userId || '',
      timestamp: d.timestamp || ''
    }));

    researchFindings.slackAnalysis = {
      totalMessages: messages.length,
      messages: messages.slice(0, 50),
      summary: messages.map(m => m.text).join('\n').substring(0, 2000)
    };
    
    sendEvent('research', 'progress', {
      subStep: 'slack',
      message: 'Slack analysis complete',
      progressStatus: 'complete',
      data: { totalMessages: messages.length }
    });
  }

  // Linear analysis
  if (linearData.length > 0) {
    sendEvent('research', 'progress', {
      subStep: 'linear',
      message: 'Analyzing Linear issues...',
      progressStatus: 'in_progress'
    });
    
    console.log('📋 Analyzing Linear issues...');
    const issues = linearData.map(d => ({
      identifier: d.identifier || d.id,
      title: d.title || '',
      description: d.description || '',
      state: d.state || ''
    }));

    researchFindings.linearAnalysis = {
      totalIssues: issues.length,
      issues: issues.slice(0, 20),
      summary: issues.map(i => `${i.identifier}: ${i.title} (${i.state})`).join('\n')
    };
    
    sendEvent('research', 'progress', {
      subStep: 'linear',
      message: 'Linear analysis complete',
      progressStatus: 'complete',
      data: { totalIssues: issues.length }
    });
  }

  // Synthesize findings using AI
  sendEvent('research', 'progress', {
    subStep: 'synthesis',
    message: 'Synthesizing research findings...',
    progressStatus: 'in_progress'
  });
  
  console.log('🧠 Synthesizing research findings...');
  
  let codebaseDetails = 'No codebase data';
  if (researchFindings.codebaseAnalysis) {
    codebaseDetails = `Found ${researchFindings.codebaseAnalysis.repos} repositories with ${researchFindings.codebaseAnalysis.totalIndexedFiles} files and ${researchFindings.codebaseAnalysis.totalIndexedChunks} chunks indexed.\n\n${researchFindings.codebaseAnalysis.summary}`;
    
    const githubData = integrationData.filter(d => d.source === 'github' && d.type === 'codebase_job');
    if (githubData.length > 0 && githubData[0].codeChunks) {
      codebaseDetails += '\n\nCode Chunks Details:\n';
      githubData[0].codeChunks.slice(0, 10).forEach((chunk, idx) => {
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
        { role: 'user', content: synthesisPrompt }
      ],
      max_tokens: 2000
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
    
    sendEvent('research', 'progress', {
      subStep: 'synthesis',
      message: 'Research synthesis complete',
      progressStatus: 'complete',
      data: { confidence: researchFindings.confidence }
    });
  } catch (error) {
    console.error('Error synthesizing findings:', error);
    researchFindings.findings = 'Research completed but synthesis failed. Using raw data.';
  }

  console.log('✅ Research phase complete');
  return researchFindings;
}

/**
 * Perform research on the fetched data (non-streaming, kept for compatibility)
 */
async function performResearch(integrationData, userMessage, articleType) {
  console.log('🔍 Starting research phase...');
  
  const researchFindings = {
    integrationData: integrationData,
    codebaseAnalysis: null,
    jiraAnalysis: null,
    slackAnalysis: null,
    linearAnalysis: null,
    webSearch: null,
    confidence: 'MEDIUM',
    gaps: [],
    findings: ''
  };

  // Analyze by source type
  const githubData = integrationData.filter(d => d.source === 'github');
  const jiraData = integrationData.filter(d => d.source === 'jira');
  const slackData = integrationData.filter(d => d.source === 'slack');
  const linearData = integrationData.filter(d => d.source === 'linear');

  // Codebase analysis (from GitHub)
  if (githubData.length > 0) {
    console.log('💻 Analyzing codebase from GitHub data...');
    
    // Check if we have codebase_job type data (from codebase_index_jobs)
    const codebaseJobs = githubData.filter(d => d.type === 'codebase_job');
    const regularGitHub = githubData.filter(d => d.type !== 'codebase_job');
    
    let codebaseText = '';
    let totalChunks = 0;
    let totalFiles = 0;
    
    // Process codebase jobs (has actual code chunks/files)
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
          codebaseText += `Sample Chunks:\n`;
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
          codebaseText += `Sample Files:\n`;
          job.codeFiles.slice(0, 5).forEach((file, idx) => {
            codebaseText += `  ${idx + 1}. ${file.path} (${file.language || 'unknown'})\n`;
          });
        }
        
        codebaseText += '\n';
      }
    }
    
    // Process regular GitHub data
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
      hasCodeContent: codebaseJobs.length > 0 && (codebaseJobs[0].codeChunks?.length > 0 || codebaseJobs[0].codeFiles?.length > 0)
    };
  }

  // Jira analysis
  if (jiraData.length > 0) {
    console.log('🎫 Analyzing Jira issues...');
    const issues = jiraData.map(d => ({
      key: d.key || d.id,
      summary: d.summary || '',
      description: d.description || '',
      status: d.status || '',
      priority: d.priority || ''
    }));

    researchFindings.jiraAnalysis = {
      totalIssues: issues.length,
      issues: issues.slice(0, 20), // Limit to 20 for context
      summary: issues.map(i => `${i.key}: ${i.summary} (${i.status})`).join('\n')
    };
  }

  // Slack analysis
  if (slackData.length > 0) {
    console.log('💬 Analyzing Slack messages...');
    const messages = slackData.map(d => ({
      text: d.text || '',
      userId: d.userId || '',
      timestamp: d.timestamp || ''
    }));

    researchFindings.slackAnalysis = {
      totalMessages: messages.length,
      messages: messages.slice(0, 50), // Limit to 50
      summary: messages.map(m => m.text).join('\n').substring(0, 2000)
    };
  }

  // Linear analysis
  if (linearData.length > 0) {
    console.log('📋 Analyzing Linear issues...');
    const issues = linearData.map(d => ({
      identifier: d.identifier || d.id,
      title: d.title || '',
      description: d.description || '',
      state: d.state || ''
    }));

    researchFindings.linearAnalysis = {
      totalIssues: issues.length,
      issues: issues.slice(0, 20),
      summary: issues.map(i => `${i.identifier}: ${i.title} (${i.state})`).join('\n')
    };
  }

  // Synthesize findings using AI
  console.log('🧠 Synthesizing research findings...');
  // Build detailed synthesis prompt with actual code content
  let codebaseDetails = 'No codebase data';
  if (researchFindings.codebaseAnalysis) {
    codebaseDetails = `Found ${researchFindings.codebaseAnalysis.repos} repositories with ${researchFindings.codebaseAnalysis.totalIndexedFiles} files and ${researchFindings.codebaseAnalysis.totalIndexedChunks} chunks indexed.\n\n${researchFindings.codebaseAnalysis.summary}`;
    
    // Add actual code chunks if available
    const githubData = integrationData.filter(d => d.source === 'github' && d.type === 'codebase_job');
    if (githubData.length > 0 && githubData[0].codeChunks) {
      codebaseDetails += '\n\nCode Chunks Details:\n';
      githubData[0].codeChunks.slice(0, 10).forEach((chunk, idx) => {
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
        { role: 'user', content: synthesisPrompt }
      ],
      max_tokens: 2000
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
  } catch (error) {
    console.error('Error synthesizing findings:', error);
    researchFindings.findings = 'Research completed but synthesis failed. Using raw data.';
  }

  console.log('✅ Research phase complete');
  return researchFindings;
}

/**
 * Generate screenshots based on research findings (streaming version)
 */
async function generateScreenshotsFromResearchStreaming(researchData, userMessage, articleTitle, websiteUrl, sendEvent) {
  console.log('📸 Generating screenshots based on research findings (streaming)...');
  
  if (!websiteUrl) {
    console.log('📸 No website URL provided for screenshots');
    return [];
  }

  // Analyze research to determine what screenshots are needed
  sendEvent('screenshots', 'progress', { step: 'planning', message: 'Planning screenshots from research...' });
  const screenshotPlan = await planScreenshotsFromResearch(researchData, userMessage, websiteUrl);
  
  if (screenshotPlan.length === 0) {
    console.log('📸 No screenshots planned from research');
    return [];
  }

      sendEvent('screenshots', 'progress', {
        subStep: 'planning',
        message: `Planned ${screenshotPlan.length} screenshots`,
        progressStatus: 'complete',
        data: { count: screenshotPlan.length, steps: screenshotPlan.map(p => p.description) }
      });

  // Generate screenshots using Steel Browser (with progress updates)
  sendEvent('screenshots', 'progress', { step: 'capturing', message: 'Capturing screenshots...' });
  const screenshots = await generateScreenshots(screenshotPlan, articleTitle, websiteUrl);
  
  // Send progress for each screenshot captured
  screenshots.forEach((screenshot, index) => {
      sendEvent('screenshots', 'progress', {
        subStep: 'capturing',
        message: `Screenshot ${index + 1}/${screenshots.length} captured`,
        progressStatus: 'in_progress',
        data: { current: index + 1, total: screenshots.length, url: screenshot.url }
      });
  });

  return screenshots;
}

/**
 * Generate screenshots based on research findings (non-streaming, kept for compatibility)
 */
async function generateScreenshotsFromResearch(researchData, userMessage, articleTitle, websiteUrl) {
  console.log('📸 Generating screenshots based on research findings...');
  
  if (!websiteUrl) {
    console.log('📸 No website URL provided for screenshots');
    return [];
  }

  // Analyze research to determine what screenshots are needed
  const screenshotPlan = await planScreenshotsFromResearch(researchData, userMessage, websiteUrl);
  
  if (screenshotPlan.length === 0) {
    console.log('📸 No screenshots planned from research');
    return [];
  }

  // Generate screenshots using Steel Browser
  return await generateScreenshots(screenshotPlan, articleTitle, websiteUrl);
}

/**
 * Plan screenshots based on research findings
 */
async function planScreenshotsFromResearch(researchData, userMessage, websiteUrl) {
  console.log('📋 Planning screenshots from research...');
  
  // Use OpenAI to analyze research and determine screenshot steps
  const planningPrompt = `Based on the research findings below, determine what screenshots are needed for a step-by-step guide.

User Request: ${userMessage}

Research Findings:
${researchData.findings.substring(0, 3000)}

${researchData.codebaseAnalysis ? `\nCodebase Analysis:\n${researchData.codebaseAnalysis.summary.substring(0, 1000)}` : ''}

Website URL: ${websiteUrl}

Analyze the research and identify 3-5 key steps that would benefit from screenshots. For each step, provide:
1. Step description (what the user needs to do)
2. What should be visible in the screenshot
3. Where in the process this screenshot belongs

Return a JSON array of screenshot plans, each with:
- stepNumber: number
- description: string (what step this is)
- action: string (what action to capture)
- context: string (what should be visible)

Example:
[
  {
    "stepNumber": 1,
    "description": "Navigate to registration page",
    "action": "Show the homepage with registration button visible",
    "context": "Homepage with sign-up or registration button"
  }
]`;

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are an expert at planning visual documentation. Analyze research and determine what screenshots are needed for a step-by-step guide. Return only valid JSON.' },
        { role: 'user', content: planningPrompt }
      ],
      response_format: { type: 'json_object' },
      max_tokens: 1000
    });

    const planText = response.choices[0].message.content;
    const planData = JSON.parse(planText);
    
    // Extract screenshot plans (handle both array and object with array property)
    const plans = Array.isArray(planData) ? planData : (planData.screenshots || planData.plans || []);
    
    console.log(`📋 Planned ${plans.length} screenshots`);
    return plans;
  } catch (error) {
    console.error('Error planning screenshots:', error);
    // Fallback: create a simple plan
    return [{
      stepNumber: 1,
      description: 'Main page view',
      action: 'Capture the main page',
      context: 'Homepage or main interface'
    }];
  }
}

/**
 * Generate article from research data WITH screenshots embedded
 */
async function generateArticleWithScreenshots(researchData, userMessage, articleType, screenshots) {
  console.log('📝 Generating article with screenshots...');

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

  // Build user content with prompt/userMessage
  const articleRequest = userMessage || 'Generate article from integration data';
  
  // Build screenshots section for the prompt - map to steps clearly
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
      max_tokens: 8000, // Increased max tokens for longer articles with screenshots
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content: userContent
        }
      ]
    });

    const article = response.content[0].text;
    console.log(`✅ Article generated with screenshots (${article.length} characters)`);
    return article;
  } catch (error) {
    console.error('Error generating article:', error);
    throw new Error(`Failed to generate article: ${error.message}`);
  }
}

/**
 * Generate screenshots based on screenshot plan (multiple screenshots)
 */
async function generateScreenshots(screenshotPlan, articleTitle, websiteUrl) {
  console.log(`📸 Generating ${screenshotPlan.length} screenshots based on plan...`);
  
  if (!websiteUrl) {
    console.log('📸 No website URL provided for screenshots');
    return [];
  }

  // Check for Steel API key
  const steelApiKey = process.env.STEEL_API_KEY;
  if (!steelApiKey) {
    console.warn('⚠️ STEEL_API_KEY not configured, using fallback screenshot method');
    return screenshotPlan.map((plan, index) => ({
      url: websiteUrl,
      label: plan.description || `Screenshot ${index + 1}`,
      altText: plan.context || `Screenshot of ${websiteUrl}`,
      context: plan.action || '',
      step: plan.stepNumber || (index + 1),
      note: 'Screenshot capture requires STEEL_API_KEY configuration'
    }));
  }

  const screenshots = [];
  let browser = null;
  let page = null;
  let steel = null;
  let session = null;

  try {
    // Import Steel SDK and Playwright
    const { Steel } = require('steel-sdk');
    const { chromium } = require('playwright');
    
    console.log('🌐 Initializing Steel browser...');
    steel = new Steel({ steelAPIKey: steelApiKey });
    
    // Create Steel session
    session = await steel.sessions.create({
      useProxy: false,
      solveCaptcha: false,
      apiTimeout: 900000,
      blockAds: true,
      dimensions: { width: 1280, height: 800 },
    });
    
    console.log(`✅ Steel session created: ${session.sessionViewerUrl}`);
    
    // Connect Playwright to Steel browser
    const cdpUrl = `${session.websocketUrl}&apiKey=${steelApiKey}`;
    browser = await chromium.connectOverCDP(cdpUrl, { timeout: 60000 });
    const context = browser.contexts()[0];
    page = context.pages()[0] || await context.newPage();
    
    await page.setViewportSize({ width: 1280, height: 800 });
    console.log('✅ Browser connected');
    
    // Navigate to URL first
    console.log(`🔗 Navigating to ${websiteUrl}...`);
    try {
      await page.goto(websiteUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
    } catch (navError) {
      console.warn('⚠️ Initial navigation timeout, trying with load state...');
      await page.goto(websiteUrl, {
        waitUntil: 'load',
        timeout: 60000
      });
    }
    
    await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Capture screenshots for each step in the plan
    for (let i = 0; i < screenshotPlan.length; i++) {
      const plan = screenshotPlan[i];
      console.log(`📸 Capturing screenshot ${i + 1}/${screenshotPlan.length}: ${plan.description}`);
      
      try {
        // For now, capture the current page state
        // In a full implementation, you'd navigate/interact based on plan.action
        await new Promise(resolve => setTimeout(resolve, 1000)); // Wait for any animations
        
        const screenshotBuffer = await page.screenshot({
          type: 'jpeg',
          quality: 80,
          fullPage: false
        });
        
        const base64Image = screenshotBuffer.toString('base64');
        const dataUrl = `data:image/jpeg;base64,${base64Image}`;
        
        // Upload to Firebase Storage
        const filename = `screenshot_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 9)}.jpg`;
        const publicUrl = await uploadScreenshotToFirebase(base64Image, filename);
        
        // Generate alt text using GPT-4 Vision
        const altText = await generateAltTextFromScreenshot(dataUrl, websiteUrl, `${plan.description}: ${plan.context}`);
        
        screenshots.push({
          url: publicUrl,
          label: plan.description || `Step ${plan.stepNumber || (i + 1)}`,
          altText: altText,
          context: plan.context || plan.action || '',
          step: plan.stepNumber || (i + 1),
          actionDescription: plan.action || ''
        });
        
        console.log(`✅ Screenshot ${i + 1} captured and uploaded`);
      } catch (stepError) {
        console.error(`❌ Error capturing screenshot ${i + 1}:`, stepError);
        // Continue with next screenshot
      }
    }
    
    // Cleanup
    if (browser) await browser.close();
    if (session && steel) await steel.sessions.release(session.id);
    console.log('✅ Browser cleaned up');
    
    return screenshots;
    
  } catch (error) {
    console.error('❌ Screenshot generation error:', error);
    
    // Cleanup on error
    if (browser) {
      try { await browser.close(); } catch (e) {}
    }
    if (session && steel) {
      try { await steel.sessions.release(session.id); } catch (e) {}
    }
    
    // Return fallback screenshots based on plan
    return screenshotPlan.map((plan, index) => ({
      url: websiteUrl,
      label: plan.description || `Screenshot ${index + 1}`,
      altText: plan.context || `Screenshot of ${websiteUrl}`,
      context: plan.action || '',
      step: plan.stepNumber || (index + 1),
      note: `Screenshot capture failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    }));
  }
}

/**
 * Upload screenshot to Firebase Storage
 */
async function uploadScreenshotToFirebase(base64Image, filename) {
  try {
    const bucket = admin.storage().bucket();
    const imageBuffer = Buffer.from(base64Image, 'base64');
    const filePath = `browser-screenshots/${filename}`;
    const file = bucket.file(filePath);

    await file.save(imageBuffer, {
      metadata: {
        contentType: 'image/jpeg',
        cacheControl: 'public, max-age=31536000',
      },
    });

    await file.makePublic();
    const publicUrl = `https://storage.googleapis.com/${bucket.name}/${filePath}`;
    
    console.log(`✅ Screenshot uploaded: ${publicUrl}`);
    return publicUrl;
  } catch (error) {
    console.error('Error uploading screenshot:', error);
    throw error;
  }
}

/**
 * Generate alt text from screenshot using GPT-4 Vision
 */
async function generateAltTextFromScreenshot(imageDataUrl, url, context) {
  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Analyze this screenshot from ${url}. Context: ${context}. Generate a concise, descriptive alt text (max 150 characters) that describes what's visible in the screenshot, focusing on UI elements, content, and key visual information. The alt text should be suitable for documentation.`
            },
            {
              type: 'image_url',
              image_url: {
                url: imageDataUrl
              }
            }
          ]
        }
      ],
      max_tokens: 200
    });

    const altText = response.choices[0].message.content?.trim() || `Screenshot of ${url}`;
    return altText.substring(0, 150); // Limit to 150 chars
  } catch (error) {
    console.error('Error generating alt text:', error);
    return `Screenshot of ${url}`;
  }
}

/**
 * Save article to Firebase
 */
async function saveArticleToFirebase(article, metadata) {
  console.log('💾 Saving article to Firebase...');
  
  const articleId = `article_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const articleData = {
    id: articleId,
    title: metadata.title || 'Generated Article',
    content: article,
    articleType: metadata.articleType || 'helpdesk',
    integrations: metadata.integrations || [],
    documentIds: metadata.documentIds || [],
    prompt: metadata.prompt || null,  // Store the prompt used
    researchData: metadata.researchData || {},
    screenshots: metadata.screenshots || [],
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  };

  try {
    await db.collection(ARTICLES_COLLECTION).doc(articleId).set(articleData);
    console.log(`✅ Article saved with ID: ${articleId}`);
    return articleId;
  } catch (error) {
    console.error('Error saving article:', error);
    throw new Error(`Failed to save article: ${error.message}`);
  }
}

/**
 * Main function to generate article from integrations (streaming version)
 */
async function generateArticleFromIntegrationsStreaming(params, sendEvent) {
  const {
    integrations = 'all',
    documentIds = null,
    generateScreenshot = false,
    articleType = 'helpdesk',
    userMessage = null,
    prompt = null,
    websiteUrl = null
  } = params;

  console.log('🚀 Starting streaming article generation...');
  console.log('Parameters:', { integrations, documentIds, generateScreenshot, articleType, userMessage, prompt });

  try {
    // Step 1: Fetch integration data
    sendEvent('fetch_data', 'starting', { message: 'Fetching integration data...' });
    const integrationData = await fetchIntegrationData(integrations, documentIds);
    
    if (integrationData.length === 0) {
      throw new Error('No data found for the specified integrations and document IDs');
    }

    // Return fetched data immediately
    sendEvent('fetch_data', 'complete', {
      data: {
        count: integrationData.length,
        sources: integrationData.map(d => d.source),
        summary: `Fetched ${integrationData.length} data source(s)`
      }
    });

    // Step 2: Perform research (streaming)
    const researchPrompt = prompt || userMessage;
    sendEvent('research', 'starting', { message: 'Starting research phase...' });
    const researchData = await performResearchStreaming(integrationData, researchPrompt, articleType, sendEvent);

    // Return research data
    sendEvent('research', 'complete', {
      data: {
        confidence: researchData.confidence,
        findings: researchData.findings.substring(0, 500) + '...',
        gaps: researchData.gaps,
        summary: `Research complete with ${researchData.confidence} confidence`
      }
    });

    // Determine article title
    const articleTitle = prompt || userMessage || 'Generated Article';

    // Step 3: Generate screenshots (if requested)
    let screenshots = [];
    if (generateScreenshot) {
      let screenshotUrl = websiteUrl;
      if (!screenshotUrl) {
        const urlMatch = (prompt || userMessage || '').match(/https?:\/\/[^\s]+/);
        screenshotUrl = urlMatch ? urlMatch[0] : null;
      }
      
      sendEvent('screenshots', 'starting', { message: 'Planning screenshots...' });
      screenshots = await generateScreenshotsFromResearchStreaming(researchData, researchPrompt, articleTitle, screenshotUrl, sendEvent);
      
      sendEvent('screenshots', 'complete', {
        data: {
          count: screenshots.length,
          screenshots: screenshots.map(s => ({ url: s.url, label: s.label, step: s.step }))
        }
      });
    }

    // Step 4: Generate article
    const articlePrompt = prompt || userMessage;
    sendEvent('article', 'starting', { message: 'Generating article...' });
    const article = await generateArticleWithScreenshots(researchData, articlePrompt, articleType, screenshots);
    
    sendEvent('article', 'complete', {
      data: {
        length: article.length,
        preview: article.substring(0, 200) + '...'
      }
    });

    // Step 5: Save to Firebase
    sendEvent('save', 'starting', { message: 'Saving article...' });
    const articleId = await saveArticleToFirebase(article, {
      title: articleTitle,
      articleType,
      integrations: Array.isArray(integrations) ? integrations : [integrations],
      documentIds: documentIds || [],
      prompt: prompt || null,
      researchData: {
        confidence: researchData.confidence,
        gaps: researchData.gaps,
        findings: researchData.findings.substring(0, 1000)
      },
      screenshots
    });

    sendEvent('save', 'complete', { articleId });

    // Return final result
    return {
      success: true,
      articleId,
      article,
      metadata: {
        title: articleTitle,
        articleType,
        integrations: Array.isArray(integrations) ? integrations : [integrations],
        documentIds: documentIds || [],
        prompt: prompt || null,
        researchConfidence: researchData.confidence,
        screenshotsGenerated: screenshots.length > 0
      }
    };
  } catch (error) {
    console.error('Error generating article:', error);
    throw error;
  }
}

/**
 * Main function to generate article from integrations (non-streaming, kept for compatibility)
 */
async function generateArticleFromIntegrations(params) {
  const {
    integrations = 'all',
    documentIds = null,
    generateScreenshot = false,
    articleType = 'helpdesk',
    userMessage = null,
    prompt = null,
    websiteUrl = null
  } = params;

  console.log('🚀 Starting article generation from integrations...');
  console.log('Parameters:', { integrations, documentIds, generateScreenshot, articleType, userMessage, prompt });

  try {
    // Step 1: Fetch integration data
    const integrationData = await fetchIntegrationData(integrations, documentIds);
    
    if (integrationData.length === 0) {
      throw new Error('No data found for the specified integrations and document IDs');
    }

    // Step 2: Perform research
    const researchPrompt = prompt || userMessage;
    const researchData = await performResearch(integrationData, researchPrompt, articleType);

    // Determine article title
    const articleTitle = prompt || userMessage || 'Generated Article';

    // Step 3: Generate screenshots FIRST (based on research findings)
    let screenshots = [];
    if (generateScreenshot) {
      let screenshotUrl = websiteUrl;
      if (!screenshotUrl) {
        const urlMatch = (prompt || userMessage || '').match(/https?:\/\/[^\s]+/);
        screenshotUrl = urlMatch ? urlMatch[0] : null;
      }
      screenshots = await generateScreenshotsFromResearch(researchData, researchPrompt, articleTitle, screenshotUrl);
    }

    // Step 4: Generate article (using research + screenshots)
    const articlePrompt = prompt || userMessage;
    const article = await generateArticleWithScreenshots(researchData, articlePrompt, articleType, screenshots);

    // Step 5: Save to Firebase
    const articleId = await saveArticleToFirebase(article, {
      title: articleTitle,
      articleType,
      integrations: Array.isArray(integrations) ? integrations : [integrations],
      documentIds: documentIds || [],
      prompt: prompt || null,
      researchData: {
        confidence: researchData.confidence,
        gaps: researchData.gaps,
        findings: researchData.findings.substring(0, 1000)
      },
      screenshots
    });

    return {
      success: true,
      articleId,
      article,
      metadata: {
        title: articleTitle,
        articleType,
        integrations: Array.isArray(integrations) ? integrations : [integrations],
        documentIds: documentIds || [],
        prompt: prompt || null,
        researchConfidence: researchData.confidence,
        screenshotsGenerated: screenshots.length > 0
      }
    };
  } catch (error) {
    console.error('Error generating article:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

// ============= API ENDPOINTS =============

/**
 * POST /generate-article
 * Generate article from integrations (streaming response with SSE)
 * 
 * Request Body:
 * {
 *   "integrations": "github" | ["github", "jira"] | "all",
 *   "documentIds": ["doc1", "doc2"] | null,
 *   "generateScreenshot": false,
 *   "articleType": "helpdesk" | "blog",
 *   "userMessage": "optional user message",
 *   "prompt": "specific prompt for what article to generate"
 * }
 * 
 * Response: Server-Sent Events (SSE) stream
 * Each step sends an event when complete:
 * - data: {"step": "fetch_data", "status": "complete", "data": {...}}
 * - data: {"step": "research", "status": "complete", "data": {...}}
 * - data: {"step": "screenshots", "status": "complete", "data": {...}}
 * - data: {"step": "article", "status": "complete", "data": {...}}
 * - data: {"step": "final", "status": "complete", "result": {...}}
 */
app.post('/generate-article', async (req, res) => {
  try {
    const { prompt, userMessage, integrations, documentIds, generateScreenshot, articleType } = req.body;
    
    // Validate that either prompt or userMessage is provided
    if (!prompt && !userMessage) {
      return res.status(400).json({
        success: false,
        error: 'Either "prompt" or "userMessage" is required to generate an article'
      });
    }
    
    // Set up SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable buffering for nginx
    
    // Helper function to send SSE event
    const sendEvent = (step, status, data = {}) => {
      const event = JSON.stringify({ step, status, ...data });
      res.write(`data: ${event}\n\n`);
    };
    
    // Start streaming generation
    try {
      const result = await generateArticleFromIntegrationsStreaming(req.body, sendEvent);
      
      // Send final completion event with full result
      sendEvent('final', 'complete', {
        success: true,
        articleId: result.articleId,
        article: result.article,
        metadata: result.metadata
      });
    } catch (error) {
      sendEvent('error', 'error', { error: error.message });
    } finally {
      res.end();
    }
  } catch (error) {
    console.error('API Error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /articles
 * Get all generated articles
 */
app.get('/articles', async (req, res) => {
  try {
    const snapshot = await db.collection(ARTICLES_COLLECTION)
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
        // Don't send full content in list, just metadata
        contentPreview: data.content?.substring(0, 200) || '',
        researchConfidence: data.researchData?.confidence || 'MEDIUM',
        screenshotsGenerated: screenshots.length > 0,
        screenshotCount: screenshots.length
      });
    });

    res.json({
      success: true,
      count: articles.length,
      articles
    });
  } catch (error) {
    console.error('Error fetching articles:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /articles/:id
 * Get specific article by ID
 */
app.get('/articles/:id', async (req, res) => {
  try {
    const doc = await db.collection(ARTICLES_COLLECTION).doc(req.params.id).get();
    
    if (!doc.exists) {
      return res.status(404).json({
        success: false,
        error: 'Article not found'
      });
    }

    const data = doc.data();
    res.json({
      success: true,
      article: {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.()?.toISOString() || data.createdAt,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString() || data.updatedAt
      }
    });
  } catch (error) {
    console.error('Error fetching article:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * Serve HTML page
 */
app.get('/', (req, res) => {
  res.sendFile(__dirname + '/public/index.html');
});

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    firebase: firebaseApp ? 'connected' : 'not connected'
  });
});

// Start server
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🚀 Backend server running on port ${PORT}`);
  console.log(`📝 Article generation endpoint: POST http://localhost:${PORT}/generate-article`);
  console.log(`📚 Articles list endpoint: GET http://localhost:${PORT}/articles`);
  console.log(`🔍 Article detail endpoint: GET http://localhost:${PORT}/articles/:id`);
});

module.exports = app;

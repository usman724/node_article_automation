/**
 * Integration Service - Handles fetching data from various integrations
 */
const { getFirestore } = require('../config/firebase');
const config = require('../config');

/**
 * Fetch integration data from Firebase
 */
async function fetchIntegrationData(integrations, documentIds) {
  const db = getFirestore();
  console.log(`[IntegrationService] Fetching data for integrations: ${JSON.stringify(integrations)}, documentIds: ${JSON.stringify(documentIds)}`);

  const allData = [];

  // Check if we're fetching from codebase_index_jobs collection
  const isCodebaseJob = documentIds && Array.isArray(documentIds) &&
    documentIds.some(id => id.includes('github_') && id.includes('_'));

  if (isCodebaseJob || (integrations === 'github' && documentIds)) {
    console.log('[IntegrationService] Fetching from codebase_index_jobs collection...');

    for (const docId of documentIds) {
      try {
        const jobDoc = await db.collection(config.collections.codebaseJobs).doc(docId).get();
        if (jobDoc.exists) {
          const jobData = jobDoc.data();
          console.log(`[IntegrationService] Found job: ${docId}, orgId: ${jobData.orgId}, files: ${jobData.files?.length || 0}`);

          const orgId = jobData.orgId || docId.split('_').slice(0, -1).join('_');

          // Fetch code chunks for this orgId
          try {
            const chunksSnapshot = await db.collection(config.collections.codeChunks)
              .where('orgId', '==', orgId)
              .limit(100)
              .get();

            const chunks = [];
            chunksSnapshot.forEach(doc => {
              const chunkData = doc.data();
              chunks.push({
                path: chunkData.path,
                name: chunkData.name,
                type: chunkData.type,
                code: chunkData.code?.substring(0, 500),
                signature: chunkData.signature,
              });
            });

            console.log(`[IntegrationService] Found ${chunks.length} code chunks for orgId: ${orgId}`);

            // Fetch code files for this orgId
            const filesSnapshot = await db.collection(config.collections.codeFiles)
              .where('orgId', '==', orgId)
              .limit(50)
              .get();

            const files = [];
            filesSnapshot.forEach(doc => {
              const fileData = doc.data();
              files.push({
                path: fileData.path,
                content: fileData.content?.substring(0, 1000),
                language: fileData.metadata?.language,
              });
            });

            console.log(`[IntegrationService] Found ${files.length} code files for orgId: ${orgId}`);

            allData.push({
              id: docId,
              source: 'github',
              type: 'codebase_job',
              orgId: orgId,
              jobData: {
                totalFiles: jobData.totalFiles || 0,
                currentIndex: jobData.currentIndex || 0,
                repoInfo: jobData.repoInfo || null,
              },
              codeChunks: chunks,
              codeFiles: files,
            });
          } catch (error) {
            console.error(`[IntegrationService] Error fetching chunks/files for ${orgId}:`, error);
            allData.push({
              id: docId,
              source: 'github',
              type: 'codebase_job',
              orgId: orgId,
              jobData: jobData,
            });
          }
        } else {
          console.warn(`[IntegrationService] Job document ${docId} not found in codebase_index_jobs`);
        }
      } catch (error) {
        console.error(`[IntegrationService] Error fetching job ${docId}:`, error);
      }
    }
  }

  // Fetch from editor_anycollectionname if needed
  const sourcesToFetch = integrations === 'all' || (Array.isArray(integrations) && integrations.includes('all'))
    ? ['github', 'jira', 'slack', 'linear', 'discord', 'crisp', 'helpscout', 'missive', 'featurebase']
    : Array.isArray(integrations) ? integrations : [integrations];

  for (const source of sourcesToFetch) {
    // Skip github if we already fetched from codebase_index_jobs
    if (source === 'github' && isCodebaseJob) continue;

    try {
      let query = db.collection(config.collections.editor).where('source', '==', source);

      if (documentIds && Array.isArray(documentIds) && documentIds.length > 0) {
        // Firestore 'in' query limit is 10, so batch
        const batches = [];
        for (let i = 0; i < documentIds.length; i += 10) {
          const batch = documentIds.slice(i, i + 10);
          batches.push(batch);
        }

        const { FieldPath } = require('firebase-admin/firestore');
        const batchResults = await Promise.all(
          batches.map(batch => query.where(FieldPath.documentId(), 'in', batch).get())
        );

        batchResults.forEach(snapshot => {
          snapshot.forEach(doc => {
            allData.push({ id: doc.id, ...doc.data() });
          });
        });
      } else {
        const snapshot = await query.get();
        snapshot.forEach(doc => {
          allData.push({ id: doc.id, ...doc.data() });
        });
      }
    } catch (error) {
      console.error(`[IntegrationService] Error fetching ${source} data:`, error);
    }
  }

  console.log(`[IntegrationService] Fetched ${allData.length} documents from Firebase`);
  return allData;
}

module.exports = {
  fetchIntegrationData,
};

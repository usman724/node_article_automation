/**
 * Configuration module - centralizes all environment variables and settings
 */
require('dotenv').config();

const config = {
  // Server
  port: process.env.PORT || 3001,
  nodeEnv: process.env.NODE_ENV || 'development',

  // Firebase
  firebase: {
    serviceAccountKey: process.env.FIREBASE_SERVICE_ACCOUNT_KEY,
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'notionbear-3e1e0.appspot.com',
  },

  // Collections
  collections: {
    editor: 'editor_anycollectionname',
    articles: 'generated_articles',
    codebaseJobs: 'codebase_index_jobs',
    codeChunks: 'code_chunks',
    codeFiles: 'code_files',
  },

  // AI APIs
  openai: {
    apiKey: process.env.OPENAI_API_KEY,
  },

  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY,
  },

  // Steel Browser
  steel: {
    apiKey: process.env.STEEL_API_KEY,
  },

  // CapSolver (for CAPTCHA solving)
  capSolver: {
    apiKey: process.env.CAPSOLVER_API_KEY,
  },
};

// Validation
function validateConfig() {
  const required = [
    { key: 'anthropic.apiKey', value: config.anthropic.apiKey },
    { key: 'openai.apiKey', value: config.openai.apiKey },
  ];

  const missing = required.filter(item => !item.value);

  if (missing.length > 0) {
    console.warn(`Warning: Missing required config: ${missing.map(m => m.key).join(', ')}`);
  }

  // Firebase validation (either full JSON or individual vars)
  if (!config.firebase.serviceAccountKey &&
      !(config.firebase.projectId && config.firebase.clientEmail && config.firebase.privateKey)) {
    console.warn('Warning: Firebase not fully configured. Set FIREBASE_SERVICE_ACCOUNT_KEY or individual env vars.');
  }
}

validateConfig();

module.exports = config;

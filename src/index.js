/**
 * Main entry point for the backend server
 */
const express = require('express');
const cors = require('cors');
const path = require('path');

const config = require('./config');
const { getFirebaseApp } = require('./config/firebase');
const { articleRoutes, testRoutes } = require('./routes');

// Initialize Express app
const app = express();

// Middleware
// CORS: allow all origins and common methods/headers so the UI (any domain) can call the API without CORS errors
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
// Handle preflight explicitly (mainly for POST /generate-article)
app.options('*', cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Initialize Firebase
let firebaseInitialized = false;
try {
  getFirebaseApp();
  firebaseInitialized = true;
  console.log('Firebase initialized successfully');
} catch (error) {
  console.warn('Firebase initialization warning:', error.message);
}

// Mount routes
app.use('/', articleRoutes);
app.use('/test', testRoutes);

// Serve HTML page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    firebase: firebaseInitialized ? 'connected' : 'not connected',
    environment: config.nodeEnv,
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    error: config.nodeEnv === 'development' ? err.message : 'Internal server error',
  });
});

// Start server
const PORT = config.port;
app.listen(PORT, () => {
  console.log(`Backend server running on port ${PORT}`);
  console.log(`\n📝 Article Endpoints:`);
  console.log(`   POST http://localhost:${PORT}/generate-article`);
  console.log(`   GET  http://localhost:${PORT}/articles`);
  console.log(`   GET  http://localhost:${PORT}/articles/:id`);
  console.log(`\n🧪 Test Endpoints (Phase Testing):`);
  console.log(`   GET  http://localhost:${PORT}/test (documentation)`);
  console.log(`   POST http://localhost:${PORT}/test/fetch-data`);
  console.log(`   POST http://localhost:${PORT}/test/research`);
  console.log(`   POST http://localhost:${PORT}/test/screenshots`);
  console.log(`   POST http://localhost:${PORT}/test/article`);
  console.log(`   POST http://localhost:${PORT}/test/search`);
  console.log(`\n💚 Health check: GET http://localhost:${PORT}/health`);
});

module.exports = app;

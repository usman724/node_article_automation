/**
 * Main entry point for the backend server
 */
const express = require('express');
const cors = require('cors');
const path = require('path');

const config = require('./config');
const { getFirebaseApp } = require('./config/firebase');
const { articleRoutes } = require('./routes');

// Initialize Express app
const app = express();

// Middleware
app.use(cors());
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
  console.log(`Article generation endpoint: POST http://localhost:${PORT}/generate-article`);
  console.log(`Articles list endpoint: GET http://localhost:${PORT}/articles`);
  console.log(`Article detail endpoint: GET http://localhost:${PORT}/articles/:id`);
  console.log(`Health check endpoint: GET http://localhost:${PORT}/health`);
});

module.exports = app;

/**
 * Firebase Admin SDK initialization
 */
const admin = require('firebase-admin');
const config = require('./index');

let firebaseApp = null;
let db = null;

/**
 * Initialize Firebase Admin SDK
 */
function initializeFirebase() {
  if (admin.apps.length > 0) {
    return admin.apps[0];
  }

  // Try full JSON service account
  if (config.firebase.serviceAccountKey) {
    try {
      const serviceAccount = JSON.parse(config.firebase.serviceAccountKey);
      return admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        storageBucket: config.firebase.storageBucket,
      });
    } catch (error) {
      console.warn('Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:', error.message);
    }
  }

  // Try individual env vars
  if (config.firebase.projectId && config.firebase.clientEmail && config.firebase.privateKey) {
    return admin.initializeApp({
      credential: admin.credential.cert({
        projectId: config.firebase.projectId,
        clientEmail: config.firebase.clientEmail,
        privateKey: config.firebase.privateKey.replace(/\\n/g, '\n'),
      }),
      storageBucket: config.firebase.storageBucket,
    });
  }

  throw new Error('Firebase Admin SDK not configured. Set FIREBASE_SERVICE_ACCOUNT_KEY or individual env vars.');
}

/**
 * Get Firebase app instance
 */
function getFirebaseApp() {
  if (!firebaseApp) {
    firebaseApp = initializeFirebase();
  }
  return firebaseApp;
}

/**
 * Get Firestore database instance
 */
function getFirestore() {
  if (!db) {
    getFirebaseApp();
    db = admin.firestore();
  }
  return db;
}

/**
 * Get Firebase Storage bucket
 */
function getStorageBucket() {
  getFirebaseApp();
  return admin.storage().bucket();
}

module.exports = {
  admin,
  getFirebaseApp,
  getFirestore,
  getStorageBucket,
};

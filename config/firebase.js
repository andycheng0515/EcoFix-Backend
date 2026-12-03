
require("dotenv").config();

const { initializeApp, applicationDefault } =
  require("firebase-admin/app");

const { getFirestore } =
  require("firebase-admin/firestore");

initializeApp({
  credential: applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID
});

const db = getFirestore();

module.exports = db;

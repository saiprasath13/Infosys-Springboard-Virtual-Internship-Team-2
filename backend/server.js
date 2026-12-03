"use strict";

require("dotenv").config();

console.log("AUTH_DISABLED:", process.env.AUTH_DISABLED);
console.log("NODE_ENV:", process.env.NODE_ENV);

const fs = require("fs");
const path = require("path");
const { createApp } = require("./app");
const { ReasoningEngine } = require("./engine/reasoning");
const { HistoryStore } = require("./engine/history");

const PORT = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === "production";

const allowedOrigins = ["http://localhost:5173", "http://127.0.0.1:5173", process.env.FRONTEND_URL].filter(Boolean);

// ---- authentication ------------------------------------------------------------------------
let authenticate;
if (process.env.AUTH_DISABLED === "true" && !isProduction) {
  console.warn("⚠  AUTH_DISABLED=true — Firebase login is bypassed. Use this for local development only.");
  authenticate = (req, res, next) => {
    req.user = { uid: "dev-user" };
    next();
  };
} else {
  if (!process.env.FIREBASE_PROJECT_ID) throw new Error("FIREBASE_PROJECT_ID is missing from backend/.env");
  const admin = require("firebase-admin");
  const credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(__dirname, "firebase-service-account.json");
  const serviceAccount = JSON.parse(
    fs.readFileSync(path.isAbsolute(credentialsPath) ? credentialsPath : path.resolve(__dirname, credentialsPath), "utf8")
  );
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: process.env.FIREBASE_PROJECT_ID });
  }
  authenticate = async (req, res, next) => {
    try {
      const header = req.headers.authorization || "";
      const token = header.startsWith("Bearer ") ? header.slice(7) : "";
      if (!token) return res.status(401).json({ error: "Please sign in first." });
      req.user = await admin.auth().verifyIdToken(token);
      next();
    } catch {
      res.status(401).json({ error: "Your login session could not be verified." });
    }
  };
}

// ---- reasoning engine (LLM optional) -----------------------------------------------------------
let llm = null;
const key = process.env.GEMINI_API_KEY;
if (key && key !== "your_gemini_api_key_here") {
  const { GeminiClient } = require("./llm/gemini");
  llm = new GeminiClient({ apiKey: key, model: process.env.GEMINI_MODEL || "gemini-3.8-flash" });
  console.log(`LLM reasoning enabled (${llm.model}).`);
} else {
  console.warn("GEMINI_API_KEY not set — agents use the built-in rule-based reasoning engine.");
}
const reasoning = new ReasoningEngine({ llm });

const history = new HistoryStore({ file: process.env.HISTORY_FILE || path.join(__dirname, "data", "history.json") });

createApp({ authenticate, reasoning, allowedOrigins, history }).listen(PORT, () => {
  console.log(`Negotiation backend running at http://localhost:${PORT}`);
});

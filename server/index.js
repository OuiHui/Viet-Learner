import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import app from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Load .env then .env.local (local overrides)
dotenv.config({ path: path.join(rootDir, '.env') });
dotenv.config({ path: path.join(rootDir, '.env.local'), override: true });

if (process.env.MONGODB_URI) {
  console.log('Loaded MONGODB_URI from environment.');
} else {
  console.log('MONGODB_URI not set; will attempt local MongoDB or fall back to db.json.');
}

const distDir = path.join(rootDir, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3001;
const server = app.listen(PORT, () => {
  console.log(`Viet Learner API server running at http://127.0.0.1:${PORT}`);
});

// Allow longer local LLM requests (e.g., graded passage generation) without premature resets
server.setTimeout(180000);
server.requestTimeout = 180000;

server.on('error', (err) => {
  console.error('Server error:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

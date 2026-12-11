import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

function resolveFirebaseProjectId(): string | undefined {
  const envId = (process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  if (envId) return envId;

  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
  ];

  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed?.projectId && typeof parsed.projectId === 'string') {
          return parsed.projectId;
        }
      }
    } catch {
      // Ignore unreadable/missing optional firebase-applet-config.json in standalone Docker/LAN mode
    }
  }
  return undefined;
}

let cachedAdminAuth: Auth | null = null;
const projectId = resolveFirebaseProjectId();

if (projectId) {
  try {
    if (getApps().length === 0) {
      initializeApp({ projectId });
    }
    cachedAdminAuth = getAuth();
  } catch (err) {
    console.warn('Firebase Admin SDK initialization skipped:', err);
    cachedAdminAuth = null;
  }
}

export const adminAuth: Auth | null = cachedAdminAuth;

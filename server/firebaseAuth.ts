import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import { getCollection } from './mongodb.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'mlpranati2008@gmail.com';

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, '../firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) return parsed.projectId;
  } catch {
    // Fallback below if config cannot be read
  }
  return 'gen-lang-client-0983798636';
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certsExpiresAt > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase verification certificates (${res.status}).`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedCerts = (await res.json()) as Record<string, string>;
  certsExpiresAt = Date.now() + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const json = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

export interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

export async function verifyFirebaseIdToken(token: string): Promise<AuthenticatedUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('INVALID_TOKEN_FORMAT');
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(encodedHeader);
  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(encodedPayload);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('INVALID_TOKEN_HEADER');
  }

  let certs = await getFirebasePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await getFirebasePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('UNKNOWN_TOKEN_KEY');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();

  const sigBuffer = Buffer.from(encodedSignature.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const validSig = verifier.verify(pem, sigBuffer);
  if (!validSig) {
    throw new Error('INVALID_TOKEN_SIGNATURE');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('TOKEN_EXPIRED');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('TOKEN_ISSUED_IN_FUTURE');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('INVALID_TOKEN_AUDIENCE');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('INVALID_TOKEN_ISSUER');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('INVALID_TOKEN_SUBJECT');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    name: typeof payload.name === 'string' ? payload.name : '',
    emailVerified: payload.email_verified === true,
  };
}

export async function requireVerifiedUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }

  try {
    const authUser = await verifyFirebaseIdToken(match[1].trim());
    if (!authUser.emailVerified) {
      res.status(403).json({ error: 'Please verify your email address before saving or accessing records.' });
      return;
    }
    req.authUser = authUser;
    next();
  } catch (err) {
    const code = err instanceof Error ? err.message : 'UNAUTHORIZED';
    res.status(401).json({
      error: code === 'TOKEN_EXPIRED'
        ? 'Your sign-in session expired. Please refresh or sign in again.'
        : 'Invalid or expired authentication token. Please sign in again.',
    });
  }
}

export async function checkIsUserAdmin(authUser: AuthenticatedUser): Promise<boolean> {
  if (authUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    return true;
  }
  try {
    const adminsCol = await getCollection('admins');
    const doc = await adminsCol.findOne({ uid: authUser.uid }, { projection: { uid: 1 } });
    return Boolean(doc);
  } catch {
    return false;
  }
}

export async function requireAdminUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireVerifiedUser(req, res, async () => {
    if (!req.authUser) return;
    const isAdmin = await checkIsUserAdmin(req.authUser);
    if (!isAdmin) {
      res.status(403).json({ error: 'Administrator permissions are required for this action.' });
      return;
    }
    next();
  });
}

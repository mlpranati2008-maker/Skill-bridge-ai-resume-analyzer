import { MongoClient, type Collection, type Db, type Document } from 'mongodb';
import { STARTER_JOB_TEMPLATES } from '../src/data/starterJobs.ts';

export const CAREER_LENS_DB_NAME = 'career_lens';

export const COLLECTION_NAMES = [
  'users',
  'resumes',
  'job_descriptions',
  'analyses',
  'recommendations',
  'admins',
] as const;

export type CareerLensCollectionName = (typeof COLLECTION_NAMES)[number];

let clientPromise: Promise<MongoClient> | null = null;
let initializedPromise: Promise<void> | null = null;

export function sanitizeMongoError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/mongodb(\+srv)?:\/\/[^\s@]+@/gi, 'mongodb$1://***:***@')
    .slice(0, 300);
}

export function isMongoConfigured(): boolean {
  const uri = process.env.MONGODB_URI?.trim();
  return Boolean(uri && (uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://')));
}

function getMongoUriOrThrow(): string {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error('MONGODB_NOT_CONFIGURED: MONGODB_URI secret is not set on the server.');
  }
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    throw new Error('MONGODB_INVALID_URI: MONGODB_URI must start with mongodb:// or mongodb+srv://.');
  }
  return uri;
}

async function getMongoClient(): Promise<MongoClient> {
  if (!clientPromise) {
    const uri = getMongoUriOrThrow();
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      maxPoolSize: 10,
      family: 4,
      autoSelectFamily: false,
    });
    clientPromise = client.connect().catch((err) => {
      clientPromise = null;
      initializedPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

async function ensureDatabaseSchemaAndSeed(db: Db): Promise<void> {
  const existing = await db.listCollections({}, { nameOnly: true }).toArray();
  const existingSet = new Set(existing.map((c) => c.name));

  for (const name of COLLECTION_NAMES) {
    if (!existingSet.has(name)) {
      try {
        await db.createCollection(name);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes('NamespaceExists')) {
          throw err;
        }
      }
    }
  }

  await Promise.all([
    db.collection('users').createIndex({ uid: 1 }, { unique: true }),
    db.collection('users').createIndex({ email: 1 }),
    db.collection('resumes').createIndex({ resumeId: 1 }, { unique: true }),
    db.collection('resumes').createIndex({ userId: 1, createdAt: -1 }),
    db.collection('admins').createIndex({ uid: 1 }, { unique: true }),
    db.collection('job_descriptions').createIndex({ jobId: 1 }, { unique: true }),
    db.collection('job_descriptions').createIndex({ isPublic: 1, title: 1 }),
    db.collection('analyses').createIndex({ analysisId: 1 }, { unique: true }),
    db.collection('analyses').createIndex({ userId: 1, createdAt: -1 }),
    db.collection('recommendations').createIndex({ recommendationId: 1 }, { unique: true }),
    db.collection('recommendations').createIndex({ userId: 1, createdAt: -1 }),
    db.collection('recommendations').createIndex({ userId: 1, analysisId: 1 }),
  ]);

  const jobsCol = db.collection('job_descriptions');
  const count = await jobsCol.countDocuments();
  if (count === 0) {
    await seedStarterJobsInDb(db, 'system', true);
  }
}

export async function getSkillBridgeDb(): Promise<Db> {
  const client = await getMongoClient();
  const db = client.db(CAREER_LENS_DB_NAME);
  if (!initializedPromise) {
    initializedPromise = ensureDatabaseSchemaAndSeed(db).catch((err) => {
      initializedPromise = null;
      throw err;
    });
  }
  await initializedPromise;
  return db;
}

export async function getCollection<T extends Document = Document>(
  name: CareerLensCollectionName
): Promise<Collection<T>> {
  const db = await getSkillBridgeDb();
  return db.collection<T>(name);
}

export function stripMongoId<T extends Record<string, unknown>>(doc: T | null): Omit<T, '_id'> | null {
  if (!doc) return null;
  const rest = { ...doc };
  delete (rest as Record<string, unknown>)._id;
  return rest as Omit<T, '_id'>;
}

export function stripMongoIds<T extends Record<string, unknown>>(docs: T[]): Array<Omit<T, '_id'>> {
  return docs.map((d) => stripMongoId(d)!);
}

export async function seedStarterJobsInDb(
  db: Db,
  createdBy = 'system',
  onlyMissing = true
): Promise<number> {
  const jobsCol = db.collection('job_descriptions');
  const now = new Date().toISOString();
  let added = 0;

  for (const tpl of STARTER_JOB_TEMPLATES) {
    if (onlyMissing) {
      const existing = await jobsCol.findOne({ jobId: tpl.jobId }, { projection: { jobId: 1 } });
      if (existing) continue;
    }
    await jobsCol.updateOne(
      { jobId: tpl.jobId },
      {
        $setOnInsert: {
          jobId: tpl.jobId,
          title: tpl.title,
          category: tpl.category,
          experienceLevel: tpl.experienceLevel,
          description: tpl.description,
          requiredSkills: tpl.requiredSkills,
          preferredSkills: tpl.preferredSkills,
          isPublic: true,
          createdBy,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true }
    );
    added++;
  }

  return added;
}

export interface MongoStatusResult {
  configured: boolean;
  connected: boolean;
  databaseName: string;
  collections: string[];
  counts?: Record<CareerLensCollectionName, number>;
  error?: string;
  hint?: string;
}

function buildMongoHint(sanitizedErr: string, rawUri?: string): string | undefined {
  const lower = sanitizedErr.toLowerCase();
  if (lower.includes('ssl alert number 80') || lower.includes('tlsv1 alert internal error')) {
    return 'MongoDB Atlas rejected the TLS handshake. In MongoDB Atlas -> Security -> Network Access, add 0.0.0.0/0 (Allow Access from Anywhere) so the hosted Cloud Run server can reach your cluster, and make sure the cluster is not paused.';
  }
  if (lower.includes('authentication failed') || lower.includes('bad auth')) {
    const authority = rawUri ? rawUri.split('@')[0] || '' : '';
    if (authority.includes('<') || authority.includes('>')) {
      return 'MONGODB_URI still contains angle brackets (< or >) around the username or password. Remove the < and > characters around your password in AI Studio Secrets and restart.';
    }
    return 'MongoDB Atlas rejected the database username or password in MONGODB_URI. In MongoDB Atlas -> Security -> Database Access, verify or reset your Database User password (not your Atlas account password), URL-encode special characters in the password, and update MONGODB_URI in Secrets.';
  }
  if (lower.includes('querysrv') || lower.includes('enotfound')) {
    return 'Could not resolve the MongoDB Atlas cluster hostname. Copy a fresh connection string from Atlas -> Connect -> Drivers.';
  }
  return undefined;
}

export async function checkMongoStatus(): Promise<MongoStatusResult> {
  const rawUri = process.env.MONGODB_URI?.trim();
  if (!rawUri) {
    return {
      configured: false,
      connected: false,
      databaseName: CAREER_LENS_DB_NAME,
      collections: [],
      error: 'MONGODB_URI is not present in the server runtime environment.',
    };
  }
  if (!rawUri.startsWith('mongodb://') && !rawUri.startsWith('mongodb+srv://')) {
    return {
      configured: true,
      connected: false,
      databaseName: CAREER_LENS_DB_NAME,
      collections: [],
      error: 'MONGODB_URI format is invalid (must start with mongodb:// or mongodb+srv://).',
    };
  }

  try {
    const db = await getSkillBridgeDb();
    await db.command({ ping: 1 });
    const cols = await db.listCollections({}, { nameOnly: true }).toArray();
    const colNames = cols.map((c) => c.name).sort();

    const [usersCount, resumesCount, jobsCount, analysesCount, recsCount, adminsCount] =
      await Promise.all([
        db.collection('users').countDocuments(),
        db.collection('resumes').countDocuments(),
        db.collection('job_descriptions').countDocuments(),
        db.collection('analyses').countDocuments(),
        db.collection('recommendations').countDocuments(),
        db.collection('admins').countDocuments(),
      ]);

    return {
      configured: true,
      connected: true,
      databaseName: CAREER_LENS_DB_NAME,
      collections: colNames,
      counts: {
        users: usersCount,
        resumes: resumesCount,
        job_descriptions: jobsCount,
        analyses: analysesCount,
        recommendations: recsCount,
        admins: adminsCount,
      },
    };
  } catch (err) {
    const sanitized = sanitizeMongoError(err);
    return {
      configured: true,
      connected: false,
      databaseName: CAREER_LENS_DB_NAME,
      collections: [],
      error: sanitized,
      hint: buildMongoHint(sanitized, rawUri),
    };
  }
}

import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import { computeDeterministicMatchScore } from './server/scoring.ts';
import {
  extractTextFromPdfBuffer,
  type PdfExtractionError,
} from './server/pdfExtractor.ts';
import {
  parseStructuredResumeInfo,
  type StructuredResumeInfo,
} from './server/resumeParser.ts';
import { sanitizeExtractedText } from './server/textSanitizer.ts';
import {
  checkMongoStatus,
  getCollection,
  getSkillBridgeDb,
  isMongoConfigured,
  sanitizeMongoError,
  seedStarterJobsInDb,
  stripMongoId,
  stripMongoIds,
} from './server/mongodb.ts';
import { STARTER_JOB_TEMPLATES } from './src/data/starterJobs.ts';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  checkIsUserAdmin,
  requireAdminUser,
  requireVerifiedUser,
  type AuthenticatedRequest,
} from './server/firebaseAuth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const argIdx = process.argv.indexOf('--port');
  if (argIdx !== -1 && process.argv[argIdx + 1]) {
    const cliPort = Number(process.argv[argIdx + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort !== nginxPort) {
    return envPort;
  }
  return 3000;
}

const PORT = resolvePort();
const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB strict limit

const app = express();
app.use(express.json({ limit: '2mb' }));

// Configure Multer in memory so uploaded resumes are processed ephemerally without keeping unprotected files on disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const isPdfMime =
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'application/x-pdf' ||
      file.mimetype === 'application/acrobat';
    const isPdfExt = file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdfMime && !isPdfExt) {
      cb(new Error('INVALID_FILE_TYPE: Only PDF (.pdf) resume files are supported. Please select a valid PDF document.'));
      return;
    }
    cb(null, true);
  },
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY: Gemini API key is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('400') || msg.includes('403') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        throw error;
      }
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError;
}

function formatAiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('MISSING_API_KEY')) {
    return {
      status: 500,
      message: 'AI analysis service is temporarily unavailable because the server configuration is incomplete.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 502,
      message: 'AI analysis authentication failed. Please contact the administrator or try again later.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI analysis is currently busy. Please wait a few seconds and try again.',
    };
  }
  return {
    status: 502,
    message: 'AI feedback generation failed temporarily. Please check your connection and try again.',
  };
}

function sanitizeExtractedInfoInput(
  raw: Partial<StructuredResumeInfo> | undefined,
  fallback: StructuredResumeInfo
): StructuredResumeInfo {
  if (!raw || typeof raw !== 'object') return fallback;
  const cleanStr = (val: unknown, max: number, fb: string) =>
    typeof val === 'string' ? val.trim().slice(0, max) : fb;
  const cleanArr = (val: unknown, maxItems: number, fb: string[]) =>
    Array.isArray(val)
      ? Array.from(new Set(val.map((s) => String(s).trim().slice(0, 80)).filter(Boolean))).slice(0, maxItems)
      : fb;

  return {
    fullName: cleanStr(raw.fullName, 160, fallback.fullName),
    email: cleanStr(raw.email, 200, fallback.email),
    phone: cleanStr(raw.phone, 60, fallback.phone),
    education: cleanStr(raw.education, 2000, fallback.education),
    collegeAndDegree: cleanStr(raw.collegeAndDegree, 400, fallback.collegeAndDegree),
    technicalSkills: cleanArr(raw.technicalSkills, 50, fallback.technicalSkills),
    programmingLanguages: cleanArr(raw.programmingLanguages, 30, fallback.programmingLanguages),
    projects: cleanStr(raw.projects, 3000, fallback.projects),
    internships: cleanStr(raw.internships, 2500, fallback.internships),
    workExperience: cleanStr(raw.workExperience, 3000, fallback.workExperience),
    certifications: cleanStr(raw.certifications, 2000, fallback.certifications),
    achievements: cleanStr(raw.achievements, 2000, fallback.achievements),
    interests: cleanStr(raw.interests, 1000, fallback.interests),
  };
}

// Health check (never exposes secrets)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'skillbridge-api',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    mongodbConfigured: isMongoConfigured(),
    timestamp: new Date().toISOString(),
  });
});

// MongoDB connectivity & collection status endpoint (no credentials exposed)
app.get('/api/db/status', async (_req: Request, res: Response) => {
  const status = await checkMongoStatus();
  res.status(status.connected ? 200 : 503).json(status);
});

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 8);
  return `${prefix}_${Date.now()}_${rand || 'item'}`;
}

function cleanStringList(arr: unknown, maxItems: number, maxLen = 500): string[] {
  return Array.isArray(arr)
    ? arr.map((s) => String(s).trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems)
    : [];
}

function toScoreInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fallback;
}

function sendMongoError(res: Response, err: unknown, fallbackMessage: string): void {
  const msg = sanitizeMongoError(err);
  const lower = msg.toLowerCase();
  if (msg.includes('MONGODB_NOT_CONFIGURED') || msg.includes('MONGODB_INVALID_URI')) {
    console.warn(`${fallbackMessage}: MONGODB_URI not configured.`);
    res.status(503).json({
      error: 'MongoDB Atlas is not configured on the server yet. Please verify MONGODB_URI in Secrets.',
    });
    return;
  }
  if (lower.includes('ssl alert number 80') || lower.includes('tlsv1 alert internal error')) {
    console.warn(`${fallbackMessage}: Atlas rejected TLS handshake (check Network Access 0.0.0.0/0).`);
    res.status(503).json({
      error:
        'MongoDB Atlas blocked the server connection (SSL alert 80). Please add 0.0.0.0/0 under MongoDB Atlas -> Security -> Network Access and verify the cluster is active.',
    });
    return;
  }
  if (lower.includes('bad auth') || lower.includes('authentication failed')) {
    console.warn(`${fallbackMessage}: Atlas rejected database credentials (bad auth).`);
    res.status(503).json({
      error:
        'MongoDB Atlas authentication failed. Verify the Database Access username/password in MONGODB_URI (remove any < > brackets and URL-encode special characters).',
    });
    return;
  }
  console.error(`${fallbackMessage}:`, msg);
  res.status(500).json({ error: fallbackMessage });
}

// Public Job Catalog (MongoDB SkillBridge.job_descriptions, with starter fallback if Atlas is temporarily unreachable)
app.get('/api/jobs', async (_req: Request, res: Response) => {
  try {
    const col = await getCollection('job_descriptions');
    const docs = await col.find({ isPublic: true }).sort({ title: 1 }).toArray();
    res.json({ jobs: stripMongoIds(docs), source: 'mongodb' });
  } catch (err) {
    console.warn('MongoDB /api/jobs fallback to starter catalog:', sanitizeMongoError(err));
    const fallbackJobs = STARTER_JOB_TEMPLATES.map((tpl) => ({
      ...tpl,
      isPublic: true,
      createdBy: 'system',
    }));
    res.json({ jobs: fallbackJobs, source: 'fallback' });
  }
});

// Authenticated User Account Sync & Profile
app.post('/api/users/sync', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const usersCol = await getCollection('users');
    const body = (req.body || {}) as { name?: string };
    const now = new Date().toISOString();

    let existing = await usersCol.findOne({ uid: authUser.uid });
    if (!existing) {
      const cleanName = (
        (typeof body.name === 'string' && body.name.trim()) ||
        authUser.name ||
        authUser.email.split('@')[0] ||
        'Student'
      )
        .trim()
        .slice(0, 120);

      const newProfile = {
        uid: authUser.uid,
        name: cleanName,
        email: authUser.email.trim().slice(0, 200),
        targetInterests: [] as string[],
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      };
      await usersCol.updateOne({ uid: authUser.uid }, { $setOnInsert: newProfile }, { upsert: true });
      existing = await usersCol.findOne({ uid: authUser.uid });
    } else {
      await usersCol.updateOne({ uid: authUser.uid }, { $set: { lastLoginAt: now } });
    }

    if (authUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
      const adminsCol = await getCollection('admins');
      await adminsCol.updateOne(
        { uid: authUser.uid },
        {
          $setOnInsert: {
            uid: authUser.uid,
            email: authUser.email,
            role: 'admin',
            createdAt: now,
          },
        },
        { upsert: true }
      );
    }

    const isAdmin = await checkIsUserAdmin(authUser);
    res.json({ profile: stripMongoId(existing), isAdmin });
  } catch (err) {
    sendMongoError(res, err, 'Failed to synchronize user profile with MongoDB.');
  }
});

app.patch('/api/users/me', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const { name, targetInterests } = (req.body || {}) as {
      name?: string;
      targetInterests?: unknown;
    };
    const usersCol = await getCollection('users');
    const now = new Date().toISOString();
    const cleanName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : 'User';
    const cleanInterests = cleanStringList(targetInterests, 10, 60);

    await usersCol.updateOne(
      { uid: authUser.uid },
      {
        $set: {
          name: cleanName,
          targetInterests: cleanInterests,
          updatedAt: now,
        },
        $setOnInsert: {
          uid: authUser.uid,
          email: authUser.email.trim().slice(0, 200),
          createdAt: now,
        },
      },
      { upsert: true }
    );

    const updated = await usersCol.findOne({ uid: authUser.uid });
    res.json({ profile: stripMongoId(updated) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to update user profile in MongoDB.');
  }
});

// User Uploaded Resumes (career_lens.resumes)
app.get('/api/resumes', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const col = await getCollection('resumes');
    const docs = await col.find({ userId: req.authUser!.uid }).sort({ createdAt: -1 }).toArray();
    res.json({ resumes: stripMongoIds(docs) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to load saved resumes from MongoDB.');
  }
});

app.post('/api/resumes', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const body = (req.body || {}) as Record<string, unknown>;
    if (body.consentConfirmed !== true) {
      res.status(400).json({ error: 'User consent confirmation is required before storing a resume.' });
      return;
    }

    const extractedText = typeof body.extractedText === 'string' ? body.extractedText.trim().slice(0, 25000) : '';
    if (extractedText.length < 30) {
      res.status(400).json({ error: 'Extracted resume text must contain at least 30 characters.' });
      return;
    }

    const validMethod =
      body.extractionMethod === 'text' ||
      body.extractionMethod === 'ocr' ||
      body.extractionMethod === 'hybrid' ||
      body.extractionMethod === 'pasted'
        ? body.extractionMethod
        : 'text';

    const resumeId = makeSafeId('res');
    const now = new Date().toISOString();
    const resumeDoc: Record<string, unknown> = {
      resumeId,
      userId: authUser.uid,
      filename: (typeof body.filename === 'string' && body.filename.trim()
        ? body.filename.trim()
        : 'resume.pdf'
      ).slice(0, 200),
      characterCount: extractedText.length,
      extractionMethod: validMethod,
      extractedText,
      consentConfirmed: true,
      createdAt: now,
      updatedAt: now,
    };

    if (typeof body.fileSize === 'number' && Number.isFinite(body.fileSize) && body.fileSize >= 0) {
      resumeDoc.fileSize = Math.round(body.fileSize);
    }
    if (typeof body.pageCount === 'number' && Number.isFinite(body.pageCount) && body.pageCount > 0) {
      resumeDoc.pageCount = Math.round(body.pageCount);
    }

    const resumesCol = await getCollection('resumes');
    await resumesCol.insertOne(resumeDoc);
    res.status(201).json({ resume: stripMongoId(resumeDoc) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to save resume record in MongoDB.');
  }
});

app.delete('/api/resumes/:resumeId', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const resumeId = String(req.params.resumeId || '').trim();
    const resumesCol = await getCollection('resumes');
    const result = await resumesCol.deleteOne({ userId: authUser.uid, resumeId });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Resume record not found or not owned by your account.' });
      return;
    }
    res.json({ deleted: true, resumeId });
  } catch (err) {
    sendMongoError(res, err, 'Failed to delete resume record from MongoDB.');
  }
});

// User Analyses & Linked Recommendations (career_lens.analyses & career_lens.recommendations)
app.get('/api/analyses', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const col = await getCollection('analyses');
    const docs = await col.find({ userId: req.authUser!.uid }).sort({ createdAt: -1 }).toArray();
    res.json({ analyses: stripMongoIds(docs) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to load analysis history from MongoDB.');
  }
});

app.post('/api/analyses', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const { draft, interests } = (req.body || {}) as {
      draft?: Record<string, unknown>;
      interests?: unknown;
    };

    if (!draft || typeof draft !== 'object') {
      res.status(400).json({ error: 'Invalid analysis payload.' });
      return;
    }
    if (draft.consentConfirmed !== true) {
      res.status(400).json({ error: 'Consent confirmation is required before saving an analysis.' });
      return;
    }

    const rawResumeText = typeof draft.resumeText === 'string' ? draft.resumeText.trim().slice(0, 25000) : '';
    if (rawResumeText.length < 30) {
      res.status(400).json({ error: 'Resume text must contain at least 30 characters.' });
      return;
    }

    const analysisId = makeSafeId('an');
    const resumeId = makeSafeId('res');
    const now = new Date().toISOString();
    const rawJobTitle = typeof draft.jobTitle === 'string' ? draft.jobTitle.trim() : '';
    const safeJobTitle = (rawJobTitle.length >= 2 ? rawJobTitle : 'Target Role').slice(0, 160);
    const rawJobDesc = typeof draft.jobDescriptionText === 'string' ? draft.jobDescriptionText.trim() : '';
    const safeJobDesc = (
      rawJobDesc.length >= 20 ? rawJobDesc : `${rawJobDesc} — Target role job description.`.trim()
    ).slice(0, 10000);

    const sb = (draft.scoreBreakdown || {}) as Record<string, unknown>;
    const summaryObj = (draft.summary || {}) as Record<string, unknown>;
    const feedbackObj = (draft.aiFeedback || {}) as Record<string, unknown>;
    const infoObj = draft.extractedInfo as Record<string, unknown> | undefined;

    const validMethod =
      draft.extractionMethod === 'text' ||
      draft.extractionMethod === 'ocr' ||
      draft.extractionMethod === 'hybrid' ||
      draft.extractionMethod === 'pasted'
        ? draft.extractionMethod
        : 'text';

    const cleanFilename = (typeof draft.resumeFilename === 'string' && draft.resumeFilename.trim()
      ? draft.resumeFilename.trim()
      : 'resume.pdf'
    ).slice(0, 200);

    const structuredInfoClean =
      infoObj && typeof infoObj === 'object'
        ? {
            fullName: String(infoObj.fullName || '').slice(0, 160),
            email: String(infoObj.email || '').slice(0, 200),
            phone: String(infoObj.phone || '').slice(0, 60),
            education: String(infoObj.education || '').slice(0, 2000),
            collegeAndDegree: String(infoObj.collegeAndDegree || '').slice(0, 400),
            technicalSkills: cleanStringList(infoObj.technicalSkills, 50, 80),
            programmingLanguages: cleanStringList(infoObj.programmingLanguages, 30, 80),
            projects: String(infoObj.projects || '').slice(0, 3000),
            internships: String(infoObj.internships || '').slice(0, 2500),
            workExperience: String(infoObj.workExperience || '').slice(0, 3000),
            certifications: String(infoObj.certifications || '').slice(0, 2000),
            achievements: String(infoObj.achievements || '').slice(0, 2000),
            interests: String(infoObj.interests || '').slice(0, 1000),
          }
        : undefined;

    // Persist uploaded resume metadata + extracted text in career_lens.resumes
    const resumeDoc: Record<string, unknown> = {
      resumeId,
      userId: authUser.uid,
      filename: cleanFilename,
      characterCount: rawResumeText.length,
      extractionMethod: validMethod,
      extractedText: rawResumeText,
      consentConfirmed: true,
      createdAt: now,
      updatedAt: now,
    };
    if (typeof draft.resumeFileSize === 'number' && Number.isFinite(draft.resumeFileSize) && draft.resumeFileSize >= 0) {
      resumeDoc.fileSize = Math.round(draft.resumeFileSize);
    }
    if (typeof draft.resumePageCount === 'number' && Number.isFinite(draft.resumePageCount) && draft.resumePageCount > 0) {
      resumeDoc.pageCount = Math.round(draft.resumePageCount);
    }
    if (structuredInfoClean) {
      resumeDoc.extractedInfo = structuredInfoClean;
    }

    const resumesCol = await getCollection('resumes');
    await resumesCol.insertOne(resumeDoc);

    const analysisDoc: Record<string, unknown> = {
      analysisId,
      resumeId,
      userId: authUser.uid,
      resumeFilename: cleanFilename,
      resumeText: rawResumeText,
      jobTitle: safeJobTitle,
      jobDescriptionText: safeJobDesc,
      score: toScoreInt(draft.score),
      scoreBreakdown: {
        skillOverlapScore: toScoreInt(sb.skillOverlapScore),
        completenessScore: toScoreInt(sb.completenessScore),
        experienceAlignmentScore: toScoreInt(sb.experienceAlignmentScore),
        formulaVersion: (typeof sb.formulaVersion === 'string' && sb.formulaVersion.trim()
          ? sb.formulaVersion.trim()
          : 'v1.3'
        ).slice(0, 80),
      },
      matchedSkills: cleanStringList(draft.matchedSkills, 40, 100),
      partiallyMatchedSkills: cleanStringList(draft.partiallyMatchedSkills, 40, 120),
      missingSkills: cleanStringList(draft.missingSkills, 40, 100),
      extractedSkills: cleanStringList(draft.extractedSkills, 60, 100),
      summary: {
        education: (typeof summaryObj.education === 'string' && summaryObj.education.trim()
          ? summaryObj.education.trim()
          : 'Not specified'
        ).slice(0, 2000),
        experience: (typeof summaryObj.experience === 'string' && summaryObj.experience.trim()
          ? summaryObj.experience.trim()
          : 'Not specified'
        ).slice(0, 3000),
        projects: (typeof summaryObj.projects === 'string' && summaryObj.projects.trim()
          ? summaryObj.projects.trim()
          : 'Not specified'
        ).slice(0, 3000),
        skillsSummary: (typeof summaryObj.skillsSummary === 'string' && summaryObj.skillsSummary.trim()
          ? summaryObj.skillsSummary.trim()
          : 'Not specified'
        ).slice(0, 2000),
      },
      aiFeedback: {
        overallAssessment: (typeof feedbackObj.overallAssessment === 'string' && feedbackObj.overallAssessment.trim()
          ? feedbackObj.overallAssessment.trim()
          : 'Analysis complete.'
        ).slice(0, 3000),
        strengths: cleanStringList(feedbackObj.strengths, 12, 500),
        weaknesses: cleanStringList(feedbackObj.weaknesses, 12, 500),
        wordingImprovements: cleanStringList(feedbackObj.wordingImprovements, 10, 500),
        projectImprovements: cleanStringList(feedbackObj.projectImprovements, 10, 500),
        formattingSuggestions: cleanStringList(feedbackObj.formattingSuggestions, 10, 500),
        skillsToDevelop: cleanStringList(feedbackObj.skillsToDevelop, 15, 500),
        sectionTips: cleanStringList(feedbackObj.sectionTips, 10, 500),
      },
      consentConfirmed: true,
      createdAt: now,
      updatedAt: now,
    };

    if (typeof draft.resumeFileSize === 'number' && Number.isFinite(draft.resumeFileSize) && draft.resumeFileSize >= 0) {
      analysisDoc.resumeFileSize = Math.round(draft.resumeFileSize);
    }
    if (typeof draft.resumePageCount === 'number' && Number.isFinite(draft.resumePageCount) && draft.resumePageCount > 0) {
      analysisDoc.resumePageCount = Math.round(draft.resumePageCount);
    }

    analysisDoc.extractionMethod = validMethod;

    if (structuredInfoClean) {
      analysisDoc.extractedInfo = structuredInfoClean;
    }

    if (typeof draft.jobId === 'string' && draft.jobId.trim()) {
      analysisDoc.jobId = draft.jobId.trim().slice(0, 128);
    }

    const analysesCol = await getCollection('analyses');
    await analysesCol.insertOne(analysisDoc);

    const recDrafts = Array.isArray(draft.careerRecommendations)
      ? (draft.careerRecommendations as Array<Record<string, unknown>>).slice(0, 4)
      : [];
    const cleanInterests = cleanStringList(interests, 10, 60);
    const recsCol = await getCollection('recommendations');
    const savedRecs: Array<Record<string, unknown>> = [];

    for (const rec of recDrafts) {
      const recommendationId = makeSafeId('rec');
      const rawTitle = typeof rec.roleTitle === 'string' ? rec.roleTitle.trim() : 'Career Role';
      const rawRationale = typeof rec.rationale === 'string' ? rec.rationale.trim() : '';
      const recDoc = {
        recommendationId,
        analysisId,
        userId: authUser.uid,
        roleTitle: (rawTitle.length >= 2 ? rawTitle : 'Career Role').slice(0, 160),
        matchFit: toScoreInt(rec.matchFit, 65),
        rationale: (
          rawRationale.length >= 10
            ? rawRationale
            : `${rawRationale ? `${rawRationale} — ` : ''}Aligned with your verified resume skills and experience.`
        ).slice(0, 2000),
        requiredSkills: cleanStringList(rec.requiredSkills, 25, 80),
        missingSkills: cleanStringList(rec.missingSkills, 25, 80),
        technologiesToLearn: cleanStringList(rec.technologiesToLearn, 25, 80),
        learningPath: cleanStringList(rec.learningPath, 10, 400),
        suggestedProjects: cleanStringList(rec.suggestedProjects, 8, 350),
        interests: cleanInterests,
        saved: false,
        createdAt: now,
        updatedAt: now,
      };
      await recsCol.insertOne(recDoc);
      savedRecs.push(stripMongoId(recDoc)!);
    }

    res.status(201).json({
      analysis: {
        ...stripMongoId(analysisDoc),
        careerRecommendations: recDrafts,
      },
      savedRecs,
    });
  } catch (err) {
    sendMongoError(res, err, 'Failed to save analysis to MongoDB.');
  }
});

app.delete('/api/analyses/:analysisId', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const analysisId = String(req.params.analysisId || '').trim();
    const analysesCol = await getCollection('analyses');
    const recsCol = await getCollection('recommendations');
    const resumesCol = await getCollection('resumes');

    const existing = await analysesCol.findOne(
      { userId: authUser.uid, analysisId },
      { projection: { resumeId: 1 } }
    );
    if (!existing) {
      res.status(404).json({ error: 'Analysis record not found or not owned by your account.' });
      return;
    }

    await recsCol.deleteMany({ userId: authUser.uid, analysisId });
    await analysesCol.deleteOne({ userId: authUser.uid, analysisId });

    const linkedResumeId = typeof existing.resumeId === 'string' ? existing.resumeId : '';
    if (linkedResumeId) {
      const stillReferenced = await analysesCol.findOne(
        { userId: authUser.uid, resumeId: linkedResumeId },
        { projection: { analysisId: 1 } }
      );
      if (!stillReferenced) {
        await resumesCol.deleteOne({ userId: authUser.uid, resumeId: linkedResumeId });
      }
    }

    res.json({ deleted: true, analysisId });
  } catch (err) {
    sendMongoError(res, err, 'Failed to delete analysis from MongoDB.');
  }
});

// User Career Recommendations
app.get('/api/recommendations', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const col = await getCollection('recommendations');
    const docs = await col.find({ userId: req.authUser!.uid }).sort({ createdAt: -1 }).toArray();
    res.json({ recommendations: stripMongoIds(docs) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to load recommendations from MongoDB.');
  }
});

app.post('/api/recommendations/save', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const { analysisId, draft, interests, saved } = (req.body || {}) as {
      analysisId?: string;
      draft?: Record<string, unknown>;
      interests?: unknown;
      saved?: boolean;
    };

    if (!draft || typeof draft !== 'object') {
      res.status(400).json({ error: 'Invalid recommendation payload.' });
      return;
    }

    const cleanAnalysisId = String(analysisId || '').trim().slice(0, 128);
    if (cleanAnalysisId) {
      const analysesCol = await getCollection('analyses');
      const parent = await analysesCol.findOne(
        { analysisId: cleanAnalysisId, userId: authUser.uid },
        { projection: { analysisId: 1 } }
      );
      if (!parent) {
        res.status(403).json({ error: 'Parent analysis not found for your account.' });
        return;
      }
    }

    const recommendationId = makeSafeId('rec');
    const now = new Date().toISOString();
    const rawTitle = typeof draft.roleTitle === 'string' ? draft.roleTitle.trim() : 'Career Role';
    const rawRationale = typeof draft.rationale === 'string' ? draft.rationale.trim() : '';

    const recDoc = {
      recommendationId,
      analysisId: cleanAnalysisId || 'standalone',
      userId: authUser.uid,
      roleTitle: (rawTitle.length >= 2 ? rawTitle : 'Career Role').slice(0, 160),
      matchFit: toScoreInt(draft.matchFit, 70),
      rationale: (
        rawRationale.length >= 10
          ? rawRationale
          : `${rawRationale ? `${rawRationale} — ` : ''}Aligned with your verified resume skills and experience.`
      ).slice(0, 2000),
      requiredSkills: cleanStringList(draft.requiredSkills, 25, 80),
      missingSkills: cleanStringList(draft.missingSkills, 25, 80),
      technologiesToLearn: cleanStringList(draft.technologiesToLearn, 25, 80),
      learningPath: cleanStringList(draft.learningPath, 10, 400),
      suggestedProjects: cleanStringList(draft.suggestedProjects, 8, 350),
      interests: cleanStringList(interests, 10, 60),
      saved: Boolean(saved),
      createdAt: now,
      updatedAt: now,
    };

    const recsCol = await getCollection('recommendations');
    await recsCol.insertOne(recDoc);
    res.status(201).json({ recommendation: stripMongoId(recDoc) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to save career recommendation in MongoDB.');
  }
});

app.patch('/api/recommendations/:recId', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const recId = String(req.params.recId || '').trim();
    const { saved } = (req.body || {}) as { saved?: boolean };
    const recsCol = await getCollection('recommendations');

    const result = await recsCol.updateOne(
      { recommendationId: recId, userId: authUser.uid },
      { $set: { saved: Boolean(saved), updatedAt: new Date().toISOString() } }
    );
    if (result.matchedCount === 0) {
      res.status(404).json({ error: 'Recommendation not found or not owned by your account.' });
      return;
    }
    res.json({ updated: true, recommendationId: recId, saved: Boolean(saved) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to update recommendation in MongoDB.');
  }
});

app.delete('/api/recommendations/:recId', requireVerifiedUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const authUser = req.authUser!;
    const recId = String(req.params.recId || '').trim();
    const recsCol = await getCollection('recommendations');

    const result = await recsCol.deleteOne({ recommendationId: recId, userId: authUser.uid });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Recommendation not found or not owned by your account.' });
      return;
    }
    res.json({ deleted: true, recommendationId: recId });
  } catch (err) {
    sendMongoError(res, err, 'Failed to delete recommendation from MongoDB.');
  }
});

// Admin Overview & Job Catalog Management
app.get('/api/admin/overview', requireAdminUser, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const [jobsCol, usersCol, analysesCol] = await Promise.all([
      getCollection('job_descriptions'),
      getCollection('users'),
      getCollection('analyses'),
    ]);
    const [jobs, users, analyses] = await Promise.all([
      jobsCol.find({}).sort({ updatedAt: -1 }).toArray(),
      usersCol.find({}).sort({ createdAt: -1 }).toArray(),
      analysesCol.find({}).sort({ createdAt: -1 }).toArray(),
    ]);
    res.json({
      jobs: stripMongoIds(jobs),
      users: stripMongoIds(users),
      analyses: stripMongoIds(analyses),
    });
  } catch (err) {
    sendMongoError(res, err, 'Failed to load admin overview from MongoDB.');
  }
});

app.post('/api/admin/jobs', requireAdminUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const jobId = (
      typeof body.jobId === 'string' && body.jobId.trim() ? body.jobId.trim() : makeSafeId('job')
    )
      .replace(/[^a-zA-Z0-9_\-]/g, '_')
      .slice(0, 128);
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 8000) : '';
    if (title.length < 2 || description.length < 20) {
      res.status(400).json({ error: 'Job title (>=2 chars) and description (>=20 chars) are required.' });
      return;
    }

    const now = new Date().toISOString();
    const jobDoc = {
      jobId,
      title,
      category: (typeof body.category === 'string' ? body.category.trim() : 'Software Engineering').slice(0, 80),
      experienceLevel: typeof body.experienceLevel === 'string' ? body.experienceLevel : 'Junior (0-2 yrs)',
      description,
      requiredSkills: cleanStringList(body.requiredSkills, 25, 80),
      preferredSkills: cleanStringList(body.preferredSkills, 20, 80),
      isPublic: Boolean(body.isPublic),
      createdBy: req.authUser!.uid,
      createdAt: now,
      updatedAt: now,
    };

    const jobsCol = await getCollection('job_descriptions');
    await jobsCol.updateOne({ jobId }, { $set: jobDoc }, { upsert: true });
    res.status(201).json({ job: stripMongoId(jobDoc) });
  } catch (err) {
    sendMongoError(res, err, 'Failed to create job description in MongoDB.');
  }
});

app.put('/api/admin/jobs/:jobId', requireAdminUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const jobId = String(req.params.jobId || '').trim();
    const body = (req.body || {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 8000) : '';
    if (title.length < 2 || description.length < 20) {
      res.status(400).json({ error: 'Job title (>=2 chars) and description (>=20 chars) are required.' });
      return;
    }

    const jobsCol = await getCollection('job_descriptions');
    const result = await jobsCol.updateOne(
      { jobId },
      {
        $set: {
          title,
          category: (typeof body.category === 'string' ? body.category.trim() : 'Software Engineering').slice(0, 80),
          experienceLevel: typeof body.experienceLevel === 'string' ? body.experienceLevel : 'Junior (0-2 yrs)',
          description,
          requiredSkills: cleanStringList(body.requiredSkills, 25, 80),
          preferredSkills: cleanStringList(body.preferredSkills, 20, 80),
          isPublic: Boolean(body.isPublic),
          updatedAt: new Date().toISOString(),
        },
      }
    );
    if (result.matchedCount === 0) {
      res.status(404).json({ error: 'Job description not found.' });
      return;
    }
    res.json({ updated: true, jobId });
  } catch (err) {
    sendMongoError(res, err, 'Failed to update job description in MongoDB.');
  }
});

app.delete('/api/admin/jobs/:jobId', requireAdminUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const jobId = String(req.params.jobId || '').trim();
    const jobsCol = await getCollection('job_descriptions');
    const result = await jobsCol.deleteOne({ jobId });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Job description not found.' });
      return;
    }
    res.json({ deleted: true, jobId });
  } catch (err) {
    sendMongoError(res, err, 'Failed to delete job description from MongoDB.');
  }
});

app.post('/api/admin/jobs/seed', requireAdminUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = await getSkillBridgeDb();
    const added = await seedStarterJobsInDb(db, req.authUser!.uid, true);
    res.json({ added });
  } catch (err) {
    sendMongoError(res, err, 'Failed to seed starter job catalog in MongoDB.');
  }
});

// 1. PDF Upload & Text/OCR Extraction Endpoint
app.post('/api/extract-pdf', (req: Request, res: Response) => {
  upload.single('resume')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      if (uploadErr instanceof multer.MulterError) {
        if (uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            code: 'FILE_TOO_LARGE',
            error: 'This file is larger than the 5 MB upload limit. Please compress your PDF (for example, by exporting at standard quality) and try again.',
          });
          return;
        }
        res.status(400).json({
          code: 'UPLOAD_ERROR',
          error: 'Could not receive the uploaded file. Please select your PDF and try again.',
        });
        return;
      }
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Unsupported file format.';
      res.status(400).json({
        code: 'INVALID_FILE_TYPE',
        error: msg.replace(/^INVALID_FILE_TYPE:\s*/, ''),
      });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({
        code: 'NO_FILE',
        error: 'No PDF file was selected. Please choose a .pdf resume file to upload.',
      });
      return;
    }

    if (file.size === 0 || file.buffer.length === 0) {
      res.status(400).json({
        code: 'EMPTY_PDF',
        error: 'The uploaded PDF file is empty (0 bytes). Please verify the file and upload a complete resume PDF.',
      });
      return;
    }

    // Verify PDF magic header (%PDF-) within the first 1024 bytes per PDF specification
    const header = file.buffer.subarray(0, 1024).toString('latin1');
    if (!header.includes('%PDF-')) {
      res.status(400).json({
        code: 'INVALID_PDF_HEADER',
        error: 'This file does not appear to be a valid PDF document. Please save or export your resume as a genuine .pdf file.',
      });
      return;
    }

    const allowOcr = req.query.phase !== 'text';

    try {
      const result = await extractTextFromPdfBuffer(file.buffer, { allowOcr });
      const structuredInfo = parseStructuredResumeInfo(result.extractedText);

      res.json({
        filename: file.originalname.slice(0, 200),
        fileSize: file.size,
        pageCount: result.pageCount,
        characterCount: result.extractedText.length,
        extractionMethod: result.extractionMethod,
        ocrPages: result.ocrPages,
        extractedText: result.extractedText,
        structuredInfo,
      });
    } catch (err: unknown) {
      const pdfErr = err as Partial<PdfExtractionError>;
      if (pdfErr?.code === 'NEEDS_OCR') {
        res.status(202).json({
          status: 'NEEDS_OCR',
          pageCount: pdfErr.pageCount || 1,
          scannedPages: pdfErr.scannedPages || [],
          message: pdfErr.message,
        });
        return;
      }

      if (pdfErr?.code && pdfErr?.message) {
        res.status(pdfErr.status || 422).json({
          code: pdfErr.code,
          error: pdfErr.message,
        });
        return;
      }

      console.error('Unexpected PDF extraction error:', err);
      res.status(422).json({
        code: 'CORRUPTED_PDF',
        error: 'We could not read this PDF document. Please try re-saving it as a new PDF or pasting your resume text directly.',
      });
    }
  });
});

// 2. Resume Analysis, Deterministic Match Scoring & AI Feedback Endpoint
app.post('/api/analyze', async (req: Request, res: Response) => {
  try {
    const {
      resumeText,
      resumeFilename,
      extractionMethod,
      extractedInfo,
      jobTitle,
      jobDescriptionText,
      requiredSkills,
      targetInterests,
      consentConfirmed,
    } = req.body as {
      resumeText?: string;
      resumeFilename?: string;
      extractionMethod?: 'text' | 'ocr' | 'hybrid' | 'pasted';
      extractedInfo?: Partial<StructuredResumeInfo>;
      jobTitle?: string;
      jobDescriptionText?: string;
      requiredSkills?: string[];
      targetInterests?: string[];
      consentConfirmed?: boolean;
    };

    if (consentConfirmed !== true) {
      res.status(400).json({
        error: 'Privacy consent is required before sending resume text for AI analysis.',
      });
      return;
    }

    const sanitizedResume = sanitizeExtractedText(
      typeof resumeText === 'string' ? resumeText : ''
    ).slice(0, 24000);
    if (sanitizedResume.length < 30) {
      res.status(400).json({
        error: 'Resume text must contain at least 30 characters of readable content.',
      });
      return;
    }

    const sanitizedJobTitle = sanitizeExtractedText(
      typeof jobTitle === 'string' ? jobTitle : ''
    )
      .replace(/\n+/g, ' ')
      .trim()
      .slice(0, 150);
    if (sanitizedJobTitle.length < 2) {
      res.status(400).json({
        error: 'Target job title is required (at least 2 characters).',
      });
      return;
    }

    const sanitizedJobDesc = sanitizeExtractedText(
      typeof jobDescriptionText === 'string' ? jobDescriptionText : ''
    ).slice(0, 9500);
    if (sanitizedJobDesc.length < 20) {
      res.status(400).json({
        error: 'Target job description must contain at least 20 characters.',
      });
      return;
    }
    const explicitSkills = Array.isArray(requiredSkills)
      ? requiredSkills.filter((s): s is string => typeof s === 'string').slice(0, 25)
      : [];
    const interests = Array.isArray(targetInterests)
      ? targetInterests.filter((s): s is string => typeof s === 'string').slice(0, 10)
      : [];

    const fallbackStructured = parseStructuredResumeInfo(sanitizedResume);
    const cleanStructured = sanitizeExtractedInfoInput(extractedInfo, fallbackStructured);
    const userVerifiedSkills = [
      ...cleanStructured.technicalSkills,
      ...cleanStructured.programmingLanguages,
    ];

    // Step A: Transparent deterministic scoring with partial match support
    const deterministic = computeDeterministicMatchScore(
      sanitizedResume,
      sanitizedJobDesc,
      explicitSkills,
      userVerifiedSkills
    );

    // Step B: Gemini AI resume analysis, improvements, and career recommendations
    const ai = getGeminiClient();

    const structuredContext = [
      cleanStructured.collegeAndDegree ? `Education / Degree: ${cleanStructured.collegeAndDegree}` : '',
      cleanStructured.programmingLanguages.length > 0
        ? `Programming Languages: ${cleanStructured.programmingLanguages.join(', ')}`
        : '',
      cleanStructured.technicalSkills.length > 0
        ? `Technical Skills: ${cleanStructured.technicalSkills.join(', ')}`
        : '',
      cleanStructured.projects ? `Projects Block: ${cleanStructured.projects.slice(0, 1000)}` : '',
      cleanStructured.internships ? `Internships Block: ${cleanStructured.internships.slice(0, 800)}` : '',
      cleanStructured.workExperience ? `Work Experience Block: ${cleanStructured.workExperience.slice(0, 1000)}` : '',
      cleanStructured.certifications ? `Certifications: ${cleanStructured.certifications.slice(0, 600)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const prompt = [
      'You are an objective technical career advisor and resume reviewer.',
      'Analyze the candidate resume against the target role and deterministic skill audit below.',
      'CRITICAL RULE: Never invent or fabricate degrees, companies, dates, or experience not present in the resume.',
      '',
      `Target Role: ${sanitizedJobTitle}`,
      `Deterministic Match Score: ${deterministic.score}/100`,
      `Matched Required Skills: ${deterministic.matchedSkills.join(', ') || 'None detected'}`,
      `Partially Matched Skills (adjacent): ${deterministic.partiallyMatchedSkills.join(', ') || 'None'}`,
      `Missing Required Skills: ${deterministic.missingSkills.join(', ') || 'None'}`,
      interests.length > 0 ? `Candidate Stated Career Interests: ${interests.join(', ')}` : '',
      '',
      structuredContext ? `--- CANDIDATE VERIFIED PROFILE FIELDS ---\n${structuredContext}\n` : '',
      '--- TARGET JOB DESCRIPTION ---',
      sanitizedJobDesc,
      '',
      '--- CANDIDATE RESUME TEXT ---',
      sanitizedResume,
    ]
      .filter(Boolean)
      .join('\n');

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Provide accurate, practical, structured JSON feedback grounded strictly in the provided resume and job description. Do not invent missing candidate credentials.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.OBJECT,
                properties: {
                  education: { type: Type.STRING, description: 'Concise factual summary of degrees and institutions from the resume.' },
                  experience: { type: Type.STRING, description: 'Concise factual summary of internships or work history from the resume.' },
                  projects: { type: Type.STRING, description: 'Concise factual summary of academic or personal projects.' },
                  skillsSummary: { type: Type.STRING, description: 'Overview of candidate technical stack and strengths.' },
                },
                required: ['education', 'experience', 'projects', 'skillsSummary'],
              },
              additionalSkillsDetected: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Up to 10 relevant technical skills explicitly found in the resume text.',
              },
              aiFeedback: {
                type: Type.OBJECT,
                properties: {
                  overallAssessment: { type: Type.STRING, description: '2-3 sentence honest summary of role readiness.' },
                  strengths: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '3-5 clear strengths evidenced directly in the resume.',
                  },
                  weaknesses: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '3-5 honest resume gaps or areas needing stronger evidence.',
                  },
                  wordingImprovements: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '3-5 concrete bullet-point wording improvements grounded in existing bullets.',
                  },
                  projectImprovements: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '2-4 specific suggestions to strengthen project descriptions and metrics.',
                  },
                  formattingSuggestions: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '2-4 layout, readability, or ATS-friendly formatting suggestions.',
                  },
                  skillsToDevelop: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '3-6 prioritized technical skills to learn next.',
                  },
                  sectionTips: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '2-4 section organization recommendations.',
                  },
                },
                required: [
                  'overallAssessment',
                  'strengths',
                  'weaknesses',
                  'wordingImprovements',
                  'projectImprovements',
                  'formattingSuggestions',
                  'skillsToDevelop',
                  'sectionTips',
                ],
              },
              careerRecommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    roleTitle: { type: Type.STRING },
                    matchFit: { type: Type.INTEGER, description: 'Realistic fit score 0-100.' },
                    rationale: { type: Type.STRING, description: 'Why this role fits the candidate qualifications and skills.' },
                    requiredSkills: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'Core skills required for this role.',
                    },
                    missingSkills: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'Skills the candidate still needs to build for this role.',
                    },
                    technologiesToLearn: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'Specific tools, frameworks, or languages to learn next.',
                    },
                    learningPath: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '4 beginner-friendly step-by-step roadmap milestones.',
                    },
                    suggestedProjects: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: '2-3 practical portfolio project ideas for this role.',
                    },
                  },
                  required: [
                    'roleTitle',
                    'matchFit',
                    'rationale',
                    'requiredSkills',
                    'missingSkills',
                    'technologiesToLearn',
                    'learningPath',
                    'suggestedProjects',
                  ],
                },
                description: '3 to 4 suitable career recommendations grounded in candidate qualifications.',
              },
            },
            required: ['summary', 'additionalSkillsDetected', 'aiFeedback', 'careerRecommendations'],
          },
        },
      })
    );

    const parsedJson = JSON.parse((response.text ?? '{}').trim()) as {
      summary?: {
        education?: string;
        experience?: string;
        projects?: string;
        skillsSummary?: string;
      };
      additionalSkillsDetected?: string[];
      aiFeedback?: {
        overallAssessment?: string;
        strengths?: string[];
        weaknesses?: string[];
        wordingImprovements?: string[];
        projectImprovements?: string[];
        formattingSuggestions?: string[];
        skillsToDevelop?: string[];
        sectionTips?: string[];
      };
      careerRecommendations?: Array<{
        roleTitle?: string;
        matchFit?: number;
        rationale?: string;
        requiredSkills?: string[];
        missingSkills?: string[];
        technologiesToLearn?: string[];
        learningPath?: string[];
        suggestedProjects?: string[];
      }>;
    };

    const mergedExtractedSkills = Array.from(
      new Set([
        ...deterministic.extractedSkills,
        ...(Array.isArray(parsedJson.additionalSkillsDetected)
          ? parsedJson.additionalSkillsDetected.filter((s) => typeof s === 'string' && s.trim().length > 0)
          : []),
      ])
    ).slice(0, 50);

    const safeSummary = {
      education: (parsedJson.summary?.education || 'Not clearly specified in resume.').slice(0, 1900),
      experience: (parsedJson.summary?.experience || 'No formal work experience listed.').slice(0, 2900),
      projects: (parsedJson.summary?.projects || 'No dedicated projects section detected.').slice(0, 2900),
      skillsSummary: (
        parsedJson.summary?.skillsSummary ||
        deterministic.extractedSkills.join(', ') ||
        'No skills detected.'
      ).slice(0, 1900),
    };

    const boundList = (arr: unknown, maxItems: number, maxLen = 500) =>
      Array.isArray(arr)
        ? arr.map((s) => String(s).trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems)
        : [];

    const safeFeedback = {
      overallAssessment: (
        parsedJson.aiFeedback?.overallAssessment ||
        `Your resume matched ${deterministic.matchedSkills.length} of ${deterministic.targetRequiredSkills.length} key skills for ${sanitizedJobTitle}.`
      ).slice(0, 2900),
      strengths: boundList(parsedJson.aiFeedback?.strengths, 10),
      weaknesses: boundList(parsedJson.aiFeedback?.weaknesses, 10),
      wordingImprovements: boundList(parsedJson.aiFeedback?.wordingImprovements, 8),
      projectImprovements: boundList(parsedJson.aiFeedback?.projectImprovements, 8),
      formattingSuggestions: boundList(parsedJson.aiFeedback?.formattingSuggestions, 8),
      skillsToDevelop: boundList(parsedJson.aiFeedback?.skillsToDevelop, 10),
      sectionTips: boundList(parsedJson.aiFeedback?.sectionTips, 8),
    };

    const safeRecommendations = (parsedJson.careerRecommendations || []).slice(0, 4).map((rec) => ({
      roleTitle: String(rec.roleTitle || 'Software Specialist').slice(0, 150),
      matchFit: Math.max(0, Math.min(100, Math.round(Number(rec.matchFit || 65)))),
      rationale: String(
        rec.rationale || 'Aligned with core technical competencies found in your resume.'
      ).slice(0, 1900),
      requiredSkills: boundList(rec.requiredSkills, 15, 80),
      missingSkills: boundList(rec.missingSkills, 15, 80),
      technologiesToLearn: boundList(rec.technologiesToLearn, 15, 80),
      learningPath: boundList(rec.learningPath, 6, 400).length > 0
        ? boundList(rec.learningPath, 6, 400)
        : ['Build a portfolio project demonstrating core skills'],
      suggestedProjects: boundList(rec.suggestedProjects, 5, 350),
    }));

    const validMethod =
      extractionMethod === 'text' ||
      extractionMethod === 'ocr' ||
      extractionMethod === 'hybrid' ||
      extractionMethod === 'pasted'
        ? extractionMethod
        : 'text';

    res.json({
      resumeFilename: (resumeFilename || 'resume.pdf').slice(0, 200),
      resumeText: sanitizedResume,
      extractionMethod: validMethod,
      extractedInfo: cleanStructured,
      jobTitle: sanitizedJobTitle,
      jobDescriptionText: sanitizedJobDesc,
      score: deterministic.score,
      scoreBreakdown: deterministic.scoreBreakdown,
      targetRequiredSkills: deterministic.targetRequiredSkills,
      matchedSkills: deterministic.matchedSkills,
      partiallyMatchedSkills: deterministic.partiallyMatchedSkills,
      missingSkills: deterministic.missingSkills,
      extractedSkills: mergedExtractedSkills,
      summary: safeSummary,
      aiFeedback: safeFeedback,
      careerRecommendations: safeRecommendations,
    });
  } catch (error) {
    console.error('Analysis endpoint error:', error);
    const { status, message } = formatAiError(error);
    res.status(status).json({ error: message });
  }
});

// 3. Dedicated Career Recommendations Explorer Endpoint
app.post('/api/recommendations', async (req: Request, res: Response) => {
  try {
    const { extractedSkills, summaryText, interests, currentTargetRole, consentConfirmed } = req.body as {
      extractedSkills?: string[];
      summaryText?: string;
      interests?: string[];
      currentTargetRole?: string;
      consentConfirmed?: boolean;
    };

    if (consentConfirmed !== true) {
      res.status(400).json({
        error: 'Consent confirmation is required to generate AI career path recommendations.',
      });
      return;
    }

    const skillsList = Array.isArray(extractedSkills)
      ? extractedSkills.filter((s): s is string => typeof s === 'string').slice(0, 40)
      : [];
    const interestList = Array.isArray(interests)
      ? interests.filter((s): s is string => typeof s === 'string').slice(0, 10)
      : [];

    const cleanSummaryText = sanitizeExtractedText(summaryText || '').slice(0, 3000);
    if (skillsList.length === 0 && cleanSummaryText.length < 20) {
      res.status(400).json({
        error: 'Please provide at least a few extracted skills or a resume summary to generate career recommendations.',
      });
      return;
    }

    const ai = getGeminiClient();
    const prompt = [
      'Suggest 4 realistic career roles and beginner-friendly learning roadmaps tailored to this candidate profile.',
      `Current/Extracted Skills: ${skillsList.join(', ') || 'Not listed'}`,
      interestList.length > 0 ? `Candidate Career Interests: ${interestList.join(', ')}` : '',
      currentTargetRole
        ? `Most Recent Target Role: ${sanitizeExtractedText(currentTargetRole).replace(/\n+/g, ' ').slice(0, 150)}`
        : '',
      cleanSummaryText ? `Profile Context: ${cleanSummaryText}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Recommend 4 realistic career paths with honest matchFit scores (0-100), why each role is suitable, required skills, missing skills, technologies to learn, a beginner-friendly 4-step learning roadmap, and 2-3 suggested projects.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    roleTitle: { type: Type.STRING },
                    matchFit: { type: Type.INTEGER },
                    rationale: { type: Type.STRING },
                    requiredSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                    missingSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                    technologiesToLearn: { type: Type.ARRAY, items: { type: Type.STRING } },
                    learningPath: { type: Type.ARRAY, items: { type: Type.STRING } },
                    suggestedProjects: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    'roleTitle',
                    'matchFit',
                    'rationale',
                    'requiredSkills',
                    'missingSkills',
                    'technologiesToLearn',
                    'learningPath',
                    'suggestedProjects',
                  ],
                },
              },
            },
            required: ['recommendations'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      recommendations?: Array<{
        roleTitle?: string;
        matchFit?: number;
        rationale?: string;
        requiredSkills?: string[];
        missingSkills?: string[];
        technologiesToLearn?: string[];
        learningPath?: string[];
        suggestedProjects?: string[];
      }>;
    };

    const boundList = (arr: unknown, maxItems: number, maxLen = 400) =>
      Array.isArray(arr)
        ? arr.map((s) => String(s).trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems)
        : [];

    const recommendations = (parsed.recommendations || []).slice(0, 4).map((rec) => ({
      roleTitle: String(rec.roleTitle || 'Technical Specialist').slice(0, 150),
      matchFit: Math.max(0, Math.min(100, Math.round(Number(rec.matchFit || 70)))),
      rationale: String(rec.rationale || 'Aligned with your current skill stack and career interests.').slice(0, 1900),
      requiredSkills: boundList(rec.requiredSkills, 15, 80),
      missingSkills: boundList(rec.missingSkills, 15, 80),
      technologiesToLearn: boundList(rec.technologiesToLearn, 15, 80),
      learningPath:
        boundList(rec.learningPath, 6, 400).length > 0
          ? boundList(rec.learningPath, 6, 400)
          : ['Complete a portfolio project targeting this role'],
      suggestedProjects: boundList(rec.suggestedProjects, 5, 350),
    }));

    res.json({ recommendations });
  } catch (error) {
    console.error('Recommendations endpoint error:', error);
    const { status, message } = formatAiError(error);
    res.status(status).json({ error: message });
  }
});

// Error boundary for unexpected JSON / server issues
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SkillBridge server running on http://0.0.0.0:${PORT}`);
    if (isMongoConfigured()) {
      getSkillBridgeDb()
        .then(() => {
          console.log('MongoDB Atlas connected: career_lens database and collections verified.');
        })
        .catch((err) => {
          console.warn(
            'MongoDB Atlas startup connection pending (verify Atlas Network Access includes 0.0.0.0/0):',
            sanitizeMongoError(err)
          );
        });
    } else {
      console.warn('MONGODB_URI is not set; MongoDB persistence is waiting for configuration.');
    }
  });
}

startServer();

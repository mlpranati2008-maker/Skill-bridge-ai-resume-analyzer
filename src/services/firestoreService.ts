import { auth } from '../firebase';
import type {
  AnalysisRecord,
  CareerRecommendationDraft,
  JobDescription,
  ResumeRecord,
  SavedRecommendation,
  UserProfile,
} from '../types';

export function timestampToMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as { seconds: number }).seconds) * 1000;
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function formatDisplayDate(ts: unknown): string {
  const ms = timestampToMillis(ts);
  if (!ms) return 'Just now';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

async function getAuthHeaders(requireAuth = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  } else if (requireAuth) {
    throw new Error('Authentication required. Please sign in to continue.');
  }
  return headers;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  requireAuth = true
): Promise<T> {
  const authHeaders = await getAuthHeaders(requireAuth);
  const res = await fetch(url, {
    ...options,
    headers: {
      ...authHeaders,
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `Request failed with status ${res.status}.`;
    throw new Error(errMsg);
  }

  return parsed as T;
}

// Users & Auth Sync
export async function syncUserAccount(
  name: string
): Promise<{ profile: UserProfile; isAdmin: boolean }> {
  return apiRequest<{ profile: UserProfile; isAdmin: boolean }>(
    '/api/users/sync',
    {
      method: 'POST',
      body: JSON.stringify({ name }),
    },
    true
  );
}

export async function getUserProfile(_uid: string): Promise<UserProfile | null> {
  const res = await syncUserAccount('');
  return res.profile;
}

export async function ensureUserProfile(
  _uid: string,
  name: string,
  _email: string
): Promise<UserProfile> {
  const res = await syncUserAccount(name);
  return res.profile;
}

export async function updateUserProfile(
  _uid: string,
  name: string,
  targetInterests: string[]
): Promise<void> {
  await apiRequest<{ profile: UserProfile }>(
    '/api/users/me',
    {
      method: 'PATCH',
      body: JSON.stringify({ name, targetInterests }),
    },
    true
  );
}

export async function listAllUsersAdmin(): Promise<UserProfile[]> {
  const data = await apiRequest<{ users: UserProfile[] }>('/api/admin/overview', { method: 'GET' }, true);
  return data.users || [];
}

// Admins
export async function checkAdminDoc(_uid: string): Promise<boolean> {
  try {
    const res = await syncUserAccount('');
    return Boolean(res.isAdmin);
  } catch {
    return false;
  }
}

// Job Descriptions
export async function listPublicJobDescriptions(): Promise<JobDescription[]> {
  const data = await apiRequest<{ jobs: JobDescription[] }>('/api/jobs', { method: 'GET' }, false);
  return data.jobs || [];
}

export async function listAllJobDescriptionsAdmin(): Promise<JobDescription[]> {
  const data = await apiRequest<{ jobs: JobDescription[] }>('/api/admin/overview', { method: 'GET' }, true);
  return data.jobs || [];
}

export async function createJobDescription(
  input: Omit<JobDescription, 'jobId' | 'createdBy' | 'createdAt' | 'updatedAt'> & { jobId?: string },
  _adminUid: string
): Promise<JobDescription> {
  const data = await apiRequest<{ job: JobDescription }>(
    '/api/admin/jobs',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    true
  );
  return data.job;
}

export async function updateJobDescription(
  jobId: string,
  input: Omit<JobDescription, 'jobId' | 'createdBy' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  await apiRequest(
    `/api/admin/jobs/${encodeURIComponent(jobId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
    true
  );
}

export async function deleteJobDescription(jobId: string): Promise<void> {
  await apiRequest(`/api/admin/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' }, true);
}

export async function seedStarterJobCatalog(_adminUid: string): Promise<number> {
  const data = await apiRequest<{ added: number }>('/api/admin/jobs/seed', { method: 'POST' }, true);
  return Number(data.added || 0);
}

// Resumes
export async function listUserResumes(): Promise<ResumeRecord[]> {
  const data = await apiRequest<{ resumes: ResumeRecord[] }>('/api/resumes', { method: 'GET' }, true);
  return data.resumes || [];
}

export async function deleteResumeRecord(resumeId: string): Promise<void> {
  await apiRequest(`/api/resumes/${encodeURIComponent(resumeId)}`, { method: 'DELETE' }, true);
}

// Analyses
export async function saveAnalysisWithRecommendations(
  _userId: string,
  draft: Omit<AnalysisRecord, 'analysisId' | 'userId' | 'createdAt' | 'updatedAt'>,
  interests: string[] = []
): Promise<{ analysis: AnalysisRecord; savedRecs: SavedRecommendation[] }> {
  return apiRequest<{ analysis: AnalysisRecord; savedRecs: SavedRecommendation[] }>(
    '/api/analyses',
    {
      method: 'POST',
      body: JSON.stringify({ draft, interests }),
    },
    true
  );
}

export async function listUserAnalyses(_userId: string): Promise<AnalysisRecord[]> {
  const data = await apiRequest<{ analyses: AnalysisRecord[] }>('/api/analyses', { method: 'GET' }, true);
  return data.analyses || [];
}

export async function listAllAnalysesAdmin(): Promise<AnalysisRecord[]> {
  const data = await apiRequest<{ analyses: AnalysisRecord[] }>('/api/admin/overview', { method: 'GET' }, true);
  return data.analyses || [];
}

export async function deleteAnalysisRecord(analysisId: string, _userId: string): Promise<void> {
  await apiRequest(`/api/analyses/${encodeURIComponent(analysisId)}`, { method: 'DELETE' }, true);
}

// Recommendations
export async function createRecommendationRecord(
  _userId: string,
  analysisId: string,
  draft: CareerRecommendationDraft,
  interests: string[] = [],
  saved = false
): Promise<SavedRecommendation> {
  const data = await apiRequest<{ recommendation: SavedRecommendation }>(
    '/api/recommendations/save',
    {
      method: 'POST',
      body: JSON.stringify({ analysisId, draft, interests, saved }),
    },
    true
  );
  return data.recommendation;
}

export async function listUserRecommendations(_userId: string): Promise<SavedRecommendation[]> {
  const data = await apiRequest<{ recommendations: SavedRecommendation[] }>(
    '/api/recommendations',
    { method: 'GET' },
    true
  );
  return data.recommendations || [];
}

export async function toggleRecommendationSaved(
  recommendationId: string,
  saved: boolean
): Promise<void> {
  await apiRequest(
    `/api/recommendations/${encodeURIComponent(recommendationId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ saved }),
    },
    true
  );
}

export async function deleteRecommendationRecord(recommendationId: string): Promise<void> {
  await apiRequest(
    `/api/recommendations/${encodeURIComponent(recommendationId)}`,
    { method: 'DELETE' },
    true
  );
}

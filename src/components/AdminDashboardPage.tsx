import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Edit3,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  createJobDescription,
  deleteJobDescription,
  formatDisplayDate,
  listAllAnalysesAdmin,
  listAllJobDescriptionsAdmin,
  listAllUsersAdmin,
  seedStarterJobCatalog,
  updateJobDescription,
} from '../services/firestoreService';
import type { AnalysisRecord, ExperienceLevel, JobDescription, UserProfile } from '../types';

const EXPERIENCE_LEVELS: ExperienceLevel[] = [
  'Internship / Entry',
  'Junior (0-2 yrs)',
  'Mid-Level (2-5 yrs)',
  'Senior (5+ yrs)',
];

export function AdminDashboardPage() {
  const { user, isAdmin } = useAuth();

  const [jobs, setJobs] = useState<JobDescription[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Software Engineering');
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>('Junior (0-2 yrs)');
  const [requiredSkillsText, setRequiredSkillsText] = useState('');
  const [preferredSkillsText, setPreferredSkillsText] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [savingJob, setSavingJob] = useState(false);
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState<string | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAdminData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [allJobs, allUsers, allAnalyses] = await Promise.all([
        listAllJobDescriptionsAdmin(),
        listAllUsersAdmin(),
        listAllAnalysesAdmin(),
      ]);
      setJobs(allJobs);
      setUsers(allUsers);
      setAnalyses(allAnalyses);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin console data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void loadAdminData();
    } else {
      setLoading(false);
    }
  }, [isAdmin]);

  if (!isAdmin || !user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-display text-2xl font-bold text-slate-950">
          Administrator Access Required
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          This area is restricted to verified platform administrators.
        </p>
      </div>
    );
  }

  const resetForm = () => {
    setEditingJobId(null);
    setTitle('');
    setCategory('Software Engineering');
    setExperienceLevel('Junior (0-2 yrs)');
    setRequiredSkillsText('');
    setPreferredSkillsText('');
    setDescription('');
    setIsPublic(true);
  };

  const handleEditJob = (job: JobDescription) => {
    setEditingJobId(job.jobId);
    setTitle(job.title);
    setCategory(job.category);
    setExperienceLevel(job.experienceLevel);
    setRequiredSkillsText(job.requiredSkills.join(', '));
    setPreferredSkillsText((job.preferredSkills || []).join(', '));
    setDescription(job.description);
    setIsPublic(job.isPublic);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const reqSkills = requiredSkillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const prefSkills = preferredSkillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (title.trim().length < 2) {
      setErrorMsg('Job title must be at least 2 characters.');
      return;
    }
    if (description.trim().length < 20) {
      setErrorMsg('Job description must be at least 20 characters.');
      return;
    }
    if (reqSkills.length === 0) {
      setErrorMsg('Please specify at least one required skill.');
      return;
    }

    setSavingJob(true);
    try {
      if (editingJobId) {
        await updateJobDescription(editingJobId, {
          title,
          category,
          experienceLevel,
          description,
          requiredSkills: reqSkills,
          preferredSkills: prefSkills,
          isPublic,
        });
        setStatusMsg(`Updated job role "${title.trim()}".`);
      } else {
        await createJobDescription(
          {
            title,
            category,
            experienceLevel,
            description,
            requiredSkills: reqSkills,
            preferredSkills: prefSkills,
            isPublic,
          },
          user.uid
        );
        setStatusMsg(`Created job role "${title.trim()}" in MongoDB catalog.`);
      }
      resetForm();
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save job description.');
    } finally {
      setSavingJob(false);
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    try {
      await deleteJobDescription(jobId);
      setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
      setConfirmDeleteJobId(null);
      setStatusMsg('Job role deleted from catalog.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete job description.');
    }
  };

  const handleSeedCatalog = async () => {
    setSeeding(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const added = await seedStarterJobCatalog(user.uid);
      setStatusMsg(
        added > 0
          ? `Seeded ${added} starter job description(s) into MongoDB.`
          : 'All starter job descriptions are already present in MongoDB.'
      );
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to seed job catalog.');
    } finally {
      setSeeding(false);
    }
  };

  const platformAvgScore =
    analyses.length > 0
      ? Math.round(analyses.reduce((acc, a) => acc + a.score, 0) / analyses.length)
      : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-blue-700">Platform Administration</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Admin Console & Job Catalog
          </h1>
        </div>

        <button
          type="button"
          disabled={seeding}
          onClick={handleSeedCatalog}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {seeding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
          <span>Populate Standard Job Catalog</span>
        </button>
      </div>

      {statusMsg && (
        <div className="mt-6 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="mt-6 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Catalog Job Roles</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-slate-950">
            {jobs.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Registered Users</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-slate-950">
            {users.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Analyses</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-slate-950">
            {analyses.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Platform Avg Score</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-blue-700">
            {platformAvgScore}%
          </p>
        </div>
      </div>

      {/* Job Description Editor + Catalog List */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <form
          onSubmit={handleSaveJob}
          className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-slate-950">
              {editingJobId ? 'Edit Job Description' : 'Add Job Description'}
            </h2>
            {editingJobId && (
              <button
                type="button"
                onClick={resetForm}
                className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="admin-job-title" className="block text-xs font-medium text-slate-700">
                Role Title
              </label>
              <input
                id="admin-job-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={140}
                placeholder="e.g., Full-Stack Software Engineer"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="admin-job-cat" className="block text-xs font-medium text-slate-700">
                  Category
                </label>
                <input
                  id="admin-job-cat"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  required
                  maxLength={80}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="admin-job-lvl" className="block text-xs font-medium text-slate-700">
                  Experience Level
                </label>
                <select
                  id="admin-job-lvl"
                  value={experienceLevel}
                  onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {EXPERIENCE_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="admin-req-skills" className="block text-xs font-medium text-slate-700">
                Required Skills (comma-separated)
              </label>
              <input
                id="admin-req-skills"
                type="text"
                value={requiredSkillsText}
                onChange={(e) => setRequiredSkillsText(e.target.value)}
                required
                placeholder="React, TypeScript, Node.js, SQL"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="admin-pref-skills" className="block text-xs font-medium text-slate-700">
                Preferred Skills (optional)
              </label>
              <input
                id="admin-pref-skills"
                type="text"
                value={preferredSkillsText}
                onChange={(e) => setPreferredSkillsText(e.target.value)}
                placeholder="Docker, AWS, Tailwind CSS"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="admin-job-desc" className="block text-xs font-medium text-slate-700">
                Job Description
              </label>
              <textarea
                id="admin-job-desc"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                maxLength={8000}
                placeholder="Describe responsibilities, technical stack, and qualifications..."
                className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              <span>Visible in public role comparison catalog</span>
            </label>

            <button
              type="submit"
              disabled={savingJob}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {savingJob ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span>{editingJobId ? 'Save Changes' : 'Create Job Role'}</span>
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-display text-base font-semibold text-slate-950">
              Job Descriptions in MongoDB ({jobs.length})
            </h2>
          </div>

          {loading ? (
            <div className="space-y-3 p-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600">
              No job descriptions in MongoDB yet. Add one on the left or click{' '}
              <span className="font-semibold text-slate-900">Populate Standard Job Catalog</span>.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {jobs.map((job) => (
                <div
                  key={job.jobId}
                  className="flex flex-col justify-between gap-3 px-6 py-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-semibold text-slate-950">
                        {job.title}
                      </span>
                      <span className="text-xs text-slate-500">
                        {job.category} · {job.experienceLevel}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      Skills: {job.requiredSkills.join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditJob(job)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>

                    {confirmDeleteJobId === job.jobId ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteJob(job.jobId)}
                          className="cursor-pointer rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteJobId(null)}
                          className="cursor-pointer rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteJobId(job.jobId)}
                        aria-label={`Delete ${job.title}`}
                        className="cursor-pointer rounded-md border border-slate-200 p-1.5 text-slate-400 hover:border-red-200 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Platform Activity */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Recent Platform Analyses ({analyses.length})
          </h2>
        </div>
        {analyses.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No user analyses recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-6 py-3">Target Role</th>
                  <th className="px-6 py-3">User ID</th>
                  <th className="px-6 py-3 text-right">Score</th>
                  <th className="px-6 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analyses.slice(0, 15).map((a) => (
                  <tr key={a.analysisId}>
                    <td className="px-6 py-3 font-medium text-slate-900">{a.jobTitle}</td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-500">{a.userId}</td>
                    <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {a.score}%
                    </td>
                    <td className="px-6 py-3 text-xs text-slate-500">
                      {formatDisplayDate(a.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

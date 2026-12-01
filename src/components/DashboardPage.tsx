import React, { useEffect, useState } from 'react';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  FileText,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteAnalysisRecord,
  formatDisplayDate,
  listUserAnalyses,
  listUserRecommendations,
  timestampToMillis,
  toggleRecommendationSaved,
} from '../services/firestoreService';
import type { AnalysisRecord, PageView, SavedRecommendation } from '../types';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
  Filler
);

interface DashboardPageProps {
  onOpenAnalysis: (analysis: AnalysisRecord) => void;
  onNavigate: (page: PageView) => void;
}

export function DashboardPage({ onOpenAnalysis, onNavigate }: DashboardPageProps) {
  const { user, profile, isVerified } = useAuth();
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [recommendations, setRecommendations] = useState<SavedRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [scoreFilter, setScoreFilter] = useState<'all' | 'strong' | 'moderate' | 'developing'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !isVerified) {
      setLoading(false);
      return;
    }

    let mounted = true;
    setLoading(true);
    Promise.all([listUserAnalyses(user.uid), listUserRecommendations(user.uid)])
      .then(([userAnalyses, recs]) => {
        if (!mounted) return;
        setAnalyses(userAnalyses);
        setRecommendations(recs);
      })
      .catch((err) => {
        if (mounted) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load dashboard data.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [user, isVerified]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-display text-2xl font-bold text-slate-950">
          Sign In to View Your Dashboard
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Track analyzed resumes, latest match scores, extracted skills, progress charts, and saved career recommendations.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('auth')}
          className="mt-6 cursor-pointer rounded-lg bg-slate-950 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Sign In or Create Account
        </button>
      </div>
    );
  }

  if (!isVerified) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-display text-2xl font-bold text-slate-950">
          Email Verification Required
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Please verify your email address to access saved analyses and career history.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('auth')}
          className="mt-6 cursor-pointer rounded-lg bg-slate-950 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Go to Verification
        </button>
      </div>
    );
  }

  const handleDelete = async (analysisId: string) => {
    try {
      await deleteAnalysisRecord(analysisId, user.uid);
      setAnalyses((prev) => prev.filter((a) => a.analysisId !== analysisId));
      setRecommendations((prev) => prev.filter((r) => r.analysisId !== analysisId));
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete analysis.');
    }
  };

  const handleToggleRecSave = async (rec: SavedRecommendation) => {
    const nextSaved = !rec.saved;
    setRecommendations((prev) =>
      prev.map((item) =>
        item.recommendationId === rec.recommendationId ? { ...item, saved: nextSaved } : item
      )
    );
    try {
      await toggleRecommendationSaved(rec.recommendationId, nextSaved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update saved recommendation.');
    }
  };

  const filteredAnalyses = analyses.filter((a) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      a.jobTitle.toLowerCase().includes(q) ||
      a.resumeFilename.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (scoreFilter === 'strong') return a.score >= 75;
    if (scoreFilter === 'moderate') return a.score >= 50 && a.score < 75;
    if (scoreFilter === 'developing') return a.score < 50;
    return true;
  });

  const latestAnalysis = analyses[0] || null;
  const latestScore = latestAnalysis ? latestAnalysis.score : 0;
  const avgScore =
    analyses.length > 0
      ? Math.round(analyses.reduce((acc, a) => acc + a.score, 0) / analyses.length)
      : 0;
  const savedRecsCount = recommendations.filter((r) => r.saved).length;

  // Aggregate unique extracted skills across user analyses (weighted by recency)
  const aggregatedSkills = Array.from(
    new Set(analyses.flatMap((a) => a.extractedSkills || []))
  ).slice(0, 32);

  // Chronological order for progress charts
  const chronological = [...analyses].sort(
    (a, b) => timestampToMillis(a.createdAt) - timestampToMillis(b.createdAt)
  );

  const trendData = {
    labels: chronological.map((a) => `${a.jobTitle.slice(0, 16)} (${formatDisplayDate(a.createdAt)})`),
    datasets: [
      {
        label: 'Match Score (%)',
        data: chronological.map((a) => a.score),
        borderColor: '#1D4ED8',
        backgroundColor: 'rgba(29, 78, 216, 0.08)',
        tension: 0.25,
        fill: true,
        pointRadius: 5,
        pointBackgroundColor: '#1D4ED8',
      },
    ],
  };

  const recentForBar = chronological.slice(-5);
  const skillCoverageData = {
    labels: recentForBar.map((a) => a.jobTitle.slice(0, 18)),
    datasets: [
      {
        label: 'Matched',
        data: recentForBar.map((a) => a.matchedSkills.length),
        backgroundColor: '#16A34A',
        borderRadius: 4,
      },
      {
        label: 'Partial',
        data: recentForBar.map((a) => (a.partiallyMatchedSkills || []).length),
        backgroundColor: '#2563EB',
        borderRadius: 4,
      },
      {
        label: 'Missing',
        data: recentForBar.map((a) => a.missingSkills.length),
        backgroundColor: '#D97706',
        borderRadius: 4,
      },
    ],
  };

  const savedRecommendationsList = recommendations.filter((r) => r.saved);
  const displayRecommendations =
    savedRecommendationsList.length > 0 ? savedRecommendationsList : recommendations.slice(0, 4);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {profile?.name || user.displayName || user.email}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Analysis Dashboard
          </h1>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('upload')}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>New Analysis</span>
        </button>
      </div>

      {errorMsg && (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      {/* KPI Strip */}
      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Resumes Analyzed</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-slate-950">
            {analyses.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Latest Match Score</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-emerald-700">
            {latestScore}%
          </p>
          {latestAnalysis && (
            <p className="mt-1 truncate text-xs text-slate-500">{latestAnalysis.jobTitle}</p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Average Match Score</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-slate-950">
            {avgScore}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Saved Recommendations</p>
          <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-blue-700">
            {savedRecsCount}
          </p>
        </div>
      </div>

      {/* Progress Charts Row */}
      {chronological.length > 0 && (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950">
                Match Score Progress Over Time
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Track match improvements across resume versions and target roles.
              </p>
            </div>
            <div className="mt-4 h-56">
              <Line
                data={trendData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: {
                    y: { min: 0, max: 100, grid: { color: '#F1F5F9' } },
                    x: { grid: { display: false } },
                  },
                  plugins: { legend: { display: false } },
                }}
              />
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950">
                Skill Coverage Across Recent Analyses
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Matched, partially matched, and missing role skills per report.
              </p>
            </div>
            <div className="mt-4 h-56">
              <Bar
                data={skillCoverageData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: {
                    y: { beginAtZero: true, grid: { color: '#F1F5F9' } },
                    x: { grid: { display: false } },
                  },
                }}
              />
            </div>
          </section>
        </div>
      )}

      {/* Extracted Skills + Career Recommendations Overview */}
      {(aggregatedSkills.length > 0 || displayRecommendations.length > 0) && (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
            <h2 className="font-display text-base font-semibold text-slate-950">
              Extracted Resume Skills ({aggregatedSkills.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Skills identified across your uploaded resumes.
            </p>
            {aggregatedSkills.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">
                Upload a resume to populate your verified skill profile.
              </p>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                {aggregatedSkills.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-950">
                  {savedRecommendationsList.length > 0
                    ? 'Saved Career Recommendations'
                    : 'Recommended Career Roles'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Roles tailored to your resume profile and learning goals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('recommendations')}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
              >
                <span>Explore All</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {displayRecommendations.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">
                Complete an analysis to view personalized career role recommendations.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {displayRecommendations.map((rec) => (
                  <div
                    key={rec.recommendationId}
                    className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-semibold text-slate-950">
                          {rec.roleTitle}
                        </h3>
                        <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                          {rec.matchFit}% fit
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {rec.rationale}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleRecSave(rec)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium shrink-0 ${
                        rec.saved
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {rec.saved ? (
                        <>
                          <BookmarkCheck className="h-3.5 w-3.5" />
                          <span>Saved</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Saved Analyses History */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 p-5 sm:flex-row sm:items-center">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Previous Analysis History
          </h2>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search role or filename..."
                className="w-56 rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['all', 'strong', 'moderate', 'developing'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setScoreFilter(tier)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                    scoreFilter === tier
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : filteredAnalyses.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="mx-auto h-9 w-9 text-slate-300" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-950">
              {analyses.length === 0 ? 'No saved analyses yet' : 'No matching analyses'}
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              {analyses.length === 0
                ? 'Upload your resume and compare it with a job description to record your first score.'
                : 'Try adjusting your search query or score filter.'}
            </p>
            {analyses.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="mt-5 cursor-pointer rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Analyze Your First Resume
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3">Target Role</th>
                  <th className="px-5 py-3">Resume File</th>
                  <th className="px-5 py-3 text-right">Match Score</th>
                  <th className="px-5 py-3 text-right">Matched / Missing</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAnalyses.map((item) => {
                  const scoreColor =
                    item.score >= 75
                      ? 'text-emerald-700'
                      : item.score >= 50
                      ? 'text-amber-700'
                      : 'text-red-700';

                  return (
                    <tr key={item.analysisId} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 font-medium text-slate-950">
                        {item.jobTitle}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-600">
                        {item.resumeFilename}
                      </td>
                      <td className={`px-5 py-3.5 text-right font-mono font-semibold tabular-nums ${scoreColor}`}>
                        {item.score}%
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-600">
                        {item.matchedSkills.length} / {item.missingSkills.length}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        {formatDisplayDate(item.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenAnalysis(item)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                          >
                            <span>View</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>

                          {confirmDeleteId === item.analysisId ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(item.analysisId)}
                                className="cursor-pointer rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="cursor-pointer rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.analysisId)}
                              aria-label={`Delete analysis for ${item.jobTitle}`}
                              className="cursor-pointer rounded-md border border-slate-200 p-1.5 text-slate-400 hover:border-red-200 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

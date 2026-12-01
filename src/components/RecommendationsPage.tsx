import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  Compass,
  FolderGit2,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  createRecommendationRecord,
  deleteRecommendationRecord,
  listUserAnalyses,
  listUserRecommendations,
  toggleRecommendationSaved,
} from '../services/firestoreService';
import type { AnalysisRecord, PageView, SavedRecommendation } from '../types';

interface RecommendationsPageProps {
  activeAnalysis: AnalysisRecord | null;
  onNavigate: (page: PageView) => void;
}

const SUGGESTED_INTERESTS = [
  'Full-Stack Engineering',
  'Data Science & Analytics',
  'AI & Machine Learning',
  'Cloud & DevOps',
  'Cybersecurity',
  'UI/UX & Product Design',
  'Backend Systems',
  'Mobile Development',
];

export function RecommendationsPage({
  activeAnalysis,
  onNavigate,
}: RecommendationsPageProps) {
  const { user, profile, isVerified, saveInterests } = useAuth();

  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>(
    activeAnalysis?.analysisId || ''
  );
  const [recommendations, setRecommendations] = useState<SavedRecommendation[]>([]);
  const [loading, setLoading] = useState(true);

  const [interests, setInterests] = useState<string[]>(profile?.targetInterests || []);
  const [customInterest, setCustomInterest] = useState('');
  const [consentChecked, setConsentChecked] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingInterest, setSavingInterest] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterSavedOnly, setFilterSavedOnly] = useState(false);

  useEffect(() => {
    setInterests(profile?.targetInterests || []);
  }, [profile?.targetInterests]);

  useEffect(() => {
    if (!user || !isVerified) {
      if (activeAnalysis?.careerRecommendations) {
        setRecommendations(
          activeAnalysis.careerRecommendations.map((r, idx) => ({
            recommendationId: `draft_${idx}`,
            analysisId: activeAnalysis.analysisId,
            userId: 'guest',
            roleTitle: r.roleTitle,
            matchFit: r.matchFit,
            rationale: r.rationale,
            requiredSkills: r.requiredSkills || [],
            missingSkills: r.missingSkills || [],
            technologiesToLearn: r.technologiesToLearn || [],
            learningPath: r.learningPath,
            suggestedProjects: r.suggestedProjects || [],
            saved: false,
          }))
        );
      }
      setLoading(false);
      return;
    }

    let mounted = true;
    setLoading(true);
    Promise.all([listUserAnalyses(user.uid), listUserRecommendations(user.uid)])
      .then(([userAnalyses, userRecs]) => {
        if (!mounted) return;
        setAnalyses(userAnalyses);
        if (!selectedAnalysisId && userAnalyses.length > 0) {
          setSelectedAnalysisId(userAnalyses[0].analysisId);
        }
        setRecommendations(userRecs);
      })
      .catch((err) => {
        if (mounted) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load recommendations.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [user, isVerified]);

  const currentAnalysis =
    analyses.find((a) => a.analysisId === selectedAnalysisId) || activeAnalysis || null;

  const toggleInterest = async (label: string) => {
    const exists = interests.includes(label);
    const updated = exists
      ? interests.filter((i) => i !== label)
      : [...interests, label].slice(0, 10);
    setInterests(updated);
    if (user && isVerified && profile) {
      setSavingInterest(true);
      try {
        await saveInterests(profile.name, updated);
      } finally {
        setSavingInterest(false);
      }
    }
  };

  const handleAddCustomInterest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customInterest.trim();
    if (!cleaned || interests.includes(cleaned) || interests.length >= 10) return;
    const updated = [...interests, cleaned];
    setInterests(updated);
    setCustomInterest('');
    if (user && isVerified && profile) {
      await saveInterests(profile.name, updated);
    }
  };

  const handleGenerateRecommendations = async () => {
    setErrorMsg(null);
    if (!currentAnalysis) {
      setErrorMsg('Please analyze a resume first so we can base career recommendations on your skills.');
      return;
    }
    if (!consentChecked) {
      setErrorMsg('Please confirm the AI processing consent checkbox first.');
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch('/api/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          extractedSkills: currentAnalysis.extractedSkills,
          summaryText: `${currentAnalysis.summary.education} ${currentAnalysis.summary.projects} ${currentAnalysis.summary.experience}`,
          interests,
          currentTargetRole: currentAnalysis.jobTitle,
          consentConfirmed: true,
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(payload.error || 'Failed to generate career recommendations.');
        return;
      }

      const generated = (payload.recommendations || []) as Array<{
        roleTitle: string;
        matchFit: number;
        rationale: string;
        requiredSkills?: string[];
        missingSkills?: string[];
        technologiesToLearn?: string[];
        learningPath: string[];
        suggestedProjects?: string[];
      }>;

      if (user && isVerified && !currentAnalysis.analysisId.startsWith('draft_')) {
        const newlyCreated: SavedRecommendation[] = [];
        for (const item of generated) {
          const rec = await createRecommendationRecord(
            user.uid,
            currentAnalysis.analysisId,
            item,
            interests,
            false
          );
          newlyCreated.push(rec);
        }
        setRecommendations((prev) => [...newlyCreated, ...prev]);
      } else {
        const drafts: SavedRecommendation[] = generated.map((item, idx) => ({
          recommendationId: `draft_${Date.now()}_${idx}`,
          analysisId: currentAnalysis.analysisId,
          userId: user?.uid || 'guest',
          roleTitle: item.roleTitle,
          matchFit: item.matchFit,
          rationale: item.rationale,
          requiredSkills: item.requiredSkills || [],
          missingSkills: item.missingSkills || [],
          technologiesToLearn: item.technologiesToLearn || [],
          learningPath: item.learningPath,
          suggestedProjects: item.suggestedProjects || [],
          interests,
          saved: false,
        }));
        setRecommendations((prev) => [...drafts, ...prev]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate recommendations.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleBookmark = async (rec: SavedRecommendation) => {
    if (rec.recommendationId.startsWith('draft_')) {
      setErrorMsg('Sign in with a verified account and save your analysis to bookmark career paths.');
      return;
    }
    const nextSaved = !rec.saved;
    setRecommendations((prev) =>
      prev.map((item) =>
        item.recommendationId === rec.recommendationId ? { ...item, saved: nextSaved } : item
      )
    );
    try {
      await toggleRecommendationSaved(rec.recommendationId, nextSaved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update bookmark.');
    }
  };

  const handleDeleteRec = async (recId: string) => {
    if (recId.startsWith('draft_')) {
      setRecommendations((prev) => prev.filter((r) => r.recommendationId !== recId));
      return;
    }
    try {
      await deleteRecommendationRecord(recId);
      setRecommendations((prev) => prev.filter((r) => r.recommendationId !== recId));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete recommendation.');
    }
  };

  const visibleRecommendations = filterSavedOnly
    ? recommendations.filter((r) => r.saved)
    : recommendations;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Career Recommendations & Learning Roadmaps
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Role matches tailored to your verified skills, required technologies, missing skills, beginner roadmaps, and portfolio projects.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0">
          <button
            type="button"
            onClick={() => setFilterSavedOnly(false)}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              !filterSavedOnly
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            All Suggestions ({recommendations.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterSavedOnly(true)}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterSavedOnly
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            Bookmarked ({recommendations.filter((r) => r.saved).length})
          </button>
        </div>
      </div>

      {/* Career Interests & Generator Panel */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-950">
              Career Interests & Resume Basis
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Select up to 10 interest domains to tailor new career recommendations.
              {savingInterest ? ' Saving preferences...' : ''}
            </p>
          </div>
          {analyses.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="rec-analysis-select" className="text-xs font-medium text-slate-600">
                Based on:
              </label>
              <select
                id="rec-analysis-select"
                value={selectedAnalysisId}
                onChange={(e) => setSelectedAnalysisId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                {analyses.map((a) => (
                  <option key={a.analysisId} value={a.analysisId}>
                    {a.jobTitle} ({a.score}%)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTED_INTERESTS.map((label) => {
            const active = interests.includes(label);
            return (
              <button
                key={label}
                type="button"
                onClick={() => void toggleInterest(label)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-blue-700 bg-blue-50 text-blue-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {active && <Check className="h-3.5 w-3.5 text-blue-700" />}
                <span>{label}</span>
              </button>
            );
          })}
          {interests
            .filter((i) => !SUGGESTED_INTERESTS.includes(i))
            .map((custom) => (
              <button
                key={custom}
                type="button"
                onClick={() => void toggleInterest(custom)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-blue-700 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-900"
              >
                <span>{custom}</span>
                <X className="h-3 w-3" />
              </button>
            ))}
        </div>

        <form onSubmit={handleAddCustomInterest} className="mt-4 flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={customInterest}
            onChange={(e) => setCustomInterest(e.target.value)}
            placeholder="Add custom interest (e.g., FinTech, Embedded Systems)"
            maxLength={50}
            className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        <div className="mt-5 flex flex-col justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            <span>I consent to generating AI career paths from my extracted resume skills.</span>
          </label>

          <button
            type="button"
            disabled={generating || !currentAnalysis}
            onClick={handleGenerateRecommendations}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {generating && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Generate Tailored Recommendations</span>
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Recommendations Cards */}
      <section className="mt-8">
        {loading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {[1, 2].map((n) => (
              <div key={n} className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
            ))}
          </div>
        ) : visibleRecommendations.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
            <Compass className="mx-auto h-9 w-9 text-slate-300" />
            <h2 className="mt-3 font-display text-lg font-semibold text-slate-950">
              {filterSavedOnly ? 'No bookmarked roles yet' : 'No career recommendations yet'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {currentAnalysis
                ? 'Select your career interests above and generate personalized career paths.'
                : 'Analyze a resume first to receive personalized role suggestions and learning roadmaps.'}
            </p>
            {!currentAnalysis && (
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="mt-5 cursor-pointer rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Upload & Analyze Resume
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {visibleRecommendations.map((rec) => {
              const required = rec.requiredSkills || [];
              const missing = rec.missingSkills || [];
              const techToLearn = rec.technologiesToLearn || [];
              const projects = rec.suggestedProjects || [];

              return (
                <article
                  key={rec.recommendationId}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6"
                >
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="font-display text-lg font-semibold text-slate-950">
                          {rec.roleTitle}
                        </h3>
                        <p className="mt-1 font-mono text-xs text-blue-700 tabular-nums">
                          Estimated Role Fit: {rec.matchFit}%
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleBookmark(rec)}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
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
                        <button
                          type="button"
                          onClick={() => void handleDeleteRec(rec.recommendationId)}
                          aria-label={`Delete recommendation ${rec.roleTitle}`}
                          className="cursor-pointer rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-red-200 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Why suitable */}
                    <div className="mt-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Why This Role Fits You
                      </h4>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700">{rec.rationale}</p>
                    </div>

                    {/* Required / Missing / Technologies to Learn */}
                    {(required.length > 0 || missing.length > 0 || techToLearn.length > 0) && (
                      <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                        {required.length > 0 && (
                          <div>
                            <span className="font-semibold text-slate-700">Required skills: </span>
                            <span className="text-slate-600">{required.join(', ')}</span>
                          </div>
                        )}
                        {missing.length > 0 && (
                          <div>
                            <span className="font-semibold text-amber-800">Missing skills: </span>
                            <span className="text-slate-700">{missing.join(', ')}</span>
                          </div>
                        )}
                        {techToLearn.length > 0 && (
                          <div>
                            <span className="font-semibold text-blue-800">Technologies to learn: </span>
                            <span className="text-slate-700">{techToLearn.join(', ')}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Beginner-friendly learning roadmap */}
                    <div className="mt-5 border-t border-slate-100 pt-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Beginner-Friendly Learning Roadmap
                      </h4>
                      <ol className="mt-2.5 space-y-2 text-sm text-slate-700">
                        {rec.learningPath.map((step, i) => (
                          <li key={i} className="flex gap-2.5">
                            <span className="font-mono text-xs font-semibold text-blue-700 mt-0.5">
                              0{i + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    {/* Suggested Projects */}
                    {projects.length > 0 && (
                      <div className="mt-5 border-t border-slate-100 pt-4">
                        <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <FolderGit2 className="h-3.5 w-3.5" />
                          <span>Suggested Projects</span>
                        </h4>
                        <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
                          {projects.map((proj, i) => (
                            <li key={i} className="flex gap-2">
                              <span className="text-slate-400">•</span>
                              <span>{proj}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

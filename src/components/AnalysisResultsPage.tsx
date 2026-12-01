import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  GitMerge,
  Info,
  Loader2,
} from 'lucide-react';
import { formatDisplayDate, saveAnalysisWithRecommendations } from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import type { AnalysisRecord, PageView } from '../types';

import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement);

interface AnalysisResultsPageProps {
  analysis: AnalysisRecord | null;
  savedToDb: boolean;
  onSavedSuccess: (savedRecord: AnalysisRecord) => void;
  onNavigate: (page: PageView) => void;
}

export function AnalysisResultsPage({
  analysis,
  savedToDb,
  onSavedSuccess,
  onNavigate,
}: AnalysisResultsPageProps) {
  const { user, profile, isVerified } = useAuth();
  const [showFormula, setShowFormula] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (!analysis) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <FileText className="mx-auto h-10 w-10 text-slate-300" />
        <h1 className="mt-4 font-display text-2xl font-bold text-slate-950">
          No Analysis Selected
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Upload a PDF resume and run a comparison against a target role, or open a saved report from your Dashboard.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="cursor-pointer rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Analyze a Resume
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="cursor-pointer rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Go to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const safeScore = Number.isFinite(Number(analysis.score)) ? Number(analysis.score) : 0;
  const matchedSkills = Array.isArray(analysis.matchedSkills) ? analysis.matchedSkills : [];
  const partialSkills = Array.isArray(analysis.partiallyMatchedSkills)
    ? analysis.partiallyMatchedSkills
    : [];
  const missingSkills = Array.isArray(analysis.missingSkills) ? analysis.missingSkills : [];
  const extractedSkills = Array.isArray(analysis.extractedSkills) ? analysis.extractedSkills : [];

  const safeBreakdown = {
    skillOverlapScore: Number(analysis.scoreBreakdown?.skillOverlapScore ?? 0),
    completenessScore: Number(analysis.scoreBreakdown?.completenessScore ?? 0),
    experienceAlignmentScore: Number(analysis.scoreBreakdown?.experienceAlignmentScore ?? 0),
    formulaVersion: analysis.scoreBreakdown?.formulaVersion || 'v1.3',
  };

  const safeSummary = {
    education: analysis.summary?.education || 'Not specified in resume.',
    experience: analysis.summary?.experience || 'No formal work experience listed.',
    projects: analysis.summary?.projects || 'No dedicated projects section detected.',
    skillsSummary:
      analysis.summary?.skillsSummary || extractedSkills.join(', ') || 'No skills detected.',
  };

  const safeFeedback = {
    overallAssessment:
      analysis.aiFeedback?.overallAssessment ||
      `Matched ${matchedSkills.length} required skills for ${analysis.jobTitle || 'Target Role'}.`,
    strengths: Array.isArray(analysis.aiFeedback?.strengths) ? analysis.aiFeedback.strengths : [],
    weaknesses: Array.isArray(analysis.aiFeedback?.weaknesses) ? analysis.aiFeedback.weaknesses : [],
    wordingImprovements: Array.isArray(analysis.aiFeedback?.wordingImprovements)
      ? analysis.aiFeedback.wordingImprovements
      : [],
    projectImprovements: Array.isArray(analysis.aiFeedback?.projectImprovements)
      ? analysis.aiFeedback.projectImprovements
      : [],
    formattingSuggestions: Array.isArray(analysis.aiFeedback?.formattingSuggestions)
      ? analysis.aiFeedback.formattingSuggestions
      : [],
    skillsToDevelop: Array.isArray(analysis.aiFeedback?.skillsToDevelop)
      ? analysis.aiFeedback.skillsToDevelop
      : [],
    sectionTips: Array.isArray(analysis.aiFeedback?.sectionTips)
      ? analysis.aiFeedback.sectionTips
      : [],
  };

  const strengths = safeFeedback.strengths;
  const weaknesses = safeFeedback.weaknesses;
  const projectImprovements = safeFeedback.projectImprovements;
  const formattingSuggestions = safeFeedback.formattingSuggestions;

  const scoreTier =
    safeScore >= 75
      ? { label: 'Strong Alignment', color: '#16A34A', textClass: 'text-emerald-700' }
      : safeScore >= 50
      ? { label: 'Moderate Alignment', color: '#D97706', textClass: 'text-amber-700' }
      : { label: 'Developing Alignment', color: '#DC2626', textClass: 'text-red-700' };

  const doughnutData = {
    labels: ['Match Score', 'Gap to 100%'],
    datasets: [
      {
        data: [safeScore, Math.max(0, 100 - safeScore)],
        backgroundColor: [scoreTier.color, '#E2E8F0'],
        borderWidth: 0,
        cutout: '76%',
      },
    ],
  };

  const barData = {
    labels: ['Skill Overlap (60%)', 'Section Structure (20%)', 'Domain Context (20%)'],
    datasets: [
      {
        label: 'Component Score (%)',
        data: [
          safeBreakdown.skillOverlapScore,
          safeBreakdown.completenessScore,
          safeBreakdown.experienceAlignmentScore,
        ],
        backgroundColor: ['#1D4ED8', '#0F172A', '#3B82F6'],
        borderRadius: 6,
        barThickness: 28,
      },
    ],
  };

  const handleSaveManual = async () => {
    if (!user) {
      onNavigate('auth');
      return;
    }
    if (!isVerified) {
      setSaveError('Please verify your email address before saving your analysis.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const { analysis: saved } = await saveAnalysisWithRecommendations(
        user.uid,
        {
          resumeFilename: analysis.resumeFilename,
          resumeFileSize: analysis.resumeFileSize,
          resumePageCount: analysis.resumePageCount,
          resumeText: analysis.resumeText,
          extractionMethod: analysis.extractionMethod,
          extractedInfo: analysis.extractedInfo,
          jobId: analysis.jobId,
          jobTitle: analysis.jobTitle,
          jobDescriptionText: analysis.jobDescriptionText,
          score: safeScore,
          scoreBreakdown: safeBreakdown,
          matchedSkills,
          partiallyMatchedSkills: partialSkills,
          missingSkills,
          extractedSkills,
          summary: safeSummary,
          aiFeedback: safeFeedback,
          careerRecommendations: analysis.careerRecommendations,
          consentConfirmed: true,
        },
        profile?.targetInterests || []
      );
      onSavedSuccess({ ...saved, careerRecommendations: analysis.careerRecommendations });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save analysis.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadJson = () => {
    const exportPayload = {
      jobTitle: analysis.jobTitle,
      resumeFilename: analysis.resumeFilename,
      extractionMethod: analysis.extractionMethod || 'text',
      score: safeScore,
      scoreBreakdown: safeBreakdown,
      matchedSkills,
      partiallyMatchedSkills: partialSkills,
      missingSkills,
      extractedSkills,
      extractedInfo: analysis.extractedInfo,
      summary: safeSummary,
      aiFeedback: safeFeedback,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skillbridge-analysis-${analysis.jobTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      {/* Header Bar */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 lg:flex-row lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Analysis Report</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{analysis.resumeFilename}</span>
            {analysis.extractionMethod && (
              <>
                <span aria-hidden="true">·</span>
                <span className="uppercase font-mono">{analysis.extractionMethod}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatDisplayDate(analysis.createdAt)}</span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            {analysis.jobTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>Export JSON</span>
          </button>

          {savedToDb ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 whitespace-nowrap shrink-0">
              <BookmarkCheck className="h-4 w-4" />
              <span>Saved to Dashboard</span>
            </span>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveManual}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{user ? 'Save Analysis to Dashboard' : 'Sign In to Save'}</span>
            </button>
          )}
        </div>
      </div>

      {saveError && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {saveError}
        </div>
      )}

      {/* Score + Chart.js Breakdown */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-6 lg:col-span-4">
          <div className="relative h-44 w-44">
            <Doughnut
              data={doughnutData}
              options={{
                responsive: true,
                maintainAspectRatio: true,
                plugins: { legend: { display: false }, tooltip: { enabled: true } },
              }}
            />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-4xl font-bold tabular-nums text-slate-950">
                {safeScore}
              </span>
              <span className="text-xs text-slate-500">out of 100</span>
            </div>
          </div>
          <p className={`mt-4 font-display text-base font-semibold ${scoreTier.textClass}`}>
            {scoreTier.label}
          </p>
          <p className="mt-1 text-center text-xs text-slate-500">
            {matchedSkills.length} matched · {partialSkills.length} partial ·{' '}
            {missingSkills.length} missing
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-8">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-slate-950">
                Transparent Score Breakdown
              </h2>
              <span className="font-mono text-xs text-slate-500">
                {safeBreakdown.formulaVersion}
              </span>
            </div>
            <div className="mt-4 h-48">
              <Bar
                data={barData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  indexAxis: 'y',
                  scales: {
                    x: { min: 0, max: 100, grid: { color: '#F1F5F9' } },
                    y: { grid: { display: false } },
                  },
                  plugins: { legend: { display: false } },
                }}
              />
            </div>
          </div>

          <div className="mt-4 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setShowFormula((p) => !p)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800"
            >
              {showFormula ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              <span>How this repeatable score is calculated</span>
            </button>
            {showFormula && (
              <div className="mt-2.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 space-y-1">
                <p className="font-mono">
                  Total Score = round(0.60 × {safeBreakdown.skillOverlapScore} + 0.20 ×{' '}
                  {safeBreakdown.completenessScore} + 0.20 ×{' '}
                  {safeBreakdown.experienceAlignmentScore}) = {safeScore}/100
                </p>
                <p className="text-slate-600">
                  Skill Overlap grants full credit (1.0) for matched skills and half credit (0.5) for adjacent partial matches; Section Structure checks Education, Experience, Projects, Skills, and quantified metrics; Domain Context measures job-description keyword alignment.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Skill Gap Comparison: Matched, Partially Matched, Missing */}
      <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-semibold text-slate-950">
              Matched Skills
            </h2>
            <span className="font-mono text-xs font-semibold text-emerald-700">
              {matchedSkills.length}
            </span>
          </div>
          {matchedSkills.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No direct required skill matches detected yet.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {matchedSkills.map((skill) => (
                <div
                  key={skill}
                  className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-sm text-emerald-950"
                >
                  <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="truncate">{skill}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-semibold text-slate-950">
              Partially Matched Skills
            </h2>
            <span className="font-mono text-xs font-semibold text-blue-700">
              {partialSkills.length}
            </span>
          </div>
          {partialSkills.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No adjacent partial skill transfers flagged for this role.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {partialSkills.map((skill) => (
                <div
                  key={skill}
                  className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50/50 px-3 py-2 text-sm text-blue-950"
                >
                  <GitMerge className="h-4 w-4 shrink-0 text-blue-700" />
                  <span>{skill}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-semibold text-slate-950">
              Missing Skills
            </h2>
            <span className="font-mono text-xs font-semibold text-amber-700">
              {missingSkills.length}
            </span>
          </div>
          {missingSkills.length === 0 ? (
            <p className="mt-4 text-sm text-emerald-700">
              All core skills identified in this job description were found in your resume.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {missingSkills.map((skill) => (
                <div
                  key={skill}
                  className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm text-amber-950"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span className="truncate">{skill}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Extracted Resume Info + Structured Summary */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-slate-950">
          Structured Resume Profile & Summary
        </h2>

        {analysis.extractedInfo && (
          <div className="mt-4 grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Candidate
              </p>
              <p className="mt-1 font-medium text-slate-900">
                {analysis.extractedInfo.fullName || 'Not specified'}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Email
              </p>
              <p className="mt-1 truncate text-slate-800">
                {analysis.extractedInfo.email || 'Not specified'}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Phone
              </p>
              <p className="mt-1 text-slate-800">
                {analysis.extractedInfo.phone || 'Not specified'}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                College & Degree
              </p>
              <p className="mt-1 text-slate-800">
                {analysis.extractedInfo.collegeAndDegree || 'Not specified'}
              </p>
            </div>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Education
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              {safeSummary.education}
            </p>
          </div>
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Experience & Internships
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              {safeSummary.experience}
            </p>
          </div>
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Projects
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              {safeSummary.projects}
            </p>
          </div>
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Skills Overview
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              {safeSummary.skillsSummary}
            </p>
          </div>
        </div>

        <div className="mt-6 border-t border-slate-100 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            All Extracted Skills ({extractedSkills.length})
          </h3>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {extractedSkills.map((sk) => (
              <span
                key={sk}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {sk}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* AI Feedback Section */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
          <h2 className="font-display text-lg font-semibold text-slate-950">
            AI Resume Analysis & Action Plan
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('recommendations')}
            className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            <span>Explore Career Recommendations</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-700">
          {safeFeedback.overallAssessment}
        </p>

        {/* Strengths & Weaknesses */}
        {(strengths.length > 0 || weaknesses.length > 0) && (
          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
              <h3 className="font-display text-sm font-semibold text-emerald-950">
                Key Strengths
              </h3>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-700">
                {strengths.map((item, i) => (
                  <li key={i} className="flex gap-2">
                    <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4">
              <h3 className="font-display text-sm font-semibold text-amber-950">
                Weaknesses & Gaps
              </h3>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-700">
                {weaknesses.map((item, i) => (
                  <li key={i} className="flex gap-2">
                    <AlertTriangle className="mt-1 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Wording & Bullet Improvements
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-700">
              {safeFeedback.wordingImprovements.map((item, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-xs text-blue-700 mt-0.5">0{i + 1}.</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Project Description Improvements
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-700">
              {(projectImprovements.length > 0
                ? projectImprovements
                : safeFeedback.sectionTips
              ).map((item, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-xs text-blue-700 mt-0.5">0{i + 1}.</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Relevant Technical Skills to Develop
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-700">
              {safeFeedback.skillsToDevelop.map((item, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-xs text-blue-700 mt-0.5">0{i + 1}.</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Formatting & Section Tips
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-700">
              {[...formattingSuggestions, ...safeFeedback.sectionTips]
                .slice(0, 6)
                .map((item, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="font-mono text-xs text-blue-700 mt-0.5">0{i + 1}.</span>
                    <span>{item}</span>
                  </li>
                ))}
            </ul>
          </div>
        </div>

        <div className="mt-6 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <span>
            Fairness & Guidance Note: This match score and AI feedback are study and career-planning aids, not a guarantee of hiring outcomes. Always verify edits for accuracy before updating your resume.
          </span>
        </div>
      </section>
    </div>
  );
}

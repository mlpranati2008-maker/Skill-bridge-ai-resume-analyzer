import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, FileText, Layers, LineChart, ShieldCheck } from 'lucide-react';
import { listPublicJobDescriptions } from '../services/firestoreService';
import { STARTER_JOB_TEMPLATES } from '../data/starterJobs';
import type { JobDescription, PageView } from '../types';
import { useAuth } from '../context/AuthContext';

interface HomePageProps {
  onNavigate: (page: PageView) => void;
  onSelectPresetJob: (job: {
    jobId?: string;
    title: string;
    description: string;
    requiredSkills: string[];
  }) => void;
}

export function HomePage({ onNavigate, onSelectPresetJob }: HomePageProps) {
  const { user } = useAuth();
  const [catalogJobs, setCatalogJobs] = useState<JobDescription[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  useEffect(() => {
    let active = true;
    listPublicJobDescriptions()
      .then((jobs) => {
        if (active) setCatalogJobs(jobs);
      })
      .catch(() => {
        // Fallback to starter preview templates if Firestore catalog has not been populated yet
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const previewRoles =
    catalogJobs.length > 0
      ? catalogJobs.slice(0, 4).map((j) => ({
          jobId: j.jobId,
          title: j.title,
          category: j.category,
          experienceLevel: j.experienceLevel,
          description: j.description,
          requiredSkills: j.requiredSkills,
        }))
      : STARTER_JOB_TEMPLATES.slice(0, 4);

  const workflowSteps = [
    {
      num: '01',
      title: 'Upload PDF Resume',
      detail: 'Submit text-based, multi-column, or scanned image PDFs up to 5 MB.',
    },
    {
      num: '02',
      title: 'Extract & Edit Info',
      detail: 'PDF.js & Tesseract OCR extract structured skills, education, and projects.',
    },
    {
      num: '03',
      title: 'Compare With Role',
      detail: 'Select a catalog job description or paste any target posting for comparison.',
    },
    {
      num: '04',
      title: 'Score & AI Feedback',
      detail: 'Compute a deterministic 0–100 score and generate wording improvements.',
    },
    {
      num: '05',
      title: 'Track Over Time',
      detail: 'Save analyses to your dashboard and monitor match gains across revisions.',
    },
  ];

  return (
    <div className="bg-slate-50">
      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
          <div className="grid grid-cols-1 items-stretch gap-12 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <p className="text-sm font-medium text-blue-700">
                AI Resume Analyzer & Career Recommendation System
              </p>
              <h1
                className="mt-3 font-display font-bold tracking-tight text-slate-950"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.35rem)', lineHeight: 1.1, textWrap: 'balance' }}
              >
                Measure how your resume aligns with real roles before you apply.
              </h1>
              <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
                Upload your PDF resume, extract technical and domain skills, compare them against
                structured job descriptions with a repeatable scoring formula, and plan targeted
                career growth with AI-assisted feedback.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-950 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <span>Analyze a Resume</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate(user ? 'dashboard' : 'auth')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  <span>{user ? 'Open Dashboard' : 'Sign In to Save Progress'}</span>
                </button>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span>Deterministic 60/20/20 Scoring</span>
                <span aria-hidden="true">·</span>
                <span>Server-Side PDF & AI Processing</span>
                <span aria-hidden="true">·</span>
                <span>Firebase Persistent History</span>
              </div>
            </div>

            {/* Right Column: Architectural Diagnostic Preview */}
            <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-950 p-6 text-slate-100">
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                  <span className="font-display text-sm font-semibold text-white">
                    Scoring Methodology
                  </span>
                  <span className="font-mono text-xs text-slate-400">Formula v1.3</span>
                </div>
                <div className="mt-5 space-y-4">
                  <div>
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-medium text-slate-200">01. Skill Overlap</span>
                      <span className="font-mono text-xs text-blue-400">60% weight</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Normalized alias matching between extracted resume skills and required job competencies.
                    </p>
                  </div>
                  <div className="border-t border-slate-800 pt-4">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-medium text-slate-200">02. Section Structure & Metrics</span>
                      <span className="font-mono text-xs text-blue-400">20% weight</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Verifies education, experience, projects, skills sections, and quantified impact statements.
                    </p>
                  </div>
                  <div className="border-t border-slate-800 pt-4">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-medium text-slate-200">03. Domain Context Alignment</span>
                      <span className="font-mono text-xs text-blue-400">20% weight</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Evaluates terminology density against the selected job description text.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-6 border-t border-slate-800 pt-4 text-xs leading-relaxed text-slate-400">
                Privacy notice: Resume text is processed only after explicit consent and never exposes AI API keys to the browser.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5-Step System Workflow */}
      <section className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-950">
                End-to-End Analysis Workflow
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                A transparent five-stage pipeline from PDF upload to saved improvement tracking.
              </p>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {workflowSteps.map((step) => (
              <div
                key={step.num}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
              >
                <div>
                  <span className="font-mono text-xs font-semibold text-blue-700">
                    {step.num}
                  </span>
                  <h3 className="mt-2 font-display text-base font-semibold text-slate-950">
                    {step.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {step.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Core Modules & Capabilities */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
          <h2 className="font-display text-2xl font-bold tracking-tight text-slate-950">
            Platform Modules
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
            Built for students and job seekers to audit skills objectively, sharpen resume phrasing, and explore aligned career tracks.
          </p>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6">
              <div className="flex items-center gap-3">
                <FileText className="h-5 w-5 text-blue-700" />
                <h3 className="font-display text-lg font-semibold text-slate-950">
                  PDF Extraction & Structured Summary
                </h3>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Validates uploaded PDF headers and size limits, extracts reading-order text across layouts with automatic OCR for scanned pages, and organizes 13 editable profile fields.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6">
              <div className="flex items-center gap-3">
                <Layers className="h-5 w-5 text-blue-700" />
                <h3 className="font-display text-lg font-semibold text-slate-950">
                  Skill Gap Audit & AI Wording Feedback
                </h3>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Separates matched competencies from missing role requirements, visualizes coverage with Chart.js graphs, and delivers concrete before-and-after bullet improvements.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6">
              <div className="flex items-center gap-3">
                <LineChart className="h-5 w-5 text-blue-700" />
                <h3 className="font-display text-lg font-semibold text-slate-950">
                  Career Suggestions & Progress Dashboard
                </h3>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Generates role recommendations tailored to your skills and interests with step-by-step learning paths, while tracking match score progress across saved revisions.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6">
              <div className="flex items-center gap-3">
                <ShieldCheck className="h-5 w-5 text-blue-700" />
                <h3 className="font-display text-lg font-semibold text-slate-950">
                  Privacy, Consent & Fair Guidance
                </h3>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Requires explicit consent before invoking external AI analysis, keeps credentials server-side, and frames scores transparently as practical study and application guidance.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quick-Start Target Roles from Catalog */}
      <section className="bg-slate-50">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-950">
                Benchmark Against Target Roles
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Select any role below to launch directly into resume comparison.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              <span>Paste custom job description</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {loadingCatalog ? (
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
                />
              ))}
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
              {previewRoles.map((job) => (
                <div
                  key={job.jobId}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-base font-semibold text-slate-950">
                        {job.title}
                      </h3>
                      <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                        {job.experienceLevel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{job.category}</p>
                    <p className="mt-3 line-clamp-2 text-sm text-slate-600">
                      {job.description}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700">
                      <span className="font-medium text-slate-500">Core skills:</span>
                      {job.requiredSkills.slice(0, 5).map((skill, idx) => (
                        <span key={skill} className="inline-flex items-center gap-1">
                          <Check className="h-3 w-3 text-blue-700" />
                          <span>{skill}</span>
                          {idx < Math.min(job.requiredSkills.length, 5) - 1 && (
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectPresetJob({
                          jobId: job.jobId,
                          title: job.title,
                          description: job.description,
                          requiredSkills: job.requiredSkills,
                        });
                        onNavigate('upload');
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800"
                    >
                      <span>Compare Resume to This Role</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

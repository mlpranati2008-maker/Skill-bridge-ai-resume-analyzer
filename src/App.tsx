import React, { useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { HomePage } from './components/HomePage';
import { AuthPage } from './components/AuthPage';
import { UploadAnalyzePage } from './components/UploadAnalyzePage';
import { AnalysisResultsPage } from './components/AnalysisResultsPage';
import { RecommendationsPage } from './components/RecommendationsPage';
import { DashboardPage } from './components/DashboardPage';
import { AdminDashboardPage } from './components/AdminDashboardPage';
import type { AnalysisRecord, PageView } from './types';

function AppShell() {
  const [currentPage, setCurrentPage] = useState<PageView>('home');
  const [activeAnalysis, setActiveAnalysis] = useState<AnalysisRecord | null>(null);
  const [analysisSavedToDb, setAnalysisSavedToDb] = useState(false);
  const [presetJob, setPresetJob] = useState<{
    jobId?: string;
    title: string;
    description: string;
    requiredSkills: string[];
  } | null>(null);

  const navigate = (page: PageView) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar currentPage={currentPage} onNavigate={navigate} />

      <main className="flex-1">
        {currentPage === 'home' && (
          <HomePage
            onNavigate={navigate}
            onSelectPresetJob={(job) => {
              setPresetJob(job);
            }}
          />
        )}

        {currentPage === 'auth' && <AuthPage onNavigate={navigate} />}

        {currentPage === 'upload' && (
          <UploadAnalyzePage
            presetJob={presetJob}
            onNavigate={navigate}
            onAnalysisComplete={(analysis, saved) => {
              setActiveAnalysis(analysis);
              setAnalysisSavedToDb(saved);
              navigate('results');
            }}
          />
        )}

        {currentPage === 'results' && (
          <AnalysisResultsPage
            analysis={activeAnalysis}
            savedToDb={analysisSavedToDb}
            onSavedSuccess={(savedRecord) => {
              setActiveAnalysis(savedRecord);
              setAnalysisSavedToDb(true);
            }}
            onNavigate={navigate}
          />
        )}

        {currentPage === 'recommendations' && (
          <RecommendationsPage
            activeAnalysis={activeAnalysis}
            onNavigate={navigate}
          />
        )}

        {currentPage === 'dashboard' && (
          <DashboardPage
            onNavigate={navigate}
            onOpenAnalysis={(analysis) => {
              setActiveAnalysis(analysis);
              setAnalysisSavedToDb(true);
              navigate('results');
            }}
          />
        )}

        {currentPage === 'admin' && <AdminDashboardPage />}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display font-semibold text-slate-800">SkillBridge</span>
            <span aria-hidden="true">·</span>
            <span>AI Resume Analyzer & Career Recommendation System</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="cursor-pointer hover:text-slate-900"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => navigate('upload')}
              className="cursor-pointer hover:text-slate-900"
            >
              Analyze Resume
            </button>
            <button
              type="button"
              onClick={() => navigate('recommendations')}
              className="cursor-pointer hover:text-slate-900"
            >
              Career Paths
            </button>
            <button
              type="button"
              onClick={() => navigate('dashboard')}
              className="cursor-pointer hover:text-slate-900"
            >
              Dashboard
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

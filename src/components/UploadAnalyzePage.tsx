import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  RefreshCw,
  ScanText,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  listPublicJobDescriptions,
  saveAnalysisWithRecommendations,
} from '../services/firestoreService';
import { STARTER_JOB_TEMPLATES } from '../data/starterJobs';
import { useAuth } from '../context/AuthContext';
import type {
  AnalysisRecord,
  ExtractedResumeInfo,
  ExtractionMethod,
  JobDescription,
  PageView,
} from '../types';

interface UploadAnalyzePageProps {
  presetJob: {
    jobId?: string;
    title: string;
    description: string;
    requiredSkills: string[];
  } | null;
  onAnalysisComplete: (analysis: AnalysisRecord, savedToDb: boolean) => void;
  onNavigate: (page: PageView) => void;
}

const EMPTY_RESUME_INFO: ExtractedResumeInfo = {
  fullName: '',
  email: '',
  phone: '',
  education: '',
  collegeAndDegree: '',
  technicalSkills: [],
  programmingLanguages: [],
  projects: '',
  internships: '',
  workExperience: '',
  certifications: '',
  achievements: '',
  interests: '',
};

type UploadStage = 'idle' | 'uploading' | 'parsing' | 'ocr' | 'ready';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function uploadPdfViaXhr(
  url: string,
  file: File,
  onUploadProgress: (percent: number) => void,
  onUploadComplete: () => void
): Promise<{ status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.responseType = 'text';

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onUploadProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.upload.onload = () => {
      onUploadProgress(100);
      onUploadComplete();
    };

    xhr.onload = () => {
      try {
        const parsed = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : {};
        resolve({ status: xhr.status, data: parsed });
      } catch {
        reject(new Error('The server returned an unreadable response while processing your PDF.'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network connection was interrupted while uploading your PDF. Please check your internet connection and try again.'));
    };

    xhr.ontimeout = () => {
      reject(new Error('The PDF processing request timed out. Please try a smaller or clearer PDF file.'));
    };

    xhr.timeout = 90000;

    const formData = new FormData();
    formData.append('resume', file);
    xhr.send(formData);
  });
}

export function UploadAnalyzePage({
  presetJob,
  onAnalysisComplete,
  onNavigate,
}: UploadAnalyzePageProps) {
  const { user, profile, isVerified } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [catalogJobs, setCatalogJobs] = useState<JobDescription[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);

  const [resumeFilename, setResumeFilename] = useState('');
  const [resumeFileSize, setResumeFileSize] = useState<number | null>(null);
  const [resumeText, setResumeText] = useState('');
  const [extractionMethod, setExtractionMethod] = useState<ExtractionMethod>('pasted');
  const [extractedInfo, setExtractedInfo] = useState<ExtractedResumeInfo>(EMPTY_RESUME_INFO);
  const [techSkillsText, setTechSkillsText] = useState('');
  const [langsText, setLangsText] = useState('');
  const [showStructuredEditor, setShowStructuredEditor] = useState(true);

  const [pdfMeta, setPdfMeta] = useState<{
    pageCount: number;
    characterCount: number;
    ocrPages: number[];
  } | null>(null);

  const [uploadStage, setUploadStage] = useState<UploadStage>('idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [stageMessage, setStageMessage] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [jobMode, setJobMode] = useState<'catalog' | 'custom'>(
    presetJob && !presetJob.jobId ? 'custom' : 'catalog'
  );
  const [selectedJobId, setSelectedJobId] = useState(presetJob?.jobId || '');
  const [customTitle, setCustomTitle] = useState(presetJob?.title || '');
  const [customDescription, setCustomDescription] = useState(presetJob?.description || '');
  const [customSkillsInput, setCustomSkillsInput] = useState(
    presetJob?.requiredSkills?.join(', ') || ''
  );

  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [workflowStep, setWorkflowStep] = useState<number>(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pdfSuccessMsg, setPdfSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    listPublicJobDescriptions()
      .then((jobs) => {
        if (!mounted) return;
        setCatalogJobs(jobs);
        if (!presetJob && jobs.length > 0) {
          setSelectedJobId(jobs[0].jobId);
        }
      })
      .catch(() => {
        // Starter templates remain available if Firestore catalog is empty
      })
      .finally(() => {
        if (mounted) setLoadingJobs(false);
      });
    return () => {
      mounted = false;
    };
  }, [presetJob]);

  const availableRoles =
    catalogJobs.length > 0
      ? catalogJobs
      : STARTER_JOB_TEMPLATES.map((t) => ({
          ...t,
          isPublic: true,
          createdBy: 'system',
        }));

  useEffect(() => {
    if (presetJob?.jobId) {
      setJobMode('catalog');
      setSelectedJobId(presetJob.jobId);
    } else if (!selectedJobId && availableRoles.length > 0) {
      setSelectedJobId(availableRoles[0].jobId);
    }
  }, [presetJob, availableRoles.length]);

  const activeCatalogRole =
    availableRoles.find((j) => j.jobId === selectedJobId) || availableRoles[0];

  const applyExtractedSuccess = (
    data: Record<string, unknown>,
    fallbackFile: File
  ) => {
    const filename = String(data.filename || fallbackFile.name);
    const fileSize = Number(data.fileSize || fallbackFile.size);
    const pageCount = Number(data.pageCount || 1);
    const extractedText = String(data.extractedText || '');
    const characterCount = Number(data.characterCount || extractedText.length);
    const method = (data.extractionMethod as ExtractionMethod) || 'text';
    const ocrPages = Array.isArray(data.ocrPages) ? (data.ocrPages as number[]) : [];
    const info = (data.structuredInfo as ExtractedResumeInfo) || EMPTY_RESUME_INFO;

    setResumeFilename(filename);
    setResumeFileSize(fileSize);
    setResumeText(extractedText);
    setExtractionMethod(method);
    setExtractedInfo(info);
    setTechSkillsText((info.technicalSkills || []).join(', '));
    setLangsText((info.programmingLanguages || []).join(', '));
    setShowStructuredEditor(true);
    setPdfMeta({ pageCount, characterCount, ocrPages });

    const methodLabel =
      method === 'ocr'
        ? `via OCR across ${ocrPages.length} scanned page(s)`
        : method === 'hybrid'
        ? `across ${pageCount} page(s) (${ocrPages.length} page(s) via OCR)`
        : `across ${pageCount} page(s)`;

    setPdfSuccessMsg(
      `Extracted ${characterCount.toLocaleString()} characters ${methodLabel} from ${filename}. Review or edit the extracted fields below before analysis.`
    );
    setUploadStage('ready');
    setWorkflowStep(3);
  };

  const handleRemoveFile = () => {
    setResumeFilename('');
    setResumeFileSize(null);
    setResumeText('');
    setExtractionMethod('pasted');
    setExtractedInfo(EMPTY_RESUME_INFO);
    setTechSkillsText('');
    setLangsText('');
    setPdfMeta(null);
    setPdfSuccessMsg(null);
    setErrorMsg(null);
    setUploadStage('idle');
    setUploadProgress(0);
    setStageMessage('');
    setWorkflowStep(1);
  };

  const handleFileUpload = async (file: File) => {
    setErrorMsg(null);
    setPdfSuccessMsg(null);

    const lowerName = file.name.toLowerCase();
    const isPdf =
      lowerName.endsWith('.pdf') ||
      file.type === 'application/pdf' ||
      file.type === 'application/x-pdf';
    if (!isPdf) {
      setErrorMsg(
        'Unsupported file format. Please choose a PDF (.pdf) resume file instead.'
      );
      return;
    }

    if (file.size === 0) {
      setErrorMsg(
        'This PDF file is empty (0 bytes). Please choose a valid resume PDF.'
      );
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg(
        `This file is ${formatFileSize(file.size)}, which exceeds the 5 MB upload limit. Please compress your PDF and try again.`
      );
      return;
    }

    setResumeFilename(file.name);
    setResumeFileSize(file.size);
    setUploadStage('uploading');
    setUploadProgress(0);
    setStageMessage(`Uploading ${file.name} (${formatFileSize(file.size)})...`);
    setWorkflowStep(2);

    try {
      // Phase 1: Fast text extraction + scanned-page detection
      const phase1 = await uploadPdfViaXhr(
        '/api/extract-pdf?phase=text',
        file,
        (pct) => setUploadProgress(pct),
        () => {
          setUploadStage('parsing');
          setStageMessage('PDF Processing: Reading page layout and extracting selectable text...');
        }
      );

      if (phase1.status === 202 && phase1.data.status === 'NEEDS_OCR') {
        const scannedCount = Array.isArray(phase1.data.scannedPages)
          ? phase1.data.scannedPages.length
          : 1;
        const totalPages = Number(phase1.data.pageCount || 1);

        setUploadStage('ocr');
        setStageMessage(
          `OCR Processing: Detected scanned/image content on ${scannedCount} of ${totalPages} page(s). Converting pages and recognizing text...`
        );

        const phase2 = await uploadPdfViaXhr(
          '/api/extract-pdf',
          file,
          () => {},
          () => {
            setStageMessage(
              `OCR Processing: Running optical character recognition on ${scannedCount} page(s)...`
            );
          }
        );

        if (phase2.status < 200 || phase2.status >= 300) {
          setErrorMsg(
            String(
              phase2.data.error ||
                'OCR could not extract readable text from this scanned PDF. Please upload a clearer scan or paste your resume text below.'
            )
          );
          setUploadStage('idle');
          setWorkflowStep(1);
          return;
        }

        applyExtractedSuccess(phase2.data, file);
        return;
      }

      if (phase1.status < 200 || phase1.status >= 300) {
        setErrorMsg(
          String(
            phase1.data.error ||
              'We could not extract text from this PDF. Please verify the file is valid and try again.'
          )
        );
        setUploadStage('idle');
        setWorkflowStep(1);
        return;
      }

      applyExtractedSuccess(phase1.data, file);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Network error while uploading your PDF. Please check your connection and try again.'
      );
      setUploadStage('idle');
      setWorkflowStep(1);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      void handleFileUpload(droppedFile);
    }
  };

  const handleRunAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (resumeText.trim().length < 30) {
      setErrorMsg(
        'Please upload a PDF resume or enter at least 30 characters of resume text before running analysis.'
      );
      return;
    }

    const targetTitle = jobMode === 'catalog' ? activeCatalogRole.title : customTitle.trim();
    const targetDesc =
      jobMode === 'catalog' ? activeCatalogRole.description : customDescription.trim();
    const targetSkills =
      jobMode === 'catalog'
        ? activeCatalogRole.requiredSkills
        : customSkillsInput
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

    if (targetTitle.length < 2) {
      setErrorMsg('Please enter a target job title (at least 2 characters).');
      return;
    }

    if (targetDesc.length < 20) {
      setErrorMsg('Please provide a job description with at least 20 characters.');
      return;
    }

    if (!consentConfirmed) {
      setErrorMsg('Please confirm the privacy consent checkbox before running AI analysis.');
      return;
    }

    const parsedTechSkills = techSkillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);
    const parsedLangs = langsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);

    const editedStructuredInfo: ExtractedResumeInfo = {
      ...extractedInfo,
      technicalSkills: parsedTechSkills,
      programmingLanguages: parsedLangs,
    };

    setAnalyzing(true);
    setWorkflowStep(4);

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeText: resumeText.trim(),
          resumeFilename: resumeFilename || 'pasted_resume.txt',
          extractionMethod,
          extractedInfo: editedStructuredInfo,
          jobTitle: targetTitle,
          jobDescriptionText: targetDesc,
          requiredSkills: targetSkills,
          targetInterests: profile?.targetInterests || [],
          consentConfirmed: true,
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        setErrorMsg(
          payload.error || 'Analysis could not be completed right now. Please try again.'
        );
        setWorkflowStep(3);
        return;
      }

      setWorkflowStep(5);
      const draft: Omit<AnalysisRecord, 'analysisId' | 'userId' | 'createdAt' | 'updatedAt'> = {
        resumeFilename: payload.resumeFilename,
        resumeFileSize: resumeFileSize ?? undefined,
        resumePageCount: pdfMeta?.pageCount,
        resumeText: payload.resumeText,
        extractionMethod: payload.extractionMethod || extractionMethod,
        extractedInfo: payload.extractedInfo || editedStructuredInfo,
        jobId: jobMode === 'catalog' ? activeCatalogRole.jobId : undefined,
        jobTitle: payload.jobTitle,
        jobDescriptionText: payload.jobDescriptionText,
        score: payload.score,
        scoreBreakdown: payload.scoreBreakdown,
        matchedSkills: payload.matchedSkills,
        partiallyMatchedSkills: payload.partiallyMatchedSkills || [],
        missingSkills: payload.missingSkills,
        extractedSkills: payload.extractedSkills,
        targetRequiredSkills: payload.targetRequiredSkills,
        summary: payload.summary,
        aiFeedback: payload.aiFeedback,
        careerRecommendations: payload.careerRecommendations,
        consentConfirmed: true,
      };

      if (user && isVerified) {
        try {
          const { analysis } = await saveAnalysisWithRecommendations(
            user.uid,
            draft,
            profile?.targetInterests || []
          );
          onAnalysisComplete(
            { ...analysis, careerRecommendations: draft.careerRecommendations },
            true
          );
        } catch (saveErr) {
          console.warn('Analysis displayed in preview mode (MongoDB save pending):', saveErr instanceof Error ? saveErr.message : saveErr);
          onAnalysisComplete(
            {
              ...draft,
              analysisId: `draft_${Date.now()}`,
              userId: user.uid,
            },
            false
          );
        }
      } else {
        onAnalysisComplete(
          {
            ...draft,
            analysisId: `draft_${Date.now()}`,
            userId: user?.uid || 'guest',
          },
          false
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : 'Network error while running AI analysis. Please check your internet connection and try again.'
      );
      setWorkflowStep(3);
    } finally {
      setAnalyzing(false);
    }
  };

  const isBusyExtracting =
    uploadStage === 'uploading' || uploadStage === 'parsing' || uploadStage === 'ocr';

  const steps = [
    { num: 1, label: 'Upload PDF' },
    { num: 2, label: 'Text / OCR Extract' },
    { num: 3, label: 'Edit & Target Role' },
    { num: 4, label: 'Score & AI Review' },
    { num: 5, label: 'Results' },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Resume Upload & Job Matching
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Upload a text-based or scanned PDF resume, review extracted profile details, and benchmark against any job description.
          </p>
        </div>
        {!user && (
          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="cursor-pointer text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            Sign in to auto-save results →
          </button>
        )}
      </div>

      {/* 5-Step Progress Strip */}
      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {steps.map((s) => {
          const done = workflowStep > s.num;
          const active = workflowStep === s.num;
          return (
            <div
              key={s.num}
              className={`rounded-lg border px-3 py-2.5 text-xs ${
                active
                  ? 'border-blue-600 bg-blue-50/70 text-blue-950 font-semibold'
                  : done
                  ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900 font-medium'
                  : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              <span className="font-mono mr-1.5">0{s.num}.</span>
              <span>{s.label}</span>
            </div>
          );
        })}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-6 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <div className="flex-1">
            <p className="font-semibold">Action needed</p>
            <p className="mt-0.5 leading-relaxed">{errorMsg}</p>
          </div>
        </div>
      )}

      <form onSubmit={handleRunAnalysis} className="mt-8 space-y-8">
        {/* Step 1 & 2: Advanced PDF Upload + OCR + Structured Resume Info */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-950">
                1. Resume PDF Upload & Extraction
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Supports multi-page, multi-column, and scanned image PDFs up to 5 MB with automatic OCR.
              </p>
            </div>
            {pdfMeta && (
              <div className="text-xs font-mono text-slate-600 whitespace-nowrap shrink-0">
                {pdfMeta.pageCount} pg · {pdfMeta.characterCount.toLocaleString()} chars ·{' '}
                {extractionMethod === 'ocr'
                  ? 'OCR Scanned'
                  : extractionMethod === 'hybrid'
                  ? 'Text + OCR'
                  : 'Text PDF'}
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload(f);
              e.target.value = '';
            }}
          />

          {/* Dropzone or Active File Card */}
          {!resumeFilename || isBusyExtracting ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`mt-5 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
                dragActive
                  ? 'border-blue-600 bg-blue-50/50'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
              }`}
            >
              {isBusyExtracting ? (
                <div className="w-full max-w-md space-y-3">
                  <div className="flex items-center justify-center gap-2 text-slate-800">
                    {uploadStage === 'ocr' ? (
                      <ScanText className="h-6 w-6 animate-pulse text-blue-700" />
                    ) : (
                      <Loader2 className="h-6 w-6 animate-spin text-blue-700" />
                    )}
                    <span className="text-sm font-semibold">
                      {uploadStage === 'uploading'
                        ? `Uploading (${uploadProgress}%)`
                        : uploadStage === 'ocr'
                        ? 'Scanning Pages with OCR...'
                        : 'Extracting PDF Text...'}
                    </span>
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full transition-all duration-300 ${
                        uploadStage === 'ocr' ? 'bg-blue-700 animate-pulse w-full' : 'bg-blue-700'
                      }`}
                      style={
                        uploadStage === 'uploading'
                          ? { width: `${uploadProgress}%` }
                          : { width: '100%' }
                      }
                    />
                  </div>

                  <p className="text-xs text-slate-600">{stageMessage}</p>
                </div>
              ) : (
                <>
                  <Upload className="h-7 w-7 text-slate-400" />
                  <p className="mt-3 text-sm font-medium text-slate-900">
                    Drag and drop your PDF resume here, or{' '}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="cursor-pointer font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800"
                    >
                      browse on this device
                    </button>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500">
                    Works on phones, tablets, and desktops · Text-based & scanned image PDFs · Max 5 MB
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="mt-5 flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3 min-w-0">
                <FileText className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-950">
                    {resumeFilename}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 font-mono">
                    {resumeFileSize !== null ? formatFileSize(resumeFileSize) : 'Text input'}
                    {pdfMeta ? ` · ${pdfMeta.pageCount} page(s)` : ''}
                    {pdfMeta && pdfMeta.ocrPages.length > 0
                      ? ` · OCR pages: ${pdfMeta.ocrPages.join(', ')}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Replace PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleRemoveFile}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          )}

          {pdfSuccessMsg && (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{pdfSuccessMsg}</span>
            </div>
          )}

          {/* Extracted Resume Text */}
          <div className="mt-5">
            <div className="flex items-center justify-between">
              <label htmlFor="resume-text" className="block text-sm font-medium text-slate-800">
                Extracted Resume Text (Editable)
              </label>
              {resumeText && (
                <button
                  type="button"
                  onClick={handleRemoveFile}
                  className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Clear all
                </button>
              )}
            </div>
            <textarea
              id="resume-text"
              rows={7}
              value={resumeText}
              onChange={(e) => {
                setResumeText(e.target.value);
                if (!resumeFilename) {
                  setResumeFilename('pasted_resume.txt');
                  setExtractionMethod('pasted');
                }
              }}
              placeholder="Extracted text from your PDF (including OCR on scanned pages) appears here. You can also paste or edit resume text directly..."
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {/* Editable Structured Resume Information (13 fields, never invented) */}
          {(resumeText.trim().length > 0 || resumeFilename) && (
            <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-950">
                    Extracted Resume Information (Review & Edit Before Analysis)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Only details found in your document are populated; missing sections remain blank for optional editing.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowStructuredEditor((p) => !p)}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 shrink-0"
                >
                  <span>{showStructuredEditor ? 'Hide Fields' : 'Edit Fields'}</span>
                  {showStructuredEditor ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              </div>

              {showStructuredEditor && (
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Full Name</label>
                    <input
                      type="text"
                      value={extractedInfo.fullName}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, fullName: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">Email Address</label>
                    <input
                      type="text"
                      value={extractedInfo.email}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, email: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">Phone Number</label>
                    <input
                      type="text"
                      value={extractedInfo.phone}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, phone: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      College & Degree
                    </label>
                    <input
                      type="text"
                      value={extractedInfo.collegeAndDegree}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, collegeAndDegree: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Programming Languages (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={langsText}
                      onChange={(e) => setLangsText(e.target.value)}
                      placeholder="e.g., Python, TypeScript, SQL"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Technical Skills & Tools (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={techSkillsText}
                      onChange={(e) => setTechSkillsText(e.target.value)}
                      placeholder="e.g., React, Node.js, Firebase, Docker"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">Education</label>
                    <textarea
                      rows={2}
                      value={extractedInfo.education}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, education: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">Projects</label>
                    <textarea
                      rows={3}
                      value={extractedInfo.projects}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, projects: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">Internships</label>
                    <textarea
                      rows={3}
                      value={extractedInfo.internships}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, internships: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Work Experience
                    </label>
                    <textarea
                      rows={3}
                      value={extractedInfo.workExperience}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, workExperience: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Certifications
                    </label>
                    <textarea
                      rows={3}
                      value={extractedInfo.certifications}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, certifications: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Achievements
                    </label>
                    <textarea
                      rows={2}
                      value={extractedInfo.achievements}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, achievements: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">Interests</label>
                    <textarea
                      rows={2}
                      value={extractedInfo.interests}
                      onChange={(e) =>
                        setExtractedInfo((prev) => ({ ...prev, interests: e.target.value }))
                      }
                      placeholder="Not detected"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Step 3: Target Job Description */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-950">
                2. Target Job Description
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Choose a curated role from the catalog or paste a custom job description.
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-slate-100 p-1 shrink-0">
              <button
                type="button"
                onClick={() => setJobMode('catalog')}
                className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  jobMode === 'catalog'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Role Catalog
              </button>
              <button
                type="button"
                onClick={() => setJobMode('custom')}
                className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  jobMode === 'custom'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Custom Description
              </button>
            </div>
          </div>

          {jobMode === 'catalog' ? (
            <div className="mt-5 space-y-4">
              {loadingJobs ? (
                <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
              ) : (
                <div>
                  <label htmlFor="catalog-select" className="block text-sm font-medium text-slate-800">
                    Select Target Role
                  </label>
                  <select
                    id="catalog-select"
                    value={activeCatalogRole?.jobId || ''}
                    onChange={(e) => setSelectedJobId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    {availableRoles.map((role) => (
                      <option key={role.jobId} value={role.jobId}>
                        {role.title} — {role.experienceLevel} ({role.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeCatalogRole && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-slate-950">
                      {activeCatalogRole.title}
                    </span>
                    <span className="text-xs text-slate-500">
                      {activeCatalogRole.category} · {activeCatalogRole.experienceLevel}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700">
                    {activeCatalogRole.description}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-500">Required skills:</span>
                    {activeCatalogRole.requiredSkills.map((sk) => (
                      <span
                        key={sk}
                        className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700"
                      >
                        {sk}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="custom-title" className="block text-sm font-medium text-slate-800">
                  Target Job Title
                </label>
                <input
                  id="custom-title"
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="e.g., Backend Node.js Engineer"
                  maxLength={150}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <div>
                <label htmlFor="custom-skills" className="block text-sm font-medium text-slate-800">
                  Key Required Skills (optional, comma-separated)
                </label>
                <input
                  id="custom-skills"
                  type="text"
                  value={customSkillsInput}
                  onChange={(e) => setCustomSkillsInput(e.target.value)}
                  placeholder="e.g., TypeScript, React, Node.js, PostgreSQL, Docker"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <div>
                <label htmlFor="custom-desc" className="block text-sm font-medium text-slate-800">
                  Job Description Text
                </label>
                <textarea
                  id="custom-desc"
                  rows={5}
                  value={customDescription}
                  onChange={(e) => setCustomDescription(e.target.value)}
                  placeholder="Paste responsibilities, qualifications, and technical stack requirements..."
                  maxLength={9500}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            </div>
          )}
        </section>

        {/* Step 4: Consent & Submit */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
            <div className="flex-1">
              <h2 className="font-display text-base font-semibold text-slate-950">
                3. Privacy Consent & Guidance Disclosure
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                PDF parsing and OCR run securely on our backend without keeping uploaded PDF files on disk. Only after you check consent below is your resume text sent securely to our AI service for analysis and career guidance.
              </p>
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <input
                  type="checkbox"
                  checked={consentConfirmed}
                  onChange={(e) => setConsentConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="text-sm text-slate-800">
                  I consent to sending my extracted resume text to the backend AI service for skill matching and personalized feedback, and I understand the results are advisory guidance.
                </span>
              </label>
            </div>
          </div>

          <div className="mt-6 flex flex-col items-start justify-between gap-4 border-t border-slate-100 pt-5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <FileText className="h-4 w-4 shrink-0" />
              <span>
                {user && isVerified
                  ? 'Results will be saved automatically to your private Dashboard.'
                  : user && !isVerified
                  ? 'Verify your email on the Sign In page to save analyses to your Dashboard.'
                  : 'Running as guest — you can view full results and sign in afterward.'}
              </span>
            </div>

            <button
              type="submit"
              disabled={analyzing || isBusyExtracting}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-950 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analyzing Resume & Generating Feedback...</span>
                </>
              ) : (
                <>
                  <span>Calculate Match & Get AI Feedback</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </section>
      </form>
    </div>
  );
}

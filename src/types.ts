export type PageView =
  | 'home'
  | 'auth'
  | 'upload'
  | 'results'
  | 'recommendations'
  | 'dashboard'
  | 'admin';

export type ExperienceLevel =
  | 'Internship / Entry'
  | 'Junior (0-2 yrs)'
  | 'Mid-Level (2-5 yrs)'
  | 'Senior (5+ yrs)';

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  targetInterests: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JobDescription {
  jobId: string;
  title: string;
  category: string;
  experienceLevel: ExperienceLevel;
  description: string;
  requiredSkills: string[];
  preferredSkills?: string[];
  isPublic: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ExtractionMethod = 'text' | 'ocr' | 'hybrid' | 'pasted';

export interface ExtractedResumeInfo {
  fullName: string;
  email: string;
  phone: string;
  education: string;
  collegeAndDegree: string;
  technicalSkills: string[];
  programmingLanguages: string[];
  projects: string;
  internships: string;
  workExperience: string;
  certifications: string;
  achievements: string;
  interests: string;
}

export interface ScoreBreakdown {
  skillOverlapScore: number;
  completenessScore: number;
  experienceAlignmentScore: number;
  formulaVersion: string;
}

export interface ResumeSummary {
  education: string;
  experience: string;
  projects: string;
  skillsSummary: string;
}

export interface AiFeedback {
  overallAssessment: string;
  strengths?: string[];
  weaknesses?: string[];
  wordingImprovements: string[];
  projectImprovements?: string[];
  formattingSuggestions?: string[];
  skillsToDevelop: string[];
  sectionTips: string[];
}

export interface CareerRecommendationDraft {
  roleTitle: string;
  matchFit: number;
  rationale: string;
  requiredSkills?: string[];
  missingSkills?: string[];
  technologiesToLearn?: string[];
  learningPath: string[];
  suggestedProjects?: string[];
}

export interface ResumeRecord {
  resumeId: string;
  userId: string;
  filename: string;
  fileSize?: number;
  pageCount?: number;
  characterCount: number;
  extractionMethod: ExtractionMethod;
  extractedText: string;
  extractedInfo?: ExtractedResumeInfo;
  consentConfirmed: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AnalysisRecord {
  analysisId: string;
  resumeId?: string;
  userId: string;
  resumeFilename: string;
  resumeFileSize?: number;
  resumePageCount?: number;
  resumeText: string;
  extractionMethod?: ExtractionMethod;
  extractedInfo?: ExtractedResumeInfo;
  jobId?: string;
  jobTitle: string;
  jobDescriptionText: string;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  matchedSkills: string[];
  partiallyMatchedSkills?: string[];
  missingSkills: string[];
  extractedSkills: string[];
  summary: ResumeSummary;
  aiFeedback: AiFeedback;
  consentConfirmed: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  // Local transient drafts returned from /api/analyze before/during save
  targetRequiredSkills?: string[];
  careerRecommendations?: CareerRecommendationDraft[];
}

export interface SavedRecommendation {
  recommendationId: string;
  analysisId: string;
  userId: string;
  roleTitle: string;
  matchFit: number;
  rationale: string;
  requiredSkills?: string[];
  missingSkills?: string[];
  technologiesToLearn?: string[];
  learningPath: string[];
  suggestedProjects?: string[];
  interests?: string[];
  saved: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

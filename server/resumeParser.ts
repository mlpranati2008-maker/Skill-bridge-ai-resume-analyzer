import { extractSkillsFromText, SKILL_TAXONOMY } from './scoring.ts';

export interface StructuredResumeInfo {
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

const SECTION_PATTERNS: { key: keyof StructuredResumeInfo | 'summary' | 'skills'; regex: RegExp }[] = [
  { key: 'summary', regex: /^(career\s+objective|objective|professional\s+summary|summary|profile|about\s+me)\s*:?$/i },
  { key: 'education', regex: /^(education|academic\s+background|academic\s+qualifications|qualifications)\s*:?$/i },
  { key: 'skills', regex: /^(technical\s+skills|skills|core\s+competencies|technologies|skills\s*&\s*tools)\s*:?$/i },
  { key: 'projects', regex: /^(projects|academic\s+projects|personal\s+projects|key\s+projects)\s*:?$/i },
  { key: 'internships', regex: /^(internships|internship\s+experience|industrial\s+training)\s*:?$/i },
  { key: 'workExperience', regex: /^(work\s+experience|experience|professional\s+experience|employment\s+history)\s*:?$/i },
  { key: 'certifications', regex: /^(certifications|certificates|licenses\s*&\s*certifications|courses)\s*:?$/i },
  { key: 'achievements', regex: /^(achievements|awards|honors|accomplishments|awards\s*&\s*achievements)\s*:?$/i },
  { key: 'interests', regex: /^(interests|hobbies|areas\s+of\s+interest|extracurricular\s+activities)\s*:?$/i },
];

const LANGUAGE_NAMES = new Set(
  SKILL_TAXONOMY.filter((s) => s.kind === 'language').map((s) => s.canonical)
);

function cleanBlock(lines: string[], maxLen: number): string {
  return lines
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, maxLen)
    .trim();
}

export function parseStructuredResumeInfo(rawText: string): StructuredResumeInfo {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Email & Phone (strictly regex-extracted, never invented)
  const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0].slice(0, 200) : '';

  const phoneMatch = rawText.match(
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{10}\b|\+?\d{1,3}[\s.-]?\d{4,5}[\s.-]?\d{5})/
  );
  const phone = phoneMatch ? phoneMatch[0].trim().slice(0, 60) : '';

  // 2. Full Name: top lines that look like a person's name (no email, phone, url, or section word)
  let fullName = '';
  const nonNameWords = /^(resume|curriculum\s+vitae|cv|page\s+\d+|contact|email|phone|linkedin|github|portfolio|objective|summary|education|skills|experience|projects)$/i;
  for (const line of lines.slice(0, 6)) {
    const cleaned = line.replace(/[|•·]/g, ' ').trim();
    if (!cleaned || cleaned.length < 3 || cleaned.length > 60) continue;
    if (cleaned.includes('@') || /https?:\/\/|www\.|github\.com|linkedin\.com/i.test(cleaned)) continue;
    if (/\d{4,}/.test(cleaned)) continue;
    if (nonNameWords.test(cleaned)) continue;
    const words = cleaned.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-Za-z.'-]+$/.test(w))) {
      fullName = cleaned;
      break;
    }
  }

  // 3. Split lines into detected sections
  const sections: Record<string, string[]> = {};
  let currentSection = 'header';
  sections[currentSection] = [];

  for (const line of lines) {
    const normalizedHeader = line.replace(/[:\-–—_]+$/, '').trim();
    const matchedSection = SECTION_PATTERNS.find((p) => p.regex.test(normalizedHeader));
    if (matchedSection && line.length <= 55) {
      currentSection = matchedSection.key;
      if (!sections[currentSection]) sections[currentSection] = [];
      continue;
    }
    if (!sections[currentSection]) sections[currentSection] = [];
    sections[currentSection].push(line);
  }

  const education = cleanBlock(sections.education || [], 1800);
  const projects = cleanBlock(sections.projects || [], 2800);
  const internshipsLines = [...(sections.internships || [])];
  const workLines: string[] = [];

  for (const line of sections.workExperience || []) {
    if (/\bintern\b|\binternship\b/i.test(line) && internshipsLines.length === 0) {
      internshipsLines.push(line);
    } else {
      workLines.push(line);
    }
  }

  const internships = cleanBlock(internshipsLines, 2200);
  const workExperience = cleanBlock(workLines, 2800);
  const certifications = cleanBlock(sections.certifications || [], 1800);
  const achievements = cleanBlock(sections.achievements || [], 1800);
  const interests = cleanBlock(sections.interests || [], 900);

  // 4. College & Degree detection from Education block (or overall text if no Education heading)
  let collegeAndDegree = '';
  const eduSearchLines = (sections.education && sections.education.length > 0) ? sections.education : lines;
  const degreeLine = eduSearchLines.find((l) =>
    /\b(b\.?tech|b\.?e\.?|b\.?sc|bachelor|m\.?tech|m\.?sc|master|bca|mca|mba|ph\.?d|diploma)\b/i.test(l)
  );
  const collegeLine = eduSearchLines.find((l) =>
    /\b(university|college|institute|school of|iit|nit|iiit|academy)\b/i.test(l)
  );
  if (degreeLine && collegeLine && degreeLine !== collegeLine) {
    collegeAndDegree = `${degreeLine} — ${collegeLine}`.slice(0, 380);
  } else if (degreeLine || collegeLine) {
    collegeAndDegree = (degreeLine || collegeLine || '').slice(0, 380);
  }

  // 5. Split extracted skills into Programming Languages vs Technical Skills
  const allDetectedSkills = extractSkillsFromText(rawText);
  const programmingLanguages = allDetectedSkills.filter((s) => LANGUAGE_NAMES.has(s));
  const technicalSkills = allDetectedSkills.filter((s) => !LANGUAGE_NAMES.has(s));

  return {
    fullName,
    email,
    phone,
    education,
    collegeAndDegree,
    technicalSkills,
    programmingLanguages,
    projects,
    internships,
    workExperience,
    certifications,
    achievements,
    interests,
  };
}

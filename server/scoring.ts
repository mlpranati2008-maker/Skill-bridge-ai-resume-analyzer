// Deterministic, documented, and repeatable resume-to-job scoring engine.
// Formula v1.3:
//   Total Score = round(0.60 * SkillOverlap(with 0.5 partial credit) + 0.20 * SectionCompleteness + 0.20 * KeywordAlignment)

export interface SkillDefinition {
  canonical: string;
  aliases: string[];
  kind: 'language' | 'technical';
}

export const SKILL_TAXONOMY: SkillDefinition[] = [
  { canonical: 'JavaScript', aliases: ['javascript', 'js', 'es6', 'ecmascript'], kind: 'language' },
  { canonical: 'TypeScript', aliases: ['typescript', 'ts'], kind: 'language' },
  { canonical: 'Python', aliases: ['python', 'py', 'python3'], kind: 'language' },
  { canonical: 'Java', aliases: ['java', 'jdk', 'jvm'], kind: 'language' },
  { canonical: 'C++', aliases: ['c++', 'cpp'], kind: 'language' },
  { canonical: 'C#', aliases: ['c#', 'csharp', '.net'], kind: 'language' },
  { canonical: 'C', aliases: ['c programming', 'c language', 'ansi c'], kind: 'language' },
  { canonical: 'Go', aliases: ['golang', 'go language'], kind: 'language' },
  { canonical: 'Rust', aliases: ['rust', 'rustlang'], kind: 'language' },
  { canonical: 'PHP', aliases: ['php'], kind: 'language' },
  { canonical: 'Ruby', aliases: ['ruby', 'ruby on rails'], kind: 'language' },
  { canonical: 'Kotlin', aliases: ['kotlin'], kind: 'language' },
  { canonical: 'Swift', aliases: ['swift', 'swiftui'], kind: 'language' },
  { canonical: 'R', aliases: ['r programming', 'r language', 'rstudio'], kind: 'language' },
  { canonical: 'SQL', aliases: ['sql', 'structured query language'], kind: 'language' },
  { canonical: 'HTML', aliases: ['html', 'html5'], kind: 'language' },
  { canonical: 'CSS', aliases: ['css', 'css3', 'scss', 'sass'], kind: 'language' },
  { canonical: 'PostgreSQL', aliases: ['postgresql', 'postgres', 'psql'], kind: 'technical' },
  { canonical: 'MySQL', aliases: ['mysql'], kind: 'technical' },
  { canonical: 'MongoDB', aliases: ['mongodb', 'mongo', 'mongoose'], kind: 'technical' },
  { canonical: 'Firebase', aliases: ['firebase', 'firestore', 'firebase auth'], kind: 'technical' },
  { canonical: 'React', aliases: ['react', 'reactjs', 'react.js'], kind: 'technical' },
  { canonical: 'Next.js', aliases: ['next.js', 'nextjs'], kind: 'technical' },
  { canonical: 'Angular', aliases: ['angular', 'angularjs'], kind: 'technical' },
  { canonical: 'Vue.js', aliases: ['vue', 'vuejs', 'vue.js'], kind: 'technical' },
  { canonical: 'Tailwind CSS', aliases: ['tailwind', 'tailwindcss', 'tailwind css'], kind: 'technical' },
  { canonical: 'Node.js', aliases: ['node.js', 'nodejs', 'node'], kind: 'technical' },
  { canonical: 'Express.js', aliases: ['express', 'express.js', 'expressjs'], kind: 'technical' },
  { canonical: 'Flask', aliases: ['flask', 'python flask'], kind: 'technical' },
  { canonical: 'Django', aliases: ['django'], kind: 'technical' },
  { canonical: 'FastAPI', aliases: ['fastapi'], kind: 'technical' },
  { canonical: 'Spring Boot', aliases: ['spring boot', 'spring'], kind: 'technical' },
  { canonical: 'REST APIs', aliases: ['rest', 'rest api', 'rest apis', 'restful'], kind: 'technical' },
  { canonical: 'GraphQL', aliases: ['graphql'], kind: 'technical' },
  { canonical: 'Docker', aliases: ['docker', 'containerization', 'containers'], kind: 'technical' },
  { canonical: 'Kubernetes', aliases: ['kubernetes', 'k8s'], kind: 'technical' },
  { canonical: 'AWS', aliases: ['aws', 'amazon web services', 'ec2', 's3', 'lambda'], kind: 'technical' },
  { canonical: 'Google Cloud', aliases: ['gcp', 'google cloud', 'cloud run'], kind: 'technical' },
  { canonical: 'Azure', aliases: ['azure', 'microsoft azure'], kind: 'technical' },
  { canonical: 'Git', aliases: ['git', 'github', 'gitlab', 'version control'], kind: 'technical' },
  { canonical: 'CI/CD', aliases: ['ci/cd', 'cicd', 'github actions', 'jenkins'], kind: 'technical' },
  { canonical: 'Linux', aliases: ['linux', 'bash', 'shell scripting', 'ubuntu'], kind: 'technical' },
  { canonical: 'Machine Learning', aliases: ['machine learning', 'ml', 'scikit-learn', 'sklearn'], kind: 'technical' },
  { canonical: 'Deep Learning', aliases: ['deep learning', 'neural networks', 'pytorch', 'tensorflow', 'keras'], kind: 'technical' },
  { canonical: 'NLP', aliases: ['nlp', 'natural language processing', 'llm', 'llms', 'transformers'], kind: 'technical' },
  { canonical: 'Data Analysis', aliases: ['data analysis', 'pandas', 'numpy', 'eda', 'exploratory data analysis'], kind: 'technical' },
  { canonical: 'Data Visualization', aliases: ['data visualization', 'matplotlib', 'seaborn', 'tableau', 'power bi', 'chart.js'], kind: 'technical' },
  { canonical: 'Statistics', aliases: ['statistics', 'statistical modeling', 'hypothesis testing', 'a/b testing'], kind: 'technical' },
  { canonical: 'Cybersecurity', aliases: ['cybersecurity', 'owasp', 'penetration testing', 'network security', 'iam'], kind: 'technical' },
  { canonical: 'Testing & QA', aliases: ['unit testing', 'jest', 'vitest', 'pytest', 'cypress', 'playwright', 'selenium'], kind: 'technical' },
  { canonical: 'Agile / Scrum', aliases: ['agile', 'scrum', 'kanban', 'jira'], kind: 'technical' },
  { canonical: 'System Design', aliases: ['system design', 'microservices', 'distributed systems', 'architecture'], kind: 'technical' },
  { canonical: 'Figma', aliases: ['figma', 'wireframing', 'prototyping'], kind: 'technical' },
  { canonical: 'UI/UX Design', aliases: ['ui/ux', 'ux design', 'user research', 'accessibility', 'wcag'], kind: 'technical' },
  { canonical: 'Product Management', aliases: ['product management', 'roadmapping', 'prd', 'stakeholder management'], kind: 'technical' },
  { canonical: 'Communication', aliases: ['communication', 'technical writing', 'documentation', 'presentation'], kind: 'technical' },
];

// Adjacent skill clusters used for deterministic partial-match credit (0.5 weight)
export const ADJACENT_SKILL_GROUPS: string[][] = [
  ['JavaScript', 'TypeScript'],
  ['React', 'Next.js', 'Vue.js', 'Angular'],
  ['CSS', 'Tailwind CSS', 'HTML'],
  ['Node.js', 'Express.js', 'Flask', 'Django', 'FastAPI', 'Spring Boot'],
  ['SQL', 'MySQL', 'PostgreSQL', 'MongoDB', 'Firebase'],
  ['REST APIs', 'GraphQL', 'Express.js', 'FastAPI'],
  ['AWS', 'Google Cloud', 'Azure'],
  ['Docker', 'Kubernetes', 'CI/CD', 'Linux'],
  ['Machine Learning', 'Deep Learning', 'NLP', 'Data Analysis', 'Statistics'],
  ['Data Analysis', 'Data Visualization', 'SQL', 'Python', 'R'],
  ['Figma', 'UI/UX Design', 'HTML', 'CSS'],
  ['Testing & QA', 'CI/CD', 'Git'],
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textContainsSkill(normalizedLowerText: string, alias: string): boolean {
  const escaped = escapeRegex(alias.toLowerCase());
  const regex = new RegExp(`(^|[^a-z0-9+#.])${escaped}([^a-z0-9+#.]|$)`, 'i');
  return regex.test(normalizedLowerText);
}

export function normalizeCanonicalSkill(skill: string): string {
  const trimmed = skill.trim();
  const lower = trimmed.toLowerCase();
  const matched = SKILL_TAXONOMY.find(
    (d) => d.canonical.toLowerCase() === lower || d.aliases.includes(lower)
  );
  return matched ? matched.canonical : trimmed;
}

export function extractSkillsFromText(text: string, extraCandidateSkills: string[] = []): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();

  for (const def of SKILL_TAXONOMY) {
    if (def.aliases.some((alias) => textContainsSkill(lower, alias))) {
      found.add(def.canonical);
    }
  }

  for (const candidate of extraCandidateSkills) {
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (textContainsSkill(lower, trimmed)) {
      found.add(normalizeCanonicalSkill(trimmed));
    }
  }

  return Array.from(found);
}

export interface DeterministicScoreResult {
  score: number;
  scoreBreakdown: {
    skillOverlapScore: number;
    completenessScore: number;
    experienceAlignmentScore: number;
    formulaVersion: string;
  };
  extractedSkills: string[];
  targetRequiredSkills: string[];
  matchedSkills: string[];
  partiallyMatchedSkills: string[];
  missingSkills: string[];
}

export function computeDeterministicMatchScore(
  resumeText: string,
  jobDescriptionText: string,
  explicitRequiredSkills: string[] = [],
  userVerifiedSkills: string[] = []
): DeterministicScoreResult {
  const cleanedExplicit = explicitRequiredSkills.map((s) => s.trim()).filter(Boolean);

  // Determine target required skills from explicit list + JD extraction
  const jdExtracted = extractSkillsFromText(jobDescriptionText, cleanedExplicit);
  const targetSkillSet = new Set<string>();
  for (const s of cleanedExplicit) {
    targetSkillSet.add(normalizeCanonicalSkill(s));
  }
  for (const s of jdExtracted) {
    targetSkillSet.add(s);
  }
  const targetRequiredSkills = Array.from(targetSkillSet);

  // Extract resume skills using taxonomy + any custom target skills + user-verified skills
  const textSkills = extractSkillsFromText(resumeText, targetRequiredSkills);
  const combinedSet = new Set<string>(textSkills);
  for (const uv of userVerifiedSkills) {
    const t = uv.trim();
    if (t) combinedSet.add(normalizeCanonicalSkill(t));
  }
  const extractedSkills = Array.from(combinedSet);
  const extractedLowerMap = new Map<string, string>();
  for (const sk of extractedSkills) {
    extractedLowerMap.set(sk.toLowerCase(), sk);
  }

  const matchedSkills: string[] = [];
  const partiallyMatchedSkills: string[] = [];
  const missingSkills: string[] = [];

  for (const reqSkill of targetRequiredSkills) {
    const reqLower = reqSkill.toLowerCase();
    if (extractedLowerMap.has(reqLower)) {
      matchedSkills.push(reqSkill);
      continue;
    }

    // Check adjacent cluster for partial match
    let relatedMatch: string | null = null;
    for (const cluster of ADJACENT_SKILL_GROUPS) {
      const hasReq = cluster.some((c) => c.toLowerCase() === reqLower);
      if (!hasReq) continue;
      for (const peer of cluster) {
        if (peer.toLowerCase() !== reqLower && extractedLowerMap.has(peer.toLowerCase())) {
          relatedMatch = extractedLowerMap.get(peer.toLowerCase()) || peer;
          break;
        }
      }
      if (relatedMatch) break;
    }

    if (relatedMatch) {
      partiallyMatchedSkills.push(`${reqSkill} (related: ${relatedMatch})`);
    } else {
      missingSkills.push(reqSkill);
    }
  }

  // 1. Skill Overlap Score (0-100) with 0.5 credit for partial matches
  const effectiveHits = matchedSkills.length + 0.5 * partiallyMatchedSkills.length;
  const skillOverlapScore =
    targetRequiredSkills.length > 0
      ? Math.min(100, Math.round((effectiveHits / targetRequiredSkills.length) * 100))
      : Math.min(100, extractedSkills.length * 10);

  // 2. Section Completeness & Impact Score (0-100)
  const lowerResume = resumeText.toLowerCase();
  let completenessPoints = 0;
  if (/(education|university|college|b\.?tech|b\.?sc|bachelor|master|degree|gpa|cgpa)/i.test(lowerResume)) {
    completenessPoints += 25;
  }
  if (/(experience|internship|employment|work history|engineer|developer|analyst)/i.test(lowerResume)) {
    completenessPoints += 25;
  }
  if (/(project|projects|built|developed|implemented|portfolio|github)/i.test(lowerResume)) {
    completenessPoints += 20;
  }
  if (/(skills|technologies|tools|languages|frameworks)/i.test(lowerResume)) {
    completenessPoints += 15;
  }
  const metricMatches = resumeText.match(/(\d+%|\$\d+|\d+\+|\d+x|\b\d{2,}\s*(users|requests|ms|hours|students|records))/gi);
  if (metricMatches && metricMatches.length >= 2) {
    completenessPoints += 15;
  } else if (metricMatches && metricMatches.length === 1) {
    completenessPoints += 8;
  }
  const completenessScore = Math.min(100, completenessPoints);

  // 3. Domain Keyword Alignment Score (0-100)
  const stopWords = new Set([
    'with', 'that', 'this', 'from', 'have', 'will', 'your', 'about', 'work', 'team', 'using',
    'experience', 'skills', 'required', 'preferred', 'role', 'position', 'ability', 'strong',
    'knowledge', 'understanding', 'years', 'including', 'such', 'into', 'more', 'than', 'also',
    'candidate', 'responsibilities', 'qualifications', 'build', 'working', 'good', 'excellent'
  ]);
  const jdTokens = Array.from(
    new Set(
      jobDescriptionText
        .toLowerCase()
        .replace(/[^a-z0-9+#.\s-]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !stopWords.has(t))
    )
  ).slice(0, 40);

  const resumeLowerWords = new Set(
    resumeText
      .toLowerCase()
      .replace(/[^a-z0-9+#.\s-]/g, ' ')
      .split(/\s+/)
  );

  let keywordHits = 0;
  for (const token of jdTokens) {
    if (resumeLowerWords.has(token) || lowerResume.includes(token)) {
      keywordHits += 1;
    }
  }
  const experienceAlignmentScore =
    jdTokens.length > 0 ? Math.min(100, Math.round((keywordHits / Math.min(jdTokens.length, 22)) * 100)) : 50;

  // Documented Weighted Score
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(0.6 * skillOverlapScore + 0.2 * completenessScore + 0.2 * experienceAlignmentScore)
    )
  );

  return {
    score,
    scoreBreakdown: {
      skillOverlapScore,
      completenessScore,
      experienceAlignmentScore,
      formulaVersion: 'v1.3 (60% Skill + 20% Structure + 20% Context)',
    },
    extractedSkills,
    targetRequiredSkills,
    matchedSkills,
    partiallyMatchedSkills,
    missingSkills,
  };
}

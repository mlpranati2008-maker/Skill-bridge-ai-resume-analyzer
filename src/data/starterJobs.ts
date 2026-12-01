import type { ExperienceLevel } from '../types';

export interface StarterJobTemplate {
  jobId: string;
  title: string;
  category: string;
  experienceLevel: ExperienceLevel;
  requiredSkills: string[];
  preferredSkills: string[];
  description: string;
}

export const STARTER_JOB_TEMPLATES: StarterJobTemplate[] = [
  {
    jobId: 'fullstack_web_dev_entry',
    title: 'Full-Stack Web Developer',
    category: 'Software Engineering',
    experienceLevel: 'Junior (0-2 yrs)',
    requiredSkills: ['JavaScript', 'TypeScript', 'React', 'Node.js', 'Express.js', 'SQL', 'Git', 'REST APIs'],
    preferredSkills: ['Tailwind CSS', 'PostgreSQL', 'Firebase', 'Docker', 'Testing & QA'],
    description:
      'Build responsive, accessible web applications using React and TypeScript on the frontend and Node.js with Express REST APIs on the backend. Design relational or document database schemas, write clean version-controlled code with Git, and collaborate in Agile sprints to ship reliable user-facing features.',
  },
  {
    jobId: 'frontend_react_engineer',
    title: 'Frontend React Engineer',
    category: 'Software Engineering',
    experienceLevel: 'Internship / Entry',
    requiredSkills: ['HTML', 'CSS', 'JavaScript', 'TypeScript', 'React', 'Tailwind CSS', 'Git', 'REST APIs'],
    preferredSkills: ['Next.js', 'UI/UX Design', 'Figma', 'Testing & QA'],
    description:
      'Implement modern component-driven web interfaces with React, TypeScript, and Tailwind CSS. Translate Figma wireframes into responsive, WCAG-compliant layouts, integrate REST API endpoints with thorough error handling, and optimize rendering performance.',
  },
  {
    jobId: 'backend_python_flask_dev',
    title: 'Backend Python / Flask Developer',
    category: 'Software Engineering',
    experienceLevel: 'Junior (0-2 yrs)',
    requiredSkills: ['Python', 'Flask', 'MySQL', 'SQL', 'REST APIs', 'Git', 'Testing & QA'],
    preferredSkills: ['Docker', 'PostgreSQL', 'Linux', 'CI/CD', 'System Design'],
    description:
      'Design and maintain backend services using Python and Flask, build secure RESTful endpoints, manage MySQL or PostgreSQL schemas, implement input validation and authentication workflows, and write automated pytest test suites.',
  },
  {
    jobId: 'data_analyst_entry',
    title: 'Junior Data Analyst',
    category: 'Data & Analytics',
    experienceLevel: 'Internship / Entry',
    requiredSkills: ['Python', 'SQL', 'Data Analysis', 'Data Visualization', 'Statistics', 'Communication'],
    preferredSkills: ['PostgreSQL', 'MySQL', 'Machine Learning'],
    description:
      'Extract, clean, and analyze structured datasets using SQL and Python (Pandas/NumPy). Create clear dashboards and data visualizations to communicate actionable findings, run hypothesis tests, and partner with product teams on KPI tracking.',
  },
  {
    jobId: 'ml_engineer_intern',
    title: 'Machine Learning Engineer Intern',
    category: 'AI & Machine Learning',
    experienceLevel: 'Internship / Entry',
    requiredSkills: ['Python', 'Machine Learning', 'Deep Learning', 'Data Analysis', 'Statistics', 'Git'],
    preferredSkills: ['NLP', 'Docker', 'SQL', 'REST APIs'],
    description:
      'Develop and evaluate predictive models and NLP pipelines using Python, scikit-learn, and PyTorch or TensorFlow. Perform exploratory data analysis, track experiment metrics systematically, and package inference endpoints for production testing.',
  },
  {
    jobId: 'cloud_devops_engineer',
    title: 'Cloud & DevOps Associate',
    category: 'Cloud & Infrastructure',
    experienceLevel: 'Junior (0-2 yrs)',
    requiredSkills: ['Linux', 'Docker', 'CI/CD', 'Git', 'AWS', 'Python'],
    preferredSkills: ['Kubernetes', 'Google Cloud', 'System Design', 'Cybersecurity'],
    description:
      'Automate build, test, and deployment pipelines with GitHub Actions and Docker. Manage Linux servers and cloud infrastructure on AWS or Google Cloud, monitor application health, and enforce security best practices across environments.',
  },
  {
    jobId: 'cybersecurity_analyst_entry',
    title: 'Junior Cybersecurity Analyst',
    category: 'Security',
    experienceLevel: 'Junior (0-2 yrs)',
    requiredSkills: ['Cybersecurity', 'Linux', 'Python', 'SQL', 'Communication'],
    preferredSkills: ['AWS', 'Docker', 'System Design', 'REST APIs'],
    description:
      'Monitor security logs, perform web application vulnerability assessments aligned with OWASP guidelines, automate triage scripts in Python and Bash, and document remediation recommendations clearly for engineering teams.',
  },
  {
    jobId: 'ui_ux_product_designer',
    title: 'Product & UI/UX Designer',
    category: 'Design & Product',
    experienceLevel: 'Internship / Entry',
    requiredSkills: ['Figma', 'UI/UX Design', 'Communication', 'HTML', 'CSS'],
    preferredSkills: ['Agile / Scrum', 'Product Management', 'React'],
    description:
      'Conduct user research, craft user flows and interactive prototypes in Figma, establish accessible design systems with strong contrast and typographic hierarchy, and collaborate closely with frontend engineers during implementation.',
  },
];

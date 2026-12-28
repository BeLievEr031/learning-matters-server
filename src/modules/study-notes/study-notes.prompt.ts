import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StudyNotesDepth } from './study-notes.schemas.js';

export const STUDY_NOTES_PROMPT_FILE = 'study-notes.prompt.txt';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * In dev/test the template sits next to this file (src/modules/study-notes).
 * In the tsup bundle (dist/server.js) it is copied to dist/prompts by tsup.config.ts.
 */
const candidatePaths = [
  path.join(moduleDir, STUDY_NOTES_PROMPT_FILE),
  path.join(moduleDir, 'prompts', STUDY_NOTES_PROMPT_FILE),
];

let cachedTemplate: string | null = null;

export function loadStudyNotesTemplate(): string {
  if (cachedTemplate !== null) {
    return cachedTemplate;
  }
  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      cachedTemplate = fs.readFileSync(candidate, 'utf-8');
      return cachedTemplate;
    }
  }
  throw new Error(
    `Study notes prompt template not found (looked in: ${candidatePaths.join(', ')})`,
  );
}

export interface StudyNotesPromptVars {
  subject: string;
  topic: string;
  gradeLevel: string;
  ageRange: string;
  region: string;
  language: string;
  depth: StudyNotesDepth;
  uploadedContent: string;
}

/**
 * Fills the template placeholders in a single pass, so placeholder-like text inside
 * the teacher's material (e.g. "{region}") is never substituted again. Output-format
 * placeholders such as {Topic Title} or {Concept Name} are intentionally left intact.
 */
export function renderStudyNotesPrompt(
  vars: StudyNotesPromptVars,
  template: string = loadStudyNotesTemplate(),
): string {
  const values: Record<string, string> = {
    subject: vars.subject,
    topic: vars.topic,
    grade_level: vars.gradeLevel,
    age_range: vars.ageRange,
    region: vars.region,
    language: vars.language,
    depth: vars.depth,
    uploaded_content: vars.uploadedContent,
  };

  return template.replace(/\{([a-z_]+)\}/g, (match, key: string) => values[key] ?? match);
}

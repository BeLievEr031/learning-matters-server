import { z } from 'zod';

/**
 * Contract for the notes and quiz JSON the AI service stores on a taught material
 * (`notes.v1`, `quiz.v1`). The JSON comes from another service, so reading is
 * lenient: missing text fields become '' and missing lists [] instead of failing.
 *
 * Notes match the "structured notes" shape the web dashboard renders
 * (admins-frontend/src/lib/structured-notes.ts). Quiz questions use the
 * assessment question types (src/modules/assessment/config/questionTypes.v2.json).
 */

export const NOTES_CONTRACT_VERSION = 'notes.v1';
export const QUIZ_CONTRACT_VERSION = 'quiz.v1';

// ─── Notes ────────────────────────────────────────────────────────────────────

const text = z.string().catch('').default('');
const id = z.union([z.string(), z.number()]).transform(String).catch('').default('');

const visualSchema = z.object({ title: text, metadata: text, link: text, content: text });

const conceptSchema = z.object({
  concept_id: id,
  title: text,
  definition: text,
  simple_explanation: text,
  real_life_example: text,
  remember_this: text,
  common_mistakes: text,
  important_notes: text,
  for_exam: text,
  visuals: visualSchema.nullable().catch(null).default(null),
});

export const structuredNotesSchema = z.object({
  grade: text,
  subject: text,
  chapter: text,
  topic: text,
  language: text,
  header: z.object({
    title: z.string().min(1),
    one_line_summary: text,
    learning_outcomes: text,
  }),
  concepts: z.array(conceptSchema).min(1),
  quick_revision_summary: z.array(z.string()).catch([]).default([]),
  key_terms: z
    .array(z.object({ term: text, definition: text }))
    .catch([])
    .default([]),
  activities: z
    .array(
      z.object({
        activity_id: id,
        title: text,
        activity_type: text,
        content: text,
        what_to_observe: text,
        safety_note: text,
      }),
    )
    .catch([])
    .default([]),
});

export type StructuredNotes = z.infer<typeof structuredNotesSchema>;

/** Notes as sent to the student app: structured when possible, else plain text. */
export type LessonNotes =
  | { format: 'structured'; version: typeof NOTES_CONTRACT_VERSION; data: StructuredNotes }
  | { format: 'text'; version: typeof NOTES_CONTRACT_VERSION; text: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => {
  if (typeof v === 'string') return v.trim() || null;
  if (typeof v === 'number') return String(v);
  return null;
};
const firstStr = (...values: unknown[]): string | null => {
  for (const v of values) {
    const s = str(v);
    if (s) return s;
  }
  return null;
};

/** Reads stored notes JSON; null when nothing readable is there. */
export function readNotes(raw: unknown): LessonNotes | null {
  let value = raw;
  if (typeof value === 'string') {
    const trimmed = value
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    if (trimmed.startsWith('{')) {
      try {
        value = JSON.parse(trimmed) as unknown;
      } catch {
        value = trimmed;
      }
    } else {
      return trimmed ? { format: 'text', version: NOTES_CONTRACT_VERSION, text: trimmed } : null;
    }
  }
  const structured = structuredNotesSchema.safeParse(value);
  if (structured.success) {
    return { format: 'structured', version: NOTES_CONTRACT_VERSION, data: structured.data };
  }
  const fallback = isObj(value)
    ? firstStr(value.markdown, value.content, value.notes, value.text, value.body)
    : null;
  return fallback ? { format: 'text', version: NOTES_CONTRACT_VERSION, text: fallback } : null;
}

// ─── Quiz ─────────────────────────────────────────────────────────────────────

export const QUIZ_QUESTION_TYPES = [
  'mcq_single',
  'mcq_multi',
  'true_false',
  'fill_blank',
  'match_following',
  'numerical',
  'short_answer',
  'assertion_reason',
  'order_steps',
  'identify_error',
  'scenario_mcq',
  'case_based',
  'code_based',
  'drag_drop_classify',
] as const;

export type QuizQuestionType = (typeof QUIZ_QUESTION_TYPES)[number] | 'unknown';

export interface QuizOption {
  id: string;
  text: string;
}

/** A question as the student sees it: no answers, explanations or distractor notes. */
export interface PublicQuizQuestion {
  questionId: string;
  type: QuizQuestionType;
  text: string;
  marks: number;
  /** Extra context shown above the question (statement, scenario, passage, code…). */
  context: string | null;
  options: QuizOption[];
  /** match_following, order_steps, drag_drop_classify, identify_error. */
  leftItems: QuizOption[];
  rightItems: QuizOption[];
  items: QuizOption[];
  categories: QuizOption[];
  blankCount: number;
  /** Ids of the blanks (fill_blank), so answers can be sent per blank. Not the answers. */
  blankIds: string[];
  unit: string | null;
  /** False for open answers (short answer, code, case study) that aren't marked automatically. */
  autoGraded: boolean;
}

/** A question with its answer key and explanation (server only, for grading). */
export interface QuizQuestion extends PublicQuizQuestion {
  answerKey: Obj;
  explanation: string | null;
  /** The question as stored, for the assessment grader. */
  raw: Obj;
}

/** Question types the app shows as open "check yourself" answers, not marked automatically. */
export const SELF_CHECK_TYPES: ReadonlySet<QuizQuestionType> = new Set([
  'short_answer',
  'code_based',
  'case_based',
  'identify_error',
  'unknown',
]);

/**
 * Stable shuffle (same order every time for a question), so the order of
 * "put in order" steps and "match" answers can't give the answer away.
 */
export function stableShuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

export interface Quiz {
  version: typeof QUIZ_CONTRACT_VERSION;
  questions: QuizQuestion[];
  totalMarks: number;
}

function findQuestions(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (!isObj(data)) return [];
  for (const key of ['questions', 'items', 'quiz', 'paper', 'data']) {
    const inner = data[key];
    if (Array.isArray(inner)) return inner;
    if (isObj(inner)) {
      const nested = findQuestions(inner);
      if (nested.length > 0) return nested;
    }
  }
  if (Array.isArray(data.sections)) {
    return data.sections.flatMap((s) => (isObj(s) ? findQuestions(s) : []));
  }
  return [];
}

function readList(raw: unknown, textKeys: string[] = ['text', 'name', 'label']): QuizOption[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((o, i): QuizOption[] => {
    const t = isObj(o) ? firstStr(...textKeys.map((k) => o[k])) : str(o);
    if (!t) return [];
    const optionId = isObj(o) ? firstStr(o.id, o.key) : null;
    return [{ id: optionId ?? String.fromCharCode(65 + i), text: t }];
  });
}

function readType(v: unknown): QuizQuestionType {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return (QUIZ_QUESTION_TYPES as readonly string[]).includes(s)
    ? (s as QuizQuestionType)
    : 'unknown';
}

/** "Assertion: … / Reason: …" for assertion_reason questions. */
function assertionContext(content: Obj): string | undefined {
  const assertion = str(content.assertion);
  if (!assertion) return undefined;
  const reason = str(content.reason);
  return reason ? `Assertion: ${assertion}\nReason: ${reason}` : `Assertion: ${assertion}`;
}

/** Reads stored quiz JSON into normalised questions; questions with no text are dropped. */
export function readQuiz(raw: unknown): Quiz | null {
  const questions = findQuestions(raw).flatMap((q, index): QuizQuestion[] => {
    if (!isObj(q)) return [];
    const content = isObj(q.content) ? q.content : {};
    const questionText = firstStr(
      q.question_text,
      q.question,
      q.text,
      q.prompt,
      content.problem_statement,
      content.statement,
      content.text_with_blanks,
    );
    if (!questionText) return [];
    let type = readType(q.type);
    const options = readList(content.options ?? q.options);
    if (type === 'unknown' && options.length > 0) type = 'mcq_single';
    const context = firstStr(
      content.statement !== questionText ? content.statement : undefined,
      content.scenario,
      content.passage,
      content.case_text,
      assertionContext(content),
      content.code,
      content.code_snippet,
      content.given_data,
    );
    const answerKey = isObj(q.answer_key) ? q.answer_key : isObj(q.answerKey) ? q.answerKey : {};
    const blankIds = Array.isArray(answerKey.blanks)
      ? answerKey.blanks.map((b, i) => (isObj(b) ? firstStr(b.id) : null) ?? `b${String(i + 1)}`)
      : [];
    const blanks = blankIds.length;
    const blankCount =
      typeof content.blank_count === 'number'
        ? content.blank_count
        : blanks || (type === 'fill_blank' ? 1 : 0);
    const marks = typeof q.marks === 'number' && q.marks > 0 ? q.marks : 1;

    const questionId = firstStr(q.question_id, q.id) ?? `q${String(index + 1)}`;
    const items = readList(content.items ?? content.steps);
    return [
      {
        questionId,
        type,
        text: questionText,
        marks,
        context,
        options,
        leftItems: readList(content.left_items),
        rightItems: stableShuffle(readList(content.right_items), questionId),
        items: type === 'order_steps' ? stableShuffle(items, questionId) : items,
        categories: readList(content.categories),
        blankCount: Math.max(blankCount, blanks),
        blankIds:
          blankIds.length > 0
            ? blankIds
            : Array.from({ length: blankCount }, (_, i) => `b${String(i + 1)}`),
        unit: firstStr(content.unit_expected),
        autoGraded: !SELF_CHECK_TYPES.has(type),
        answerKey,
        explanation: firstStr(q.explanation, q.reason, q.solution),
        raw: q,
      },
    ];
  });
  if (questions.length === 0) return null;
  return {
    version: QUIZ_CONTRACT_VERSION,
    questions,
    totalMarks: questions.reduce((sum, q) => sum + q.marks, 0),
  };
}

/** The quiz without answer keys and explanations, safe to send to a student. */
export function toPublicQuestions(quiz: Quiz): PublicQuizQuestion[] {
  return quiz.questions.map((q) => {
    const { answerKey: _answerKey, explanation: _explanation, raw: _raw, ...pub } = q;
    return pub;
  });
}

// ─── Validation on save ───────────────────────────────────────────────────────

/**
 * Checks content the AI service is about to store. Lenient by design: it only
 * rejects payloads the student app could not show at all.
 */
export function validateTaughtContent(type: 'notes' | 'quiz', data: unknown): string | null {
  if (type === 'notes') {
    return readNotes(data)
      ? null
      : 'notes must be structured notes (header.title and at least one concept) or contain text';
  }
  return readQuiz(data) ? null : 'quiz must contain at least one question with question text';
}

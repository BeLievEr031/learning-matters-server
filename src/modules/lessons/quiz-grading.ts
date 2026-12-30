import { gradeSingleQuestion } from '../assessment/services/analytics.service.js';
import type { Question, StudentQuestionResponse } from '../assessment/assessment.types.js';
import type { Quiz, QuizQuestion } from '../taught-materials/taught-content.contract.js';

/** One student answer, in the shape the assessment grader expects. */
export type QuizResponse = StudentQuestionResponse & { text?: string };

export type QuestionStatus = 'correct' | 'partial' | 'wrong' | 'unanswered' | 'self_check';

/** What the right answer was, for the review screen. Only fields that apply are set. */
export interface CorrectAnswer {
  optionIds?: string[];
  boolean?: boolean;
  blanks?: { id: string; answer: string }[];
  value?: string;
  unit?: string;
  pairs?: { leftId: string; rightId: string }[];
  order?: string[];
  mapping?: { itemId: string; categoryId: string }[];
  /** Model answer for open questions. */
  text?: string;
  keyPoints?: string[];
}

export interface QuestionResult {
  questionId: string;
  status: QuestionStatus;
  marksAwarded: number;
  /** 0 for self-check questions, which don't count towards the score. */
  marks: number;
  correct: CorrectAnswer;
  explanation: string | null;
}

export interface GradedQuiz {
  results: QuestionResult[];
  score: number;
  maxScore: number;
  correctCount: number;
  questionCount: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined;

/** Builds the review's "correct answer" from an answer key. */
export function correctAnswerOf(q: QuizQuestion): CorrectAnswer {
  const k = q.answerKey;
  const out: CorrectAnswer = {};
  const single = str(k.correct_option_id);
  if (single) out.optionIds = [single];
  if (Array.isArray(k.correct_option_ids)) out.optionIds = strs(k.correct_option_ids);
  if (typeof k.correct_answer === 'boolean') out.boolean = k.correct_answer;
  if (Array.isArray(k.blanks)) {
    out.blanks = k.blanks.flatMap((b, i) =>
      isObj(b) && str(b.answer)
        ? [{ id: str(b.id) ?? `b${String(i + 1)}`, answer: str(b.answer) ?? '' }]
        : [],
    );
  }
  const value = str(k.correct_value);
  if (value !== undefined) {
    out.value = value;
    const unit = str(k.unit);
    if (unit) out.unit = unit;
  }
  if (Array.isArray(k.pairs)) {
    out.pairs = k.pairs.flatMap((p) =>
      isObj(p) && str(p.left_id) && str(p.right_id)
        ? [{ leftId: str(p.left_id) ?? '', rightId: str(p.right_id) ?? '' }]
        : [],
    );
  }
  if (Array.isArray(k.correct_order)) out.order = strs(k.correct_order);
  if (Array.isArray(k.mapping)) {
    out.mapping = k.mapping.flatMap((m) =>
      isObj(m) && str(m.item_id) && str(m.category_id)
        ? [{ itemId: str(m.item_id) ?? '', categoryId: str(m.category_id) ?? '' }]
        : [],
    );
  }
  const text =
    str(k.expected_answer) ??
    str(k.expected_output) ??
    str(k.corrected_text) ??
    str(k.sample_solution);
  if (text) out.text = text;
  const keyPoints = strs(k.key_points);
  if (keyPoints.length > 0) out.keyPoints = keyPoints;
  return out;
}

/** True when the student gave no answer at all for the question. */
export function isEmptyResponse(r: QuizResponse | undefined): boolean {
  if (!r) return true;
  return !(
    str(r.selected_option_id) ??
    (r.selected_option_ids?.length ? 'x' : undefined) ??
    (typeof r.answer === 'boolean' ? 'x' : undefined) ??
    (r.blanks && Object.values(r.blanks).some((v) => str(v)) ? 'x' : undefined) ??
    (r.pairs?.length ? 'x' : undefined) ??
    (r.ordered_ids?.length ? 'x' : undefined) ??
    (r.mapping?.length ? 'x' : undefined) ??
    str(r.value) ??
    str(r.text)
  );
}

function asAssessmentQuestion(q: QuizQuestion): Question {
  const rawContent = isObj(q.raw.content) ? q.raw.content : {};
  return {
    ...(q.raw as unknown as Question),
    question_id: q.questionId,
    type: q.type,
    marks: q.marks,
    question_text: q.text,
    content: { ...rawContent, options: q.options },
    answer_key: q.answerKey,
  };
}

/** Grades a submission. Self-check questions are returned with their model answer but no marks. */
export function gradeQuiz(quiz: Quiz, answers: Record<string, QuizResponse>): GradedQuiz {
  let score = 0;
  let maxScore = 0;
  let correctCount = 0;

  const results = quiz.questions.map((q): QuestionResult => {
    const base = {
      questionId: q.questionId,
      correct: correctAnswerOf(q),
      explanation: q.explanation,
    };
    if (!q.autoGraded) {
      return { ...base, status: 'self_check', marksAwarded: 0, marks: 0 };
    }
    maxScore += q.marks;
    const response = answers[q.questionId];
    if (isEmptyResponse(response)) {
      return { ...base, status: 'unanswered', marksAwarded: 0, marks: q.marks };
    }
    const { marksAwarded } = gradeSingleQuestion(asAssessmentQuestion(q), response);
    const awarded = Math.min(Math.max(marksAwarded, 0), q.marks);
    score += awarded;
    const status: QuestionStatus =
      awarded >= q.marks ? 'correct' : awarded > 0 ? 'partial' : 'wrong';
    if (status === 'correct') correctCount += 1;
    return { ...base, status, marksAwarded: +awarded.toFixed(2), marks: q.marks };
  });

  return {
    results,
    score: +score.toFixed(2),
    maxScore,
    correctCount,
    questionCount: quiz.questions.length,
  };
}

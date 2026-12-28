import { z } from 'zod';

export const generatePaperSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required'),
  grade: z.string().trim().min(1, 'Grade is required'),
  topic: z.string().trim().min(1, 'Topic is required'),
  dayNumber: z.number().int().positive().optional().default(1),
  lessonDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'lessonDate must be YYYY-MM-DD')
    .optional(),
  durationMinutes: z.number().int().positive().optional().default(30),
  totalMarks: z.number().int().positive().optional().default(25),
  questionCounts: z
    .record(z.string(), z.number().int().nonnegative())
    .refine(
      (counts) => Object.values(counts).reduce((sum, val) => sum + val, 0) > 0,
      'At least one question must be requested in questionCounts',
    ),
  teachingMaterial: z.string().trim().min(10, 'Teaching material must be at least 10 characters'),
  priorDaysConcepts: z
    .array(
      z.object({
        concept_id: z.string(),
        name: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional()
    .default([]),
  priorDaysMisconceptions: z
    .array(
      z.object({
        misconception_id: z.string(),
        name: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional()
    .default([]),
});

const DEFAULT_MARKS_BY_TYPE: Record<string, number> = {
  mcq_single: 1,
  mcq_multi: 2,
  true_false: 1,
  fill_blank: 1,
  match_following: 4,
  numerical: 2,
  short_answer: 2,
  assertion_reason: 2,
  order_steps: 2,
  identify_error: 2,
  scenario_mcq: 1,
  case_based: 5,
  code_based: 2,
  drag_drop_classify: 3,
};

export const generateFromMaterialSchema = z
  .object({
    subject: z.string().trim().min(1, 'Subject is required'),
    grade: z.string().trim().min(1, 'Grade is required'),
    topic: z.string().trim().optional(),
    chapter: z.string().trim().optional(),
    chapterName: z.string().trim().optional(),
    chapter_name: z.string().trim().optional(),
    TEACHING_MATERIAL: z.string().trim().optional(),
    teaching_material: z.string().trim().optional(),
    teachingMaterial: z.string().trim().optional(),
    dayNumber: z.number().int().positive().optional().default(1),
    day_number: z.number().int().positive().optional(),
    lessonDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'lessonDate must be YYYY-MM-DD')
      .optional(),
    lesson_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'lesson_date must be YYYY-MM-DD')
      .optional(),
    durationMinutes: z.number().int().positive().optional(),
    duration_minutes: z.number().int().positive().optional(),
    totalMarks: z.number().int().positive().optional(),
    total_marks: z.number().int().positive().optional(),
    questionCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
    question_counts: z.record(z.string(), z.number().int().nonnegative()).optional(),
    priorDaysConcepts: z
      .array(
        z.object({
          concept_id: z.string(),
          name: z.string().optional(),
          description: z.string().optional(),
        }),
      )
      .optional()
      .default([]),
    prior_days_concepts: z
      .array(
        z.object({
          concept_id: z.string(),
          name: z.string().optional(),
          description: z.string().optional(),
        }),
      )
      .optional(),
    priorDaysMisconceptions: z
      .array(
        z.object({
          misconception_id: z.string(),
          name: z.string().optional(),
          description: z.string().optional(),
        }),
      )
      .optional()
      .default([]),
    prior_days_misconceptions: z
      .array(
        z.object({
          misconception_id: z.string(),
          name: z.string().optional(),
          description: z.string().optional(),
        }),
      )
      .optional(),
  })
  .transform((data) => {
    const teachingMaterial =
      data.TEACHING_MATERIAL ?? data.teaching_material ?? data.teachingMaterial;
    const topic = data.topic ?? data.chapterName ?? data.chapter_name ?? data.chapter;
    const dayNumber = data.day_number ?? data.dayNumber;
    const lessonDate = data.lesson_date ?? data.lessonDate;
    const durationMinutes = data.duration_minutes ?? data.durationMinutes ?? 30;
    const questionCounts = data.questionCounts ??
      data.question_counts ?? {
        mcq_single: 3,
        true_false: 2,
        fill_blank: 2,
      };

    const calculatedMarks = Object.entries(questionCounts).reduce(
      (sum, [type, count]) => sum + count * (DEFAULT_MARKS_BY_TYPE[type] ?? 1),
      0,
    );
    const totalMarks = data.total_marks ?? data.totalMarks ?? calculatedMarks;

    const priorDaysConcepts = data.prior_days_concepts ?? data.priorDaysConcepts;
    const priorDaysMisconceptions = data.prior_days_misconceptions ?? data.priorDaysMisconceptions;

    return {
      subject: data.subject,
      grade: data.grade,
      topic: topic ?? '',
      dayNumber,
      lessonDate,
      durationMinutes,
      totalMarks,
      questionCounts,
      teachingMaterial: teachingMaterial ?? '',
      priorDaysConcepts,
      priorDaysMisconceptions,
    };
  })
  .refine((data) => data.teachingMaterial.length >= 10, {
    message: 'TEACHING_MATERIAL must be at least 10 characters',
    path: ['TEACHING_MATERIAL'],
  })
  .refine((data) => data.topic.length >= 1, {
    message: 'Chapter name or topic is required',
    path: ['chapterName'],
  })
  .refine((data) => Object.values(data.questionCounts).reduce((sum, val) => sum + val, 0) > 0, {
    message: 'At least one question must be requested in questionCounts',
    path: ['questionCounts'],
  });

export const evaluateSubmissionSchema = z.object({
  paper: z.object({
    paper_id: z.string().optional(),
    meta: z.record(z.string(), z.unknown()).optional(),
    concepts: z.array(z.record(z.string(), z.unknown())).optional(),
    misconceptions: z.array(z.record(z.string(), z.unknown())).optional(),
    questions: z.array(z.record(z.string(), z.unknown())),
  }),
  studentSubmission: z.object({
    student_id: z.string().optional(),
    responses: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  }),
});

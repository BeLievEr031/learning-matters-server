import { describe, it, expect } from 'vitest';
import {
  readNotes,
  readQuiz,
  toPublicQuestions,
  validateTaughtContent,
} from './taught-content.contract.js';

/** Same shapes the AI service stored for the "Adding fractions" lesson. */
const notes = {
  grade: '5',
  topic: 'Adding fractions',
  header: {
    title: 'Adding fractions',
    one_line_summary: 'Add fractions by making the denominators the same.',
    learning_outcomes: '- Add fractions with like denominators',
  },
  subject: 'Mathematics',
  concepts: [
    {
      title: 'Like denominators',
      visuals: null,
      concept_id: 'c1',
      definition: 'Fractions with the same bottom number.',
      remember_this: 'Never add the denominators.',
    },
  ],
  key_terms: [{ term: 'Denominator', definition: 'The bottom number of a fraction.' }],
  quick_revision_summary: ['Same denominator: add numerators.'],
};

const quiz = {
  meta: { topic: 'Adding fractions' },
  questions: [
    {
      type: 'mcq_single',
      marks: 1,
      content: {
        options: [
          { id: 'A', text: '3/10', distractor_rationale: 'adds denominators' },
          { id: 'B', text: '3/5' },
        ],
      },
      answer_key: { correct_option_id: 'B' },
      explanation: 'Add the numerators and keep the denominator.',
      question_id: 'q1',
      question_text: 'What is 1/5 + 2/5?',
    },
    {
      type: 'true_false',
      marks: 1,
      answer_key: { correct_answer: false },
      question_id: 'q2',
      question_text: 'To add 1/2 and 1/3 you can add the denominators.',
    },
    {
      type: 'fill_blank',
      marks: 2,
      answer_key: { blanks: [{ id: 'b1', answer: '5/6' }] },
      question_id: 'q3',
      question_text: '1/2 + 1/3 = ___',
    },
  ],
};

describe('readNotes', () => {
  it('reads structured notes and fills missing fields', () => {
    const result = readNotes(notes);
    expect(result?.format).toBe('structured');
    if (result?.format !== 'structured') return;
    expect(result.data.header.title).toBe('Adding fractions');
    expect(result.data.concepts[0]?.simple_explanation).toBe('');
    expect(result.data.activities).toEqual([]);
  });

  it('accepts a JSON string, even inside a ```json fence', () => {
    expect(readNotes('```json\n' + JSON.stringify(notes) + '\n```')?.format).toBe('structured');
  });

  it('falls back to text for markdown notes', () => {
    expect(readNotes('# Ohm\nV = IR')).toEqual({
      format: 'text',
      version: 'notes.v1',
      text: '# Ohm\nV = IR',
    });
    expect(readNotes({ markdown: 'Some notes' })).toMatchObject({
      format: 'text',
      text: 'Some notes',
    });
  });

  it('returns null when there is nothing to show', () => {
    expect(readNotes(null)).toBeNull();
    expect(readNotes({ header: { title: '' }, concepts: [] })).toBeNull();
    expect(readNotes('   ')).toBeNull();
  });
});

describe('readQuiz', () => {
  it('normalises the stored quiz', () => {
    const result = readQuiz(quiz);
    expect(result?.totalMarks).toBe(4);
    expect(result?.questions.map((q) => [q.questionId, q.type, q.blankCount])).toEqual([
      ['q1', 'mcq_single', 0],
      ['q2', 'true_false', 0],
      ['q3', 'fill_blank', 1],
    ]);
    expect(result?.questions[0]?.options).toEqual([
      { id: 'A', text: '3/10' },
      { id: 'B', text: '3/5' },
    ]);
  });

  it('reads assertion-reason context and unknown types with options', () => {
    const result = readQuiz([
      {
        type: 'assertion_reason',
        question_text: 'Choose the right option.',
        content: {
          assertion: 'Metals conduct',
          reason: 'They have free electrons',
          options: ['a', 'b'],
        },
      },
      { type: 'weird', question: 'Pick one', options: ['x', 'y'] },
    ]);
    expect(result?.questions[0]?.context).toBe(
      'Assertion: Metals conduct\nReason: They have free electrons',
    );
    expect(result?.questions[1]?.type).toBe('mcq_single');
    expect(result?.questions[1]?.options.map((o) => o.id)).toEqual(['A', 'B']);
  });

  it('returns null with no usable questions', () => {
    expect(readQuiz({ questions: [{ type: 'mcq_single' }] })).toBeNull();
    expect(readQuiz([])).toBeNull();
  });
});

describe('toPublicQuestions', () => {
  it('never includes answers or explanations', () => {
    const result = readQuiz(quiz);
    if (!result) throw new Error('quiz should parse');
    const json = JSON.stringify(toPublicQuestions(result));
    expect(json).not.toContain('correct_option_id');
    expect(json).not.toContain('answerKey');
    expect(json).not.toContain('5/6');
    expect(json).not.toContain('Add the numerators');
    expect(json).not.toContain('distractor_rationale');
  });
});

describe('validateTaughtContent', () => {
  it('accepts readable notes and quizzes and rejects empty ones', () => {
    expect(validateTaughtContent('notes', notes)).toBeNull();
    expect(validateTaughtContent('quiz', quiz)).toBeNull();
    expect(validateTaughtContent('notes', {})).toMatch(/notes must be/);
    expect(validateTaughtContent('quiz', [])).toMatch(/quiz must contain/);
  });
});

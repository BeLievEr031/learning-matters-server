import { studentsRepository } from '../students/students.repository.js';
import { resolveActiveStudent } from './lessons.service.js';
import { progressRepository, type SubjectProgressRow } from './progress.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days of activity history returned for the calendar heatmap. */
export const HEATMAP_DAYS = 35;

/** Local YYYY-MM-DD for an instant, given the student's UTC offset. */
export function localDay(at: Date, tzMinutes: number): string {
  return new Date(at.getTime() + tzMinutes * 60_000).toISOString().slice(0, 10);
}

function previousDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/**
 * Current streak: consecutive active days ending today, or ending yesterday if
 * the student hasn't studied yet today (the streak isn't lost until the day ends).
 * Longest: the longest run of consecutive days in `days`.
 */
export function computeStreak(days: string[], today: string): { current: number; longest: number } {
  const set = new Set(days);
  let current = 0;
  let cursor = set.has(today) ? today : previousDay(today);
  while (set.has(cursor)) {
    current += 1;
    cursor = previousDay(cursor);
  }
  let longest = 0;
  let run = 0;
  let last: string | null = null;
  for (const d of [...set].sort()) {
    run = last !== null && previousDay(d) === last ? run + 1 : 1;
    longest = Math.max(longest, run);
    last = d;
  }
  return { current, longest };
}

export interface Badge {
  id: string;
  label: string;
  description: string;
  earned: boolean;
}

export function computeBadges(input: {
  quizzesTaken: number;
  bestQuizPercent: number;
  longestStreak: number;
  lessonsRead: number;
  labsDone: number;
}): Badge[] {
  return [
    {
      id: 'first-quiz',
      label: 'First quiz',
      description: 'Take your first quiz',
      earned: input.quizzesTaken >= 1,
    },
    {
      id: 'full-marks',
      label: 'Full marks',
      description: 'Score 100% on a quiz',
      earned: input.bestQuizPercent >= 100,
    },
    {
      id: 'bookworm',
      label: 'Bookworm',
      description: 'Finish reading 10 lessons',
      earned: input.lessonsRead >= 10,
    },
    {
      id: 'streak-7',
      label: '7-day streak',
      description: 'Study 7 days in a row',
      earned: input.longestStreak >= 7,
    },
    {
      id: 'lab-explorer',
      label: 'Lab explorer',
      description: 'Finish 3 lab practicals',
      earned: input.labsDone >= 3,
    },
  ];
}

export interface StudentProgress {
  streak: { current: number; longest: number; today: string; activeDays: string[] };
  totals: {
    lessonsRead: number;
    lessonsTotal: number;
    quizzesTaken: number;
    quizAvgPercent: number | null;
    labsDone: number;
    labsTotal: number;
  };
  subjects: SubjectProgressRow[];
  quizTrend: { percent: number; submittedAt: string; title: string | null }[];
  recent: {
    kind: 'read' | 'quiz' | 'lab';
    title: string;
    subjectName: string;
    at: string;
    value: number;
    topicId: string | null;
    refId: string;
  }[];
  badges: Badge[];
}

/** The student's Progress tab (S20): streak, totals, subjects, quiz trend, recent activity, badges. */
export class ProgressService {
  constructor(
    private readonly repo = progressRepository,
    private readonly studentsRepo = studentsRepository,
  ) {}

  async get(userId: string, tzMinutes: number, now = new Date()): Promise<StudentProgress> {
    const { studentId, gradeId } = await resolveActiveStudent(this.studentsRepo, userId);
    const today = localDay(now, tzMinutes);
    // Enough history for the heatmap and a long streak.
    const since = new Date(now.getTime() - 120 * DAY_MS);

    const [subjects, days, trend, recent] = await Promise.all([
      this.repo.bySubject(studentId, gradeId),
      this.repo.activeDays(studentId, since, tzMinutes),
      this.repo.quizTrend(studentId, 10),
      this.repo.recentActivity(studentId, 15),
    ]);

    const sum = (pick: (s: SubjectProgressRow) => number) =>
      subjects.reduce((n, s) => n + pick(s), 0);
    const quizzesTaken = sum((s) => s.quizzesTaken);
    const weighted = subjects.reduce((n, s) => n + (s.quizAvgPercent ?? 0) * s.quizzesTaken, 0);
    const streak = computeStreak(days, today);
    const heatmapStart = new Date(Date.parse(`${today}T00:00:00Z`) - (HEATMAP_DAYS - 1) * DAY_MS)
      .toISOString()
      .slice(0, 10);

    const totals = {
      lessonsRead: sum((s) => s.lessonsRead),
      lessonsTotal: sum((s) => s.lessonsTotal),
      quizzesTaken,
      quizAvgPercent: quizzesTaken > 0 ? Math.round(weighted / quizzesTaken) : null,
      labsDone: sum((s) => s.labsDone),
      labsTotal: sum((s) => s.labsTotal),
    };

    return {
      streak: {
        ...streak,
        today,
        activeDays: days.filter((d) => d >= heatmapStart && d <= today),
      },
      totals,
      subjects,
      quizTrend: trend.map((t) => ({ ...t, submittedAt: t.submittedAt.toISOString() })),
      recent: recent.map((r) => ({ ...r, at: r.at.toISOString() })),
      badges: computeBadges({
        quizzesTaken,
        bestQuizPercent: Math.max(0, ...trend.map((t) => t.percent)),
        longestStreak: streak.longest,
        lessonsRead: totals.lessonsRead,
        labsDone: totals.labsDone,
      }),
    };
  }
}

export const progressService = new ProgressService();

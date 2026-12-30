import { studentsRepository } from '../students/students.repository.js';
import { lessonsRepository } from '../lessons/lessons.repository.js';
import { resolveActiveStudent } from '../lessons/lessons.service.js';
import { notificationsRepository, type DevicePlatform } from './notifications.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back the inbox looks. */
export const INBOX_DAYS = 14;

export interface InboxItem {
  id: string;
  kind: 'new_lesson' | 'quiz_pending';
  title: string;
  body: string;
  at: string;
  /** New lessons stay unread until opened; pending quizzes until taken. */
  unread: boolean;
  topicId: string;
}

/**
 * Notifications for the student app: push devices, and the inbox (S24), which is
 * built from lessons and quiz attempts rather than stored separately.
 */
export class NotificationsService {
  constructor(
    private readonly repo = notificationsRepository,
    private readonly lessonsRepo = lessonsRepository,
    private readonly studentsRepo = studentsRepository,
  ) {}

  async registerDevice(userId: string, token: string, platform: DevicePlatform): Promise<void> {
    await this.repo.upsertToken(userId, token, platform);
  }

  async removeDevice(userId: string, token: string): Promise<void> {
    await this.repo.removeToken(userId, token);
  }

  async inbox(
    userId: string,
    now = new Date(),
  ): Promise<{ items: InboxItem[]; unreadCount: number }> {
    const { studentId, gradeId } = await resolveActiveStudent(this.studentsRepo, userId);
    const [lessons, attempted] = await Promise.all([
      this.lessonsRepo.list({
        gradeId,
        studentId,
        from: new Date(now.getTime() - INBOX_DAYS * DAY_MS),
        limit: 50,
      }),
      this.repo.attemptedLessonIds(studentId),
    ]);

    const items: InboxItem[] = [];
    for (const l of lessons) {
      const title = l.title?.trim() ? l.title.trim() : l.chapterTitle;
      items.push({
        id: `lesson-${l.topicId}`,
        kind: 'new_lesson',
        title: `New notes: ${title}`,
        body: `${l.subjectName} · Chapter ${String(l.chapterNumber)}, ${l.chapterTitle}`,
        at: l.createdAt.toISOString(),
        unread: l.readProgress === null,
        topicId: l.topicId,
      });
      // Opened the lesson but haven't taken its quiz yet.
      if (l.hasQuiz && l.lastReadAt !== null && !attempted.has(l.id)) {
        items.push({
          id: `quiz-${l.topicId}`,
          kind: 'quiz_pending',
          title: `Quiz waiting: ${title}`,
          body: `${l.subjectName} · Check what you remember from this lesson.`,
          at: l.lastReadAt.toISOString(),
          unread: true,
          topicId: l.topicId,
        });
      }
    }
    items.sort((a, b) => b.at.localeCompare(a.at));
    return { items, unreadCount: items.filter((i) => i.unread).length };
  }
}

export const notificationsService = new NotificationsService();

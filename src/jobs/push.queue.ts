import type { Job, Queue } from 'bullmq';
import { createQueue } from './queue.factory.js';
import { logger } from '../lib/logger.js';
import { sendExpoPush, type PushMessage } from '../lib/expo-push.js';
import { notificationsRepository } from '../modules/notifications/notifications.repository.js';

/** "The notes for a lesson are ready": push to every student of the lesson's grade. */
export interface LessonReadyJobData {
  taughtMaterialId: string;
}

export const PUSH_QUEUE_NAME = 'push';

let pushQueue: Queue<LessonReadyJobData> | null = null;

/** Created on first use, so loading the API (or a test) doesn't open a Redis connection. */
function queue(): Queue<LessonReadyJobData> {
  pushQueue ??= createQueue<LessonReadyJobData>(PUSH_QUEUE_NAME);
  return pushQueue;
}

/** Queues the push once per lesson (the job id dedupes repeated saves). */
export async function enqueueLessonReady(taughtMaterialId: string): Promise<void> {
  await queue().add(
    'lesson-ready',
    { taughtMaterialId },
    { jobId: `lesson-ready-${taughtMaterialId}` },
  );
}

export async function processLessonReadyJob(
  job: Job<LessonReadyJobData>,
  repo = notificationsRepository,
  send = sendExpoPush,
): Promise<void> {
  const lesson = await repo.lessonForPush(job.data.taughtMaterialId);
  if (!lesson) return;
  const tokens = await repo.tokensForGrade(lesson.gradeId);
  if (tokens.length === 0) return;

  const title = lesson.title?.trim() ? lesson.title.trim() : 'Today’s lesson';
  const messages: PushMessage[] = tokens.map((to) => ({
    to,
    title: `New notes: ${title}`,
    body: `${lesson.subjectName} · Read the notes and take the quiz.`,
    data: { url: `lm://lesson/${lesson.topicId}` },
    channelId: 'lessons',
  }));
  const { sent, invalidTokens } = await send(messages);
  await repo.deleteTokens(invalidTokens);
  logger.info(
    { jobId: job.id, topicId: lesson.topicId, sent, removed: invalidTokens.length },
    'Lesson-ready push sent',
  );
}

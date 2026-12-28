import { eq, isNull, and, or, lt, desc, ilike, type SQL } from 'drizzle-orm';
import { db } from '../../db/pool.js';
import { chapterNotes, type ChapterNote } from '../../db/schema/chapter-notes.js';
import type { CursorPayload } from '../../lib/pagination.js';

export interface ListStudyNotesFilters {
  /** Restrict to one school; omit only for super_admin callers. */
  schoolId?: string | undefined;
  chapterId?: string | undefined;
  subjectId?: string | undefined;
  teacherId?: string | undefined;
  isPublished?: boolean | undefined;
  search?: string | undefined;
}

export interface UpdateStudyNoteData {
  title?: string | undefined;
  content?: string | undefined;
  isPublished?: boolean | undefined;
}

/** Study notes are chapter notes with `noteType = 'study_guide'`. */
const isStudyNote = eq(chapterNotes.noteType, 'study_guide');

export class StudyNotesRepository {
  async findById(id: string): Promise<ChapterNote | null> {
    const rows = await db
      .select()
      .from(chapterNotes)
      .where(and(eq(chapterNotes.id, id), isStudyNote, isNull(chapterNotes.deletedAt)))
      .limit(1);

    return rows[0] ?? null;
  }

  /**
   * Lists study notes newest first with cursor pagination. Fetches `limit + 1`
   * rows so the caller can detect whether another page exists.
   */
  async list(
    filters: ListStudyNotesFilters,
    limit: number,
    cursor?: CursorPayload,
  ): Promise<ChapterNote[]> {
    const conditions: (SQL | undefined)[] = [isStudyNote, isNull(chapterNotes.deletedAt)];

    if (filters.schoolId) conditions.push(eq(chapterNotes.schoolId, filters.schoolId));
    if (filters.chapterId) conditions.push(eq(chapterNotes.chapterId, filters.chapterId));
    if (filters.subjectId) conditions.push(eq(chapterNotes.subjectId, filters.subjectId));
    if (filters.teacherId) conditions.push(eq(chapterNotes.teacherId, filters.teacherId));
    if (filters.isPublished !== undefined) {
      conditions.push(eq(chapterNotes.isPublished, filters.isPublished));
    }
    if (filters.search && filters.search.trim().length > 0) {
      conditions.push(ilike(chapterNotes.title, `%${filters.search.trim()}%`));
    }
    if (cursor) {
      conditions.push(
        or(
          lt(chapterNotes.createdAt, cursor.createdAt),
          and(eq(chapterNotes.createdAt, cursor.createdAt), lt(chapterNotes.id, cursor.id)),
        ),
      );
    }

    return db
      .select()
      .from(chapterNotes)
      .where(and(...conditions))
      .orderBy(desc(chapterNotes.createdAt), desc(chapterNotes.id))
      .limit(limit + 1);
  }

  async update(id: string, data: UpdateStudyNoteData): Promise<ChapterNote | null> {
    const values: Partial<typeof chapterNotes.$inferInsert> = { updatedAt: new Date() };
    if (data.title !== undefined) values.title = data.title.trim();
    if (data.content !== undefined) values.content = data.content;
    if (data.isPublished !== undefined) values.isPublished = data.isPublished;

    const rows = await db
      .update(chapterNotes)
      .set(values)
      .where(and(eq(chapterNotes.id, id), isStudyNote, isNull(chapterNotes.deletedAt)))
      .returning();

    return rows[0] ?? null;
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await db
      .update(chapterNotes)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(chapterNotes.id, id), isStudyNote, isNull(chapterNotes.deletedAt)))
      .returning({ id: chapterNotes.id });

    return rows.length > 0;
  }
}

export const studyNotesRepository = new StudyNotesRepository();

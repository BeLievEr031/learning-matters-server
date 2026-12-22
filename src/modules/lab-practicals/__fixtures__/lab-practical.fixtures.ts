import { readFileSync } from 'node:fs';
import type { School } from '../../../db/schema/schools.js';
import type { Subject, GradeSubject } from '../../../db/schema/subjects.js';
import type { Grade } from '../../../db/schema/grades.js';
import type { LabPractical } from '../../../db/schema/lab-practicals.js';
import type { StudentProfileResult } from '../../students/students.repository.js';
import type { LabPracticalSummaryRow } from '../lab-practicals.repository.js';

export const ids = {
  school: '11111111-1111-4111-a111-111111111111',
  otherSchool: '22222222-2222-4222-a222-222222222222',
  subject: '33333333-3333-4333-a333-333333333333',
  grade9: '44444444-4444-4444-a444-444444444444',
  grade10: '55555555-5555-4555-a555-555555555555',
  practical: '66666666-6666-4666-a666-666666666666',
  user: '77777777-7777-4777-a777-777777777777',
} as const;

const at = new Date('2026-12-01T10:00:00Z');

/** A real sample practical (same file the frontend ships). Fresh copy each call. */
export function zincPracticalJson(): Record<string, unknown> {
  return JSON.parse(
    readFileSync(new URL('./zinc-practical.json', import.meta.url), 'utf8'),
  ) as Record<string, unknown>;
}

export const school = {
  id: ids.school,
  name: 'Greenwood School',
  code: 'GWS',
  status: 'active',
  createdAt: at,
  updatedAt: at,
  deletedAt: null,
} as School;

export const subject: Subject = {
  id: ids.subject,
  schoolId: ids.school,
  name: 'Science',
  code: 'SCI',
  description: null,
  status: 'active',
  createdAt: at,
  updatedAt: at,
  deletedAt: null,
};

export function grade(id: string, gradeNumber: number, schoolId: string = ids.school): Grade {
  return {
    id,
    schoolId,
    boardId: '88888888-8888-4888-a888-888888888888',
    name: `Grade ${String(gradeNumber)} - A`,
    code: `G${String(gradeNumber)}A`,
    gradeNumber,
    section: 'A',
    capacity: 40,
    classTeacherId: null,
    status: 'active',
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
  };
}

export function gradeSubject(
  gradeId: string,
  status: GradeSubject['status'] = 'active',
): GradeSubject {
  return {
    id: '99999999-9999-4999-a999-999999999999',
    schoolId: ids.school,
    gradeId,
    subjectId: ids.subject,
    status,
    createdAt: at,
    updatedAt: at,
  };
}

export function practicalRow(overrides: Partial<LabPractical> = {}): LabPractical {
  return {
    id: ids.practical,
    schoolId: ids.school,
    subjectId: ids.subject,
    slug: 'zinc-dilute-sulphuric-acid',
    title: 'Reaction of zinc with dilute sulphuric acid',
    labSubject: 'chemistry',
    schemaVersion: 1,
    definition: zincPracticalJson(),
    status: 'published',
    version: 1,
    createdBy: ids.user,
    updatedBy: null,
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    ...overrides,
  };
}

export function summaryRow(
  overrides: Partial<LabPracticalSummaryRow> = {},
): LabPracticalSummaryRow {
  return {
    id: ids.practical,
    schoolId: ids.school,
    subjectId: ids.subject,
    subjectName: 'Science',
    slug: 'zinc-dilute-sulphuric-acid',
    title: 'Reaction of zinc with dilute sulphuric acid',
    labSubject: 'chemistry',
    status: 'published',
    version: 1,
    aim: 'To study the reaction of zinc with dilute sulphuric acid.',
    chapter: 'Acids, Bases and Salts',
    estimatedTime: 15,
    stepCount: 5,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

export function studentProfile(gradeId: string = ids.grade10): StudentProfileResult {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    userId: ids.user,
    schoolId: ids.school,
    schoolName: 'Greenwood School',
    schoolCode: 'GWS',
    boardId: '88888888-8888-4888-a888-888888888888',
    boardName: 'CBSE',
    boardCode: 'CBSE',
    gradeId,
    gradeName: 'Grade 10 - A',
    gradeCode: 'G10A',
    gradeNumber: 10,
    section: 'A',
    admissionNumber: 'ADM-1',
    firstName: 'Riya',
    lastName: 'Sharma',
    dateOfBirth: null,
    gender: null,
    email: null,
    phone: null,
    guardianName: null,
    guardianPhone: null,
    guardianEmail: null,
    address: null,
    status: 'active',
    createdAt: at,
    updatedAt: at,
  };
}

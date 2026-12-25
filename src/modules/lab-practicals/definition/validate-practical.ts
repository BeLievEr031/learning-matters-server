// Copied from admins-frontend/src/features/virtual-lab/core/schema/validate-practical.ts. Keep both copies in sync.

import type { z } from 'zod';
import { CURRENT_SCHEMA_VERSION, practicalSchema } from './practical.schema.js';
import type { Practical } from './practical.types.js';

export interface PracticalValidationError {
  /** Readable JSON path, e.g. `steps[3].action.target`. Empty for document-level errors. */
  path: string;
  message: string;
}

export type PracticalValidationResult =
  { ok: true; practical: Practical } | { ok: false; errors: PracticalValidationError[] };

/**
 * Lookups into the subject registries. Optional so the schema can be validated
 * on its own (e.g. in tests); the app always passes one.
 */
export interface PracticalValidationContext {
  isSubject(subjectId: string): boolean;
  hasApparatus(apparatusId: string): boolean;
  hasChemical(subjectId: string, chemicalId: string): boolean;
  hasReaction(subjectId: string, reactionId: string): boolean;
  /** Optional (physics): does this apparatus have a control / readout with this id? */
  hasControl?: (apparatusId: string, control: string) => boolean;
  hasReadout?: (apparatusId: string, readout: string) => boolean;
  /** Optional (biology): is this a structure the subject can show, e.g. "nucleus"? */
  hasStructure?: (subjectId: string, structure: string) => boolean;
}

export function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((acc, key) => {
    if (typeof key === 'number') return `${acc}[${String(key)}]`;
    const name = String(key);
    return acc ? `${acc}.${name}` : name;
  }, '');
}

function fromZodIssues(issues: z.core.$ZodIssue[]): PracticalValidationError[] {
  return issues.map((issue) => {
    let message = issue.message;
    if (issue.code === 'invalid_type' && /received undefined/i.test(message)) {
      message = 'is required';
    }
    return { path: formatPath(issue.path), message };
  });
}

/** Older documents would be upgraded here before validation (v1 is the first version). */
function migrate(raw: Record<string, unknown>): Record<string, unknown> {
  return raw;
}

function registryErrors(
  practical: Practical,
  context: PracticalValidationContext,
): PracticalValidationError[] {
  const errors: PracticalValidationError[] = [];
  const subject = practical.subject;

  if (!context.isSubject(subject)) {
    errors.push({
      path: 'subject',
      message: `"${subject}" is not an available lab subject`,
    });
    return errors;
  }

  practical.apparatus.forEach((a, i) => {
    if (!context.hasApparatus(a.apparatusId)) {
      errors.push({
        path: `apparatus[${String(i)}].apparatusId`,
        message: `"${a.apparatusId}" is not in the apparatus registry`,
      });
    }
    a.initialContents?.forEach((c, j) => {
      if (!context.hasChemical(subject, c.chemicalId)) {
        errors.push({
          path: `apparatus[${String(i)}].initialContents[${String(j)}].chemicalId`,
          message: `"${c.chemicalId}" is not in the ${subject} chemical catalogue`,
        });
      }
    });
  });

  practical.chemicals.forEach((c, i) => {
    if (!context.hasChemical(subject, c.chemicalId)) {
      errors.push({
        path: `chemicals[${String(i)}].chemicalId`,
        message: `"${c.chemicalId}" is not in the ${subject} chemical catalogue`,
      });
    }
  });

  const apparatusOf = new Map(practical.apparatus.map((a) => [a.instanceId, a.apparatusId]));
  const { hasControl, hasReadout } = context;
  if (hasControl) {
    practical.apparatus.forEach((a, i) => {
      for (const control of Object.keys(a.settings ?? {})) {
        if (!hasControl(a.apparatusId, control)) {
          errors.push({
            path: `apparatus[${String(i)}].settings.${control}`,
            message: `"${a.apparatusId}" has no control called "${control}"`,
          });
        }
      }
    });
  }

  practical.steps.forEach((step, i) => {
    const { action } = step;
    const targetApparatus = action.target ? apparatusOf.get(action.target) : undefined;
    if (
      targetApparatus &&
      action.control &&
      hasControl &&
      !hasControl(targetApparatus, action.control)
    ) {
      errors.push({
        path: `steps[${String(i)}].action.control`,
        message: `"${targetApparatus}" has no control called "${action.control}"`,
      });
    }
    const readouts = [
      ...(action.readout ? [{ id: action.readout, path: 'readout' }] : []),
      ...(typeof action.until === 'object'
        ? [{ id: action.until.readout, path: 'until.readout' }]
        : []),
    ];
    for (const r of readouts) {
      if (targetApparatus && hasReadout && !hasReadout(targetApparatus, r.id)) {
        errors.push({
          path: `steps[${String(i)}].action.${r.path}`,
          message: `"${targetApparatus}" has no reading called "${r.id}"`,
        });
      }
    }

    if (
      action.structure !== undefined &&
      context.hasStructure &&
      !context.hasStructure(subject, action.structure)
    ) {
      errors.push({
        path: `steps[${String(i)}].action.structure`,
        message: `"${action.structure}" is not a structure the ${subject} lab can show`,
      });
    }

    const reactionId = step.outcome?.reactionId;
    if (reactionId !== undefined && !context.hasReaction(subject, reactionId)) {
      errors.push({
        path: `steps[${String(i)}].outcome.reactionId`,
        message: `"${reactionId}" is not in the ${subject} reaction table`,
      });
    }
  });

  return errors;
}

/**
 * Validates raw practical JSON. Never throws: returns readable errors instead.
 */
export function validatePractical(
  raw: unknown,
  context?: PracticalValidationContext,
): PracticalValidationResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      errors: [{ path: '', message: 'Practical must be a JSON object' }],
    };
  }

  const doc = raw as Record<string, unknown>;
  const version = doc.schemaVersion;
  if (version === undefined) {
    return {
      ok: false,
      errors: [{ path: 'schemaVersion', message: 'is required' }],
    };
  }
  if (typeof version !== 'number' || version > CURRENT_SCHEMA_VERSION || version < 1) {
    return {
      ok: false,
      errors: [
        {
          path: 'schemaVersion',
          message: `version ${JSON.stringify(version)} is not supported (this app reads version ${String(CURRENT_SCHEMA_VERSION)})`,
        },
      ],
    };
  }

  const parsed = practicalSchema.safeParse(migrate(doc));
  if (!parsed.success) {
    return { ok: false, errors: fromZodIssues(parsed.error.issues) };
  }

  if (context) {
    const errors = registryErrors(parsed.data, context);
    if (errors.length > 0) return { ok: false, errors };
  }

  return { ok: true, practical: parsed.data };
}

/** Parses a JSON string first; JSON syntax errors become a readable validation error. */
export function validatePracticalJson(
  json: string,
  context?: PracticalValidationContext,
): PracticalValidationResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown error';
    return {
      ok: false,
      errors: [{ path: '', message: `Invalid JSON: ${detail}` }],
    };
  }
  return validatePractical(raw, context);
}

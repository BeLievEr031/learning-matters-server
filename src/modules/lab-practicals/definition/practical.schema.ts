// Copied from admins-frontend/admins-frontend/src/features/virtual-lab/core/schema/practical.schema.ts. Keep both copies in sync.

import { z } from 'zod';
import { ACTION_RULES, ACTION_TYPES, BENCH, EFFECTS, UNITS } from './constants.js';

/**
 * Practical JSON schema, version 1.
 *
 * Structural rules live in the Zod objects; rules that compare fields with each
 * other (references between steps and apparatus, per-action requirements) live
 * in `superRefine` so every problem is reported with a precise path.
 * Rules that need the subject registries (does "beaker" exist?) are checked in
 * `validatePractical()` with a lookup context.
 */

export const CURRENT_SCHEMA_VERSION = 1;

const id = z
  .string()
  .min(1, 'must not be empty')
  .max(80)
  .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'use letters, numbers, "-" or "_" only');

const nonEmptyText = z.string().trim().min(1, 'must not be empty');

const quantitySchema = z.object({
  value: z.number().positive('must be greater than 0'),
  unit: z.enum(UNITS),
  tolerance: z.number().min(0, 'must be 0 or more').optional(),
});

const contentSchema = z.object({
  chemicalId: id,
  amount: z.number().positive('must be greater than 0'),
  unit: z.enum(UNITS),
});

const apparatusInstanceSchema = z.object({
  instanceId: id,
  apparatusId: id,
  label: z.string().trim().max(60).optional(),
  position: z.object({
    x: z
      .number()
      .min(0)
      .max(BENCH.width, `must be between 0 and ${String(BENCH.width)}`),
    y: z
      .number()
      .min(0)
      .max(BENCH.height, `must be between 0 and ${String(BENCH.height)}`),
  }),
  attachedTo: id.optional(),
  initialContents: z.array(contentSchema).optional(),
});

const chemicalUseSchema = z.object({
  chemicalId: id,
  container: id,
  /** Amount initially in the container; defaults to the container's capacity. */
  amount: z.number().positive().optional(),
  overrides: z
    .object({
      concentration: z.string().optional(),
      colour: z.string().optional(),
      safetyNotes: z.array(z.string()).optional(),
    })
    .optional(),
});

const optionSchema = z.object({ id, text: nonEmptyText });

const actionSchema = z.object({
  type: z.enum(ACTION_TYPES),
  source: id.optional(),
  target: id.optional(),
  tool: id.optional(),
  quantity: quantitySchema.optional(),
  duration: z.number().positive('must be greater than 0').optional(),
  until: z.literal('endpoint').optional(),
  options: z.array(optionSchema).min(2, 'needs at least 2 options').optional(),
  correctOptionId: id.optional(),
});

const visualChangeSchema = z.object({
  target: id,
  colour: z.string().optional(),
  effects: z.array(z.enum(EFFECTS)).optional(),
  precipitateColour: z.string().optional(),
});

const stepSchema = z.object({
  id,
  instruction: nonEmptyText,
  action: actionSchema,
  hints: z.array(nonEmptyText).min(1, 'needs at least one hint'),
  outcome: z
    .object({
      reactionId: id.optional(),
      visual: z.array(visualChangeSchema).optional(),
      observation: nonEmptyText,
    })
    .optional(),
});

const practicalObjectSchema = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id,
  title: nonEmptyText,
  subject: id,
  grade: nonEmptyText,
  chapter: z.string().trim().optional(),
  aim: nonEmptyText,
  theory: nonEmptyText,
  estimatedTime: z.number().int().positive('must be a whole number of minutes'),
  apparatus: z.array(apparatusInstanceSchema).min(1, 'needs at least one apparatus item'),
  chemicals: z.array(chemicalUseSchema),
  steps: z.array(stepSchema).min(1, 'needs at least one step'),
  conclusion: nonEmptyText,
  precautions: z.array(nonEmptyText),
});

interface Issue {
  path: (string | number)[];
  message: string;
}

function findDuplicates(values: string[]): Set<string> {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) dupes.add(value);
    seen.add(value);
  }
  return dupes;
}

/** Cross-field rules that need the whole document. Exported for unit tests. */
export function crossFieldIssues(practical: z.infer<typeof practicalObjectSchema>): Issue[] {
  const issues: Issue[] = [];
  const instanceIds = new Set(practical.apparatus.map((a) => a.instanceId));

  const dupInstances = findDuplicates(practical.apparatus.map((a) => a.instanceId));
  practical.apparatus.forEach((a, i) => {
    if (dupInstances.has(a.instanceId)) {
      issues.push({
        path: ['apparatus', i, 'instanceId'],
        message: `"${a.instanceId}" is used more than once`,
      });
    }
    if (a.attachedTo !== undefined) {
      if (a.attachedTo === a.instanceId) {
        issues.push({
          path: ['apparatus', i, 'attachedTo'],
          message: 'cannot attach an item to itself',
        });
      } else if (!instanceIds.has(a.attachedTo)) {
        issues.push({
          path: ['apparatus', i, 'attachedTo'],
          message: `"${a.attachedTo}" is not an apparatus instance in this practical`,
        });
      }
    }
  });

  const dupChemicals = findDuplicates(practical.chemicals.map((c) => c.chemicalId));
  practical.chemicals.forEach((c, i) => {
    if (dupChemicals.has(c.chemicalId)) {
      issues.push({
        path: ['chemicals', i, 'chemicalId'],
        message: `"${c.chemicalId}" is listed more than once`,
      });
    }
    if (!instanceIds.has(c.container)) {
      issues.push({
        path: ['chemicals', i, 'container'],
        message: `"${c.container}" is not an apparatus instance in this practical`,
      });
    }
  });

  const dupSteps = findDuplicates(practical.steps.map((s) => s.id));
  practical.steps.forEach((step, i) => {
    const at = (...rest: (string | number)[]) => ['steps', i, ...rest];
    if (dupSteps.has(step.id)) {
      issues.push({ path: at('id'), message: `step id "${step.id}" is used more than once` });
    }

    const { action } = step;
    const rule = ACTION_RULES[action.type];
    for (const field of rule.requires) {
      if (action[field] === undefined) {
        issues.push({
          path: at('action', field),
          message: `is required for a "${action.type}" step`,
        });
      }
    }
    if (action.type === 'titrate' && action.quantity === undefined && action.until === undefined) {
      issues.push({
        path: at('action', 'quantity'),
        message: 'a "titrate" step needs a quantity or "until": "endpoint"',
      });
    }
    if (action.quantity && rule.units && !rule.units.includes(action.quantity.unit)) {
      issues.push({
        path: at('action', 'quantity', 'unit'),
        message: `"${action.quantity.unit}" is not valid for "${action.type}" (use ${rule.units.join(', ')})`,
      });
    }
    for (const field of ['source', 'target', 'tool'] as const) {
      const ref = action[field];
      if (ref !== undefined && !instanceIds.has(ref)) {
        issues.push({
          path: at('action', field),
          message: `"${ref}" is not an apparatus instance in this practical`,
        });
      }
    }
    if (action.type === 'observe' && action.options) {
      const optionIds = action.options.map((o) => o.id);
      findDuplicates(optionIds).forEach((dup) =>
        issues.push({
          path: at('action', 'options'),
          message: `option id "${dup}" is used more than once`,
        }),
      );
      if (action.correctOptionId === undefined) {
        issues.push({
          path: at('action', 'correctOptionId'),
          message: 'is required for an "observe" step',
        });
      } else if (!optionIds.includes(action.correctOptionId)) {
        issues.push({
          path: at('action', 'correctOptionId'),
          message: `"${action.correctOptionId}" is not one of the options`,
        });
      }
    }
    step.outcome?.visual?.forEach((change, v) => {
      if (!instanceIds.has(change.target)) {
        issues.push({
          path: at('outcome', 'visual', v, 'target'),
          message: `"${change.target}" is not an apparatus instance in this practical`,
        });
      }
    });
  });

  return issues;
}

export const practicalSchema = practicalObjectSchema.superRefine((practical, ctx) => {
  for (const issue of crossFieldIssues(practical)) {
    ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  }
});

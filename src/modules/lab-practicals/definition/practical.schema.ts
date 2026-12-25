// Copied from admins-frontend/src/features/virtual-lab/core/schema/practical.schema.ts. Keep both copies in sync.

import { z } from 'zod';
import { ACTION_RULES, ACTION_TYPES, BENCH, EFFECTS, UNITS } from './constants.js';
import { parseFormula } from './formula.js';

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
  /** Starting values for the item's controls, e.g. { "resistance": 10 }. */
  settings: z.record(id, z.number()).optional(),
  /**
   * Biology: starting state of a specimen item, read by the subject
   * simulation, e.g. a leaf { "destarched": false, "maskedFraction": 0.4 }.
   */
  state: z.record(id, z.union([z.number(), z.boolean(), z.string()])).optional(),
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

/** Where a read/time step writes its value: a cell of an observation table (rows start at 1). */
const recordSchema = z.object({
  table: id,
  row: z.number().int().min(1, 'rows start at 1'),
  column: id,
});

/**
 * Required circuit shape. `series` parts must form one closed loop; each
 * `parallel` part must be connected across another part (both leads).
 */
const circuitSchema = z.object({
  series: z.array(id).min(2, 'needs at least 2 parts in the loop'),
  parallel: z.array(z.object({ part: id, across: id })).optional(),
});

const actionSchema = z.object({
  type: z.enum(ACTION_TYPES),
  source: id.optional(),
  target: id.optional(),
  tool: id.optional(),
  quantity: quantitySchema.optional(),
  duration: z.number().positive('must be greater than 0').optional(),
  /** titrate: "endpoint"; position: until a readout reaches `min`. */
  until: z.union([z.literal('endpoint'), z.object({ readout: id, min: z.number() })]).optional(),
  options: z.array(optionSchema).min(2, 'needs at least 2 options').optional(),
  correctOptionId: id.optional(),
  // Physics
  circuit: circuitSchema.optional(),
  control: id.optional(),
  value: z.number().optional(),
  /** Allowed difference for set / read / time (same unit as the value). */
  tolerance: z.number().min(0, 'must be 0 or more').optional(),
  /** switch: true = close / turn on (default). */
  on: z.boolean().optional(),
  readout: id.optional(),
  /** time: number of oscillations to time. */
  count: z.number().int().positive('must be a whole number greater than 0').optional(),
  record: recordSchema.optional(),
  // Biology
  /** identify: the structure to tap in the microscope view, e.g. "nucleus". */
  structure: id.optional(),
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

const columnSchema = z.object({
  id,
  label: nonEmptyText,
  unit: z.string().trim().max(20).optional(),
  /** Computed from other columns of the same row, e.g. "v / i". */
  formula: z.string().optional(),
  /** Decimal places shown (default 2). */
  decimals: z.number().int().min(0).max(6).optional(),
});

const tableSchema = z.object({
  id,
  title: nonEmptyText,
  columns: z.array(columnSchema).min(1, 'needs at least one column'),
  rows: z.number().int().min(1).max(20, 'at most 20 rows'),
  graph: z.object({ x: id, y: id, title: z.string().optional() }).optional(),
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
  /** Observation tables filled by read/time steps (physics). */
  tables: z.array(tableSchema).optional(),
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

  // ── Observation tables ──
  const tables = practical.tables ?? [];
  findDuplicates(tables.map((t) => t.id)).forEach((dup) =>
    issues.push({
      path: ['tables'],
      message: `table id "${dup}" is used more than once`,
    }),
  );
  tables.forEach((table, t) => {
    const columnIds = table.columns.map((c) => c.id);
    findDuplicates(columnIds).forEach((dup) =>
      issues.push({
        path: ['tables', t, 'columns'],
        message: `column id "${dup}" is used more than once`,
      }),
    );
    table.columns.forEach((column, c) => {
      if (column.formula === undefined) return;
      const parsed = parseFormula(column.formula);
      if (!parsed.ok) {
        issues.push({
          path: ['tables', t, 'columns', c, 'formula'],
          message: `formula ${parsed.error}`,
        });
        return;
      }
      // Only earlier, entered columns: no loops between formulas.
      const allowed = new Set(
        table.columns
          .slice(0, c)
          .filter((col) => col.formula === undefined)
          .map((col) => col.id),
      );
      for (const name of parsed.identifiers) {
        if (!allowed.has(name)) {
          issues.push({
            path: ['tables', t, 'columns', c, 'formula'],
            message: `"${name}" must be an earlier column that is entered, not calculated`,
          });
        }
      }
    });
    if (table.graph) {
      for (const axis of ['x', 'y'] as const) {
        if (!columnIds.includes(table.graph[axis])) {
          issues.push({
            path: ['tables', t, 'graph', axis],
            message: `"${table.graph[axis]}" is not a column of this table`,
          });
        }
      }
    }
  });
  const tableById = new Map(tables.map((t) => [t.id, t]));

  const dupSteps = findDuplicates(practical.steps.map((s) => s.id));
  practical.steps.forEach((step, i) => {
    const at = (...rest: (string | number)[]) => ['steps', i, ...rest];
    if (dupSteps.has(step.id)) {
      issues.push({
        path: at('id'),
        message: `step id "${step.id}" is used more than once`,
      });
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
    if (action.until !== undefined) {
      const endpoint = action.until === 'endpoint';
      if (action.type === 'titrate' && !endpoint) {
        issues.push({
          path: at('action', 'until'),
          message: 'use "endpoint" for a titrate step',
        });
      }
      if (action.type === 'position' && endpoint) {
        issues.push({
          path: at('action', 'until'),
          message: 'use { "readout": …, "min": … } for a position step',
        });
      }
    }
    if (action.circuit) {
      const parts = [
        ...action.circuit.series.map((part, k) => ({
          ref: part,
          path: at('action', 'circuit', 'series', k),
        })),
        ...(action.circuit.parallel ?? []).flatMap((p, k) => [
          { ref: p.part, path: at('action', 'circuit', 'parallel', k, 'part') },
          {
            ref: p.across,
            path: at('action', 'circuit', 'parallel', k, 'across'),
          },
        ]),
      ];
      for (const { ref, path } of parts) {
        if (!instanceIds.has(ref)) {
          issues.push({
            path,
            message: `"${ref}" is not an apparatus instance in this practical`,
          });
        }
      }
      findDuplicates(action.circuit.series).forEach((dup) =>
        issues.push({
          path: at('action', 'circuit', 'series'),
          message: `"${dup}" is listed more than once`,
        }),
      );
    }
    if (action.record) {
      const table = tableById.get(action.record.table);
      if (!table) {
        issues.push({
          path: at('action', 'record', 'table'),
          message: `"${action.record.table}" is not a table in this practical`,
        });
      } else {
        const column = table.columns.find((c) => c.id === action.record?.column);
        if (!column) {
          issues.push({
            path: at('action', 'record', 'column'),
            message: `"${action.record.column}" is not a column of table "${table.id}"`,
          });
        } else if (column.formula !== undefined) {
          issues.push({
            path: at('action', 'record', 'column'),
            message: `"${column.id}" is calculated by a formula, so it can't be recorded into`,
          });
        }
        if (action.record.row > table.rows) {
          issues.push({
            path: at('action', 'record', 'row'),
            message: `table "${table.id}" has only ${String(table.rows)} rows`,
          });
        }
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
    if (
      (action.type === 'mount' || action.type === 'cover') &&
      action.source !== undefined &&
      action.source === action.target
    ) {
      issues.push({
        path: at('action', 'target'),
        message: 'must be a different item from the source',
      });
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
    ctx.addIssue({
      code: 'custom',
      path: issue.path,
      message: issue.message,
    });
  }
});

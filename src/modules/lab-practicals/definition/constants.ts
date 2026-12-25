// Copied from admins-frontend/src/features/virtual-lab/core/schema/constants.ts. Keep both copies in sync.

/**
 * Shared vocabulary of the virtual lab. Subject-agnostic.
 */

/** Bench coordinate space used by practical JSON positions (SVG viewBox). */
export const BENCH = { width: 1000, height: 600 } as const;

export const UNITS = ['ml', 'g', 'drops', 'pieces', 's'] as const;
export type Unit = (typeof UNITS)[number];

export const ACTION_TYPES = [
  'place',
  'pour',
  'add',
  'measure',
  'transfer',
  'titrate',
  'heat',
  'stir',
  'filter',
  'connect',
  'test',
  'wait',
  'observe',
  // Physics
  'circuit',
  'set',
  'switch',
  'read',
  'time',
  'position',
  // Biology
  'mount',
  'cover',
  'identify',
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const EFFECTS = [
  'bubbles',
  'precipitate',
  'steam',
  'smoke',
  'flame',
  'swirl',
  'pop',
] as const;
export type Effect = (typeof EFFECTS)[number];

export const CHEMICAL_STATES = ['solid', 'liquid', 'gas'] as const;
export type ChemicalState = (typeof CHEMICAL_STATES)[number];

export const HAZARDS = ['none', 'irritant', 'corrosive', 'flammable', 'toxic'] as const;
export type Hazard = (typeof HAZARDS)[number];

type ActionField =
  | 'source'
  | 'target'
  | 'tool'
  | 'quantity'
  | 'duration'
  | 'options'
  | 'circuit'
  | 'control'
  | 'value'
  | 'readout'
  | 'count'
  | 'until'
  | 'structure';

/**
 * What each action type needs in a step definition. Used by schema validation
 * now and by the engine's action validators later, so the two never disagree.
 *
 * - `requires`: fields that must be present.
 * - `units`: allowed quantity units (when a quantity is given).
 */
export const ACTION_RULES: Record<
  ActionType,
  { requires: ActionField[]; units?: Unit[]; description: string }
> = {
  place: {
    requires: ['source', 'target'],
    description: 'Move apparatus onto/into another',
  },
  pour: {
    requires: ['source', 'target', 'quantity'],
    units: ['ml'],
    description: 'Pour liquid from a container into another',
  },
  add: {
    requires: ['source', 'target', 'quantity'],
    units: ['g', 'drops', 'pieces', 'ml'],
    description: 'Add a solid with a spatula or drops with a dropper',
  },
  measure: {
    requires: ['source', 'target', 'quantity'],
    units: ['ml'],
    description: 'Pour into a measuring vessel up to a reading',
  },
  transfer: {
    requires: ['source', 'target', 'quantity'],
    units: ['ml'],
    description: 'Draw liquid with a pipette and release it into a target',
  },
  titrate: {
    requires: ['source', 'target'],
    units: ['ml'],
    description: 'Add from a burette dropwise until a volume or the endpoint',
  },
  heat: {
    requires: ['target', 'duration'],
    description: 'Heat a target with a burner',
  },
  stir: {
    requires: ['target', 'tool', 'duration'],
    description: 'Stir a target with a glass rod',
  },
  filter: {
    requires: ['source', 'target'],
    description: 'Pour through a funnel with filter paper',
  },
  connect: {
    requires: ['source', 'target', 'tool'],
    description: 'Connect two vessels with a delivery tube',
  },
  test: {
    requires: ['tool', 'target'],
    description: 'Bring a tool (e.g. burning splinter) to a target',
  },
  wait: {
    requires: ['duration'],
    description: 'Wait for a reaction to proceed',
  },
  observe: {
    requires: ['options'],
    description: 'Choose the correct observation',
  },
  circuit: {
    requires: ['circuit'],
    description: 'Wire the parts so the circuit has the required series loop and parallel parts',
  },
  set: {
    requires: ['target', 'control', 'value'],
    description: 'Set a control to a value',
  },
  switch: {
    requires: ['target'],
    description: 'Turn a key or switch on or off',
  },
  read: {
    requires: ['target', 'readout'],
    description: 'Read an instrument and enter the value',
  },
  time: {
    requires: ['target', 'tool', 'count'],
    description: 'Time a number of oscillations with a stopwatch',
  },
  position: {
    requires: ['target', 'control', 'until'],
    description: 'Move an item until a reading reaches a level (e.g. a sharp image)',
  },
  mount: {
    requires: ['source', 'target'],
    description: 'Put a specimen (onion peel, leaf peel) onto a slide or watch glass',
  },
  cover: {
    requires: ['target', 'tool'],
    description: 'Lower a coverslip onto a mounted specimen',
  },
  identify: {
    requires: ['target', 'structure'],
    description: 'Tap a structure (nucleus, stoma…) in the microscope view',
  },
};

export const LIQUID_UNITS: readonly Unit[] = ['ml'];

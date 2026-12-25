import { describe, expect, it } from 'vitest';
import { validatePractical } from './validate-practical.js';

const ohm = {
  schemaVersion: 1,
  id: 'ohm',
  title: "Ohm's law",
  subject: 'physics',
  grade: 'Class 10',
  aim: 'Find the resistance.',
  theory: 'V = IR.',
  estimatedTime: 20,
  apparatus: [
    { instanceId: 'cell', apparatusId: 'cell', position: { x: 100, y: 400 } },
    { instanceId: 'am', apparatusId: 'ammeter', position: { x: 300, y: 400 } },
    { instanceId: 'r', apparatusId: 'resistor', position: { x: 500, y: 400 } },
  ],
  chemicals: [],
  steps: [
    {
      id: 'wire',
      instruction: 'Connect the circuit.',
      action: { type: 'circuit', circuit: { series: ['cell', 'am', 'r'] } },
      hints: ['One loop.'],
    },
    {
      id: 'read',
      instruction: 'Read the ammeter.',
      action: {
        type: 'read',
        target: 'am',
        readout: 'current',
        record: { table: 'vi', row: 1, column: 'i' },
      },
      hints: ['Look at the pointer.'],
    },
  ],
  tables: [
    {
      id: 'vi',
      title: 'Readings',
      rows: 3,
      columns: [
        { id: 'v', label: 'V' },
        { id: 'i', label: 'I' },
        { id: 'r', label: 'R', formula: 'v / i' },
      ],
    },
  ],
  conclusion: 'R is constant.',
  precautions: ['Keep the key open when not reading.'],
};

describe('physics practical validation', () => {
  it('accepts circuit, read steps and observation tables', () => {
    expect(validatePractical(ohm).ok).toBe(true);
  });

  it('rejects unsafe or unknown formula columns', () => {
    const bad = structuredClone(ohm);
    const column = bad.tables[0]?.columns[2];
    if (column) column.formula = 'process.exit()';
    const result = validatePractical(bad);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors.map((e) => e.path)).toContain('tables[0].columns[2].formula');
  });
});

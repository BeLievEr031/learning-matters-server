import { describe, expect, it } from 'vitest';
import { validatePractical } from './validate-practical.js';

const onion = {
  schemaVersion: 1,
  id: 'onion-peel',
  title: 'Onion peel',
  subject: 'biology',
  grade: 'Class 10',
  aim: 'Observe onion cells.',
  theory: 'Plant cells have a cell wall and a nucleus.',
  estimatedTime: 15,
  apparatus: [
    { instanceId: 'onion', apparatusId: 'onion', position: { x: 100, y: 400 } },
    { instanceId: 'slide', apparatusId: 'slide', position: { x: 300, y: 400 } },
    { instanceId: 'cs', apparatusId: 'coverslip', position: { x: 400, y: 400 } },
    {
      instanceId: 'leaf',
      apparatusId: 'leaf',
      position: { x: 500, y: 400 },
      state: { maskedFraction: 0.4, destarched: true },
    },
    { instanceId: 'scope', apparatusId: 'microscope', position: { x: 700, y: 400 } },
  ],
  chemicals: [],
  steps: [
    {
      id: 'peel',
      instruction: 'Peel the onion onto the slide.',
      action: { type: 'mount', source: 'onion', target: 'slide' },
      hints: ['Use the forceps.'],
    },
    {
      id: 'cover',
      instruction: 'Lower the coverslip.',
      action: { type: 'cover', target: 'slide', tool: 'cs' },
      hints: ['Slowly.'],
    },
    {
      id: 'find',
      instruction: 'Tap a nucleus.',
      action: { type: 'identify', target: 'scope', structure: 'nucleus' },
      hints: ['The dark dot.'],
    },
  ],
  conclusion: 'Onion cells have a cell wall and a nucleus.',
  precautions: ['Lower the coverslip slowly.'],
};

describe('biology practical JSON', () => {
  it('accepts mount, cover and identify steps and a specimen state', () => {
    expect(validatePractical(onion).ok).toBe(true);
  });

  it('needs a structure for identify and a coverslip for cover', () => {
    const steps = [
      { ...onion.steps[1], action: { type: 'cover', target: 'slide' } },
      { ...onion.steps[2], action: { type: 'identify', target: 'scope' } },
    ];
    const result = validatePractical({ ...onion, steps });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.path)).toEqual(
        expect.arrayContaining(['steps[0].action.tool', 'steps[1].action.structure']),
      );
    }
  });
});

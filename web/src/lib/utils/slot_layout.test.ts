import { describe, expect, it } from 'vitest';
import { parseSlotLayout } from './slot_layout';

describe('parseSlotLayout', () => {
  it('keeps empty positions and alternate electrical modes in order', () => {
    const result = parseSlotLayout('- - x16 @ 5x16 - - - x16 @ 5x8 (or 3x4)');
    expect(result.slots).toHaveLength(7);
    expect(result.slots[0]).toMatchObject({ position: 1, physical: null });
    expect(result.slots[2]).toMatchObject({ position: 3, physical: 'x16', generation: '5', lanes: 'x16' });
    expect(result.slots[6]).toMatchObject({ position: 7, physical: 'x16', generation: '5', lanes: 'x8', note: '(or 3x4)' });
  });

  it('preserves unusual layouts as readable text', () => {
    const value = 'Front: x4 @ 4x4 Back: x16 @ 5x16';
    expect(parseSlotLayout(value)).toMatchObject({ slots: [], raw: value });
  });
});

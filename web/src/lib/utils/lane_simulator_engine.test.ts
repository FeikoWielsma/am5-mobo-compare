import { describe, it, expect } from 'vitest';
import { simulateLaneAllocation, normalizeM2Slot, getDefaultSimulatorConfig } from './lane_simulator_engine';
// Copied from the generated catalog, so the tests read the workbook's real wording.
import boards from './lane_boards.fixture.json';

type Parts = { m2?: number[]; cards?: number[]; sata?: number; gpu?: boolean };

function run(board: unknown, { m2 = [1], cards = [], sata = 0, gpu = true }: Parts = {}) {
  return simulateLaneAllocation(board, {
    gpuInstalled: gpu,
    m2Drives: m2.map((n) => ({ id: `m2_${n}`, slot: `M.2_${n}`, label: '' })),
    secondaryPcieCards: cards.map((slot) => ({ id: `card_${slot}`, slot, lanes: 4, label: '' })),
    sataDrivesCount: sata
  });
}

it('normalizes M.2 slot names', () => {
  expect(['m2_1', 'M.2 2', 'M2-3', 'm.2_4', ''].map(normalizeM2Slot)).toEqual(['M.2_1', 'M.2_2', 'M.2_3', 'M.2_4', '']);
});

describe('slots come from the board, not from defaults', () => {
  it('lists the slots and ports the sheet lists', () => {
    expect(run(boards.reverse).slotList.map((s) => [s.id, s.maxSpeed])).toEqual([
      ['gpu_primary', 'Gen 5 x16'],
      ['m2_1', 'Gen 5 x4'],
      ['m2_2', 'Gen 4 x4'],
      ['m2_3', 'Gen 4 x4'],
      ['m2_4', 'Gen 4 x4'],
      ['pcie_slot_2', 'Gen 3 x1'],
      ['pcie_slot_3', 'Gen 4 x4'],
      ['pcie_slot_4', 'Gen 4 x2'],
      ['sata', '6 Gbps']
    ]);
  });

  it('reads the GPU generation from the lane column', () => {
    expect(run(boards.plain).slots.gpu_primary.maxSpeed).toBe('Gen 4 x16');
  });

  it('does not invent slots for an unknown board', () => {
    expect(run({ model: 'Simple Board' }).slotList).toEqual([]);
  });
});

describe('GPU slot', () => {
  it.each([
    ['ASUS numbering', boards.hero, 2],
    ['ASUS numbering', boards.hero, 3],
    ['Gigabyte letters', boards.aorus, 2],
    ['Gigabyte letters', boards.aorus, 3]
  ])('drops to x8 when a sharing M.2 slot is filled (%s)', (_, board, slot) => {
    const { slots, warnings } = run(board, { m2: [1, slot] });
    expect(slots.gpu_primary.actualSpeed).toBe('Gen 5 x8');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(`M.2_${slot}`);
  });

  it('stays at x16 with only the first M.2 slot filled', () => {
    const result = run(boards.hero);
    expect(result.slots.gpu_primary.actualSpeed).toBe('Gen 5 x16');
    expect(result.overallPenalty).toBe(false);
  });

  it('is not penalised when there is no GPU', () => {
    expect(run(boards.hero, { m2: [1, 2], gpu: false }).overallPenalty).toBe(false);
  });

  it('splits x8/x8 with a card in the second CPU slot', () => {
    const { slots, cpuBudget } = run(boards.hero, { cards: [2] });
    expect(slots.gpu_primary.actualSpeed).toBe('Gen 5 x8');
    expect(slots.pcie_slot_2.actualSpeed).toBe('Gen 5 x8');
    expect(cpuBudget.used).toBe(28);
  });
});

describe('other sharing', () => {
  it('slows the PCIe slot an M.2 slot shares with', () => {
    const { slots, warnings } = run(boards.taichi, { m2: [1, 3], cards: [1] });
    expect(slots.pcie_slot_1.actualSpeed).toBe('Gen 4 x2');
    expect(warnings).toHaveLength(1);
  });

  it('slows the M.2 slot when the note says the card does it', () => {
    const { slots } = run(boards.reverse, { m2: [1, 4], cards: [4] });
    expect(slots.m2_4.actualSpeed).toBe('Gen 4 x2');
    expect(slots.pcie_slot_4.status).toBe('full_speed');
  });

  it('halves the USB4 link and keeps the rest of the note as text', () => {
    const { slots, unmodelled } = run(boards.taichi, { m2: [1, 2] });
    expect(slots.usb4.conflictReason).toContain('M.2_2');
    expect(unmodelled.join()).toContain('fully disabled');
  });

  it('turns off the SATA ports named in the note, and warns only when they are needed', () => {
    const two = run(boards.sata, { m2: [1, 3], sata: 2 });
    expect(two.slots.sata.actualSpeed).toBe('2 of 4 ports');
    expect(two.overallPenalty).toBe(false);
    expect(run(boards.sata, { m2: [1, 3], sata: 4 }).warnings[0]).toContain('only 2 working ports');
  });
});

it('adds up the CPU lanes in use', () => {
  expect(run(boards.plain).cpuBudget).toMatchObject({ total: 28, gpu: 16, m2Direct: 4, used: 24, free: 4 });
  expect(run(boards.hero).cpuBudget).toMatchObject({ gpu: 16, m2Direct: 4, m2OrUsb4: 4, used: 28, free: 0 });
});

it('handles a missing board or config', () => {
  expect(simulateLaneAllocation(null, getDefaultSimulatorConfig()).slotList).toEqual([]);
  expect(simulateLaneAllocation(boards.plain, undefined as any).slots.gpu_primary.occupied).toBe(true);
});

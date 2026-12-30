/**
 * Reads the workbook's lane-sharing notes.
 *
 * The notes are written in a small set of fixed phrasings, so everything here
 * matches an explicit statement. A note that matches none of them is reported
 * as text and never guessed at.
 */

import { parseSlotLayout } from './slot_layout';

export interface PcieSlot {
  /** Position among the populated slots, top to bottom, starting at 1. */
  order: number;
  gen: string;
  lanes: number;
  primary: boolean;
}

export interface SharingRule {
  /** Occupying any of these slot ids... */
  triggers: string[];
  /** ...has this effect on each of these slot ids. */
  victims: string[];
  action: 'disable' | 'downgrade_to_x2';
  text: string;
}

export function rawNotes(board: any): string {
  return String(board?.typed?.notes_details || board?.specs?.Notes?.Details || '');
}

/** Split notes into bullets, dropping sentences about Phoenix APUs (they are not lane sharing). */
export function noteItems(notes: string): string[] {
  return notes
    .split(/(?:^|\s+)-+\s*(?=\S)|(?:\r?\n)+/)
    .map((item) =>
      item
        .trim()
        .split(/(?<=\.)\s*(?=[A-Z])|(?<=;)\s+/)
        .filter((sentence) => !/phoenix|ryzen 8000/i.test(sentence))
        .join(' ')
        .trim()
    )
    .filter(Boolean);
}

/** Whether a note describes one slot or port affecting another. */
export function describesSharing(item: string): boolean {
  return /shares? (?:bandwidth|lanes)|\bdisables\b|will disable|\b(?:is|are|be) (?:fully )?disabled (?:when|if)|(?:is|are) disabled\.|ports are (?:fully )?disabled|\bruns? at (?:\dx)?x?\d/i.test(
    item
  );
}

/** M.2 slot numbers named in a text: "M.2_2", "M2_2" and Gigabyte's "M2B_CPU" are all slot 2. */
export function m2Numbers(text: string): number[] {
  const found = new Set<number>();
  for (const m of text.matchAll(/M\.?2(?:[_\s-]?(\d)(?!\d)|[_ ]?([A-F])(?=_|\b))/g)) {
    found.add(m[1] ? Number(m[1]) : m[2].charCodeAt(0) - 64);
  }
  return [...found];
}

const PRIMARY_SLOT = /PCIEX16(?:\(G5\))?(?:_1)?(?![_\d(])|PCI_E1\b|PCIE_1\b|1st PCIe slot|PCIE ?x16_1\b/i;

/** The M.2 slots that make the primary x16 slot run at x8, if this note says so. */
export function gpuDropTriggers(item: string): number[] {
  if (!/\brun(?:s|ning)? at (?:\dx8|x8)\b/i.test(item) || !PRIMARY_SLOT.test(item)) return [];
  // In "using M.2_2 causes PCIEX16_1 to run at x8 and M.2_3 to run at x4", M.2_3 is affected, not a cause.
  return m2Numbers(item.replace(/\band M\.?2_\d to run at.*$/i, ''));
}

/** Physical PCIe slots in board order, from the slot layout or, failing that, the lane columns. */
export function pcieSlots(board: any): PcieSlot[] {
  const slotsInfo = board?.specs?.Expansion?.['PCIe Slots'] || {};
  const layout = parseSlotLayout(String(slotsInfo['Total Slot Count_comment'] || '')).slots.filter(
    (s) => s.physical
  );
  let slots = layout.map((s) => ({ gen: s.generation || '?', lanes: Number(s.lanes?.slice(1)) }));

  if (!slots.length) {
    const columns = [board?.typed?.pcie_x16_lanes, board?.typed?.pcie_x1x4_lanes].join(',');
    slots = [...columns.matchAll(/(\d)x(\d+)/g)].map((m) => ({ gen: m[1], lanes: Number(m[2]) }));
  }

  const primaryIndex = slots.findIndex((s) => s.lanes === 16);
  return slots.map((s, i) => ({ ...s, order: i + 1, primary: i === primaryIndex }));
}

/** Resolve the secondary PCIe slots a text names to slot ids. Ambiguous names are left out. */
export function pcieSlotIds(text: string, slots: PcieSlot[]): string[] {
  const secondary = slots.filter((s) => !s.primary);
  const ids = new Set<string>();
  const add = (slot: PcieSlot | undefined) => slot && ids.add(`pcie_slot_${slot.order}`);

  const names =
    /(?:PCI_?E|PCIE_E)(\d)(?:_GEN\d)?\b(?:\s*\((\d)x(\d+)\))?|PCIEX(\d+)(?:\(G\d\))?(?:_(\d))?(?:\s*\((\d)x(\d+)\))?|PCIe (?:(\d)x|x)(\d+) slot/gi;
  for (const m of text.matchAll(names)) {
    const nth = Number(m[1] || m[5]) || null;
    const gen = m[2] || m[6] || m[8] || null;
    const lanes = Number(m[3] || m[7] || m[9]) || null;
    // "PCIEX16" is the connector size, so its lanes only come from the brackets.
    const width = lanes ?? (m[4] && m[4] !== '16' ? Number(m[4]) : null);

    if (width || gen) {
      const matches = secondary.filter((s) => (!width || s.lanes === width) && (!gen || s.gen === gen));
      if (matches.length === 1) add(matches[0]);
      else if (nth) add(m[1] ? matches.find((s) => s.order === nth) : matches[nth - 1]);
    } else if (m[1]) {
      add(secondary.find((s) => s.order === nth));
    }
  }
  return [...ids];
}

/** A note's slot-against-slot sharing rule, or null when it does not state one we can resolve. */
export function sharingRule(item: string, slots: PcieSlot[]): SharingRule | null {
  if (/usb4|sata/i.test(item) || gpuDropTriggers(item).length) return null;
  const m2 = m2Numbers(item).map((n) => `m2_${n}`);
  const pcie = pcieSlotIds(item, slots);
  if (!m2.length || !pcie.length) return null;

  if (/disables? the other/i.test(item)) {
    return { triggers: m2, victims: pcie, action: 'disable', text: item };
  }
  if (/\bdisables (?:both )?(?:PCI|PCIe slots)/i.test(item)) {
    return { triggers: m2, victims: pcie, action: 'disable', text: item };
  }
  if (/(?:run|runs|downgrade)\b[^.;]*\b(?:at|to) (?:\dx2|x2)\b/i.test(item)) {
    // "...will make M.2_4 run at x2" / "cause M.2_3 to run at x2": the M.2 slot is the one affected.
    const m2Affected = /(?:make|cause|causes) M\.?2/i.test(item) || /M\.2 slot will run at x2/i.test(item);
    const stated = item.match(/(?:make|causes?) (M\.?2\S*)/i);
    const affected = stated ? m2Numbers(stated[1]).map((n) => `m2_${n}`) : m2;
    return m2Affected
      ? { triggers: pcie, victims: affected, action: 'downgrade_to_x2', text: item }
      : { triggers: m2, victims: pcie, action: 'downgrade_to_x2', text: item };
  }
  return null;
}

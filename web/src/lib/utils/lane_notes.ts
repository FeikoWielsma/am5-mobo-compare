/**
 * Reads the workbook's lane-sharing notes.
 *
 * The notes are written in a small set of fixed phrasings, so everything here
 * matches an explicit statement and never guesses.
 */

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

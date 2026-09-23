export type SlotPosition = {
  position: number;
  physical: string | null;
  generation: string | null;
  lanes: string | null;
  note: string;
};

export type ParsedSlotLayout = {
  slots: SlotPosition[];
  note: string;
  raw: string;
};

const slotPattern = /(?:^|\s)(-|x\d+\s*@\s*(?:\d+|\?)x\d+)(?=\s|$)/gi;

export function parseSlotLayout(value: string): ParsedSlotLayout {
  const raw = value.trim();
  const slots: SlotPosition[] = [];
  let lastEnd = 0;

  for (const match of raw.matchAll(slotPattern)) {
    const token = match[1];
    const start = (match.index ?? 0) + match[0].lastIndexOf(token);
    const between = raw.slice(lastEnd, start).trim();

    if (between) {
      // Parenthetical details belong to the preceding slot. Other text can
      // change the meaning of the sequence, so leave those layouts intact.
      if (!slots.length || !/^\([^)]*\)$/.test(between)) {
        return { slots: [], note: '', raw };
      }
      slots[slots.length - 1].note = between;
    }

    const details = /^x(\d+)\s*@\s*(\d+|\?)x(\d+)$/i.exec(token);
    slots.push({
      position: slots.length + 1,
      physical: details ? `x${details[1]}` : null,
      generation: details ? details[2] : null,
      lanes: details ? `x${details[3]}` : null,
      note: ''
    });
    lastEnd = start + token.length;
  }

  if (!slots.length) return { slots: [], note: '', raw };

  const trailing = raw.slice(lastEnd).trim();
  if (/^\([^)]*\)$/.test(trailing)) {
    slots[slots.length - 1].note = trailing;
    return { slots, note: '', raw: '' };
  }
  return { slots, note: trailing, raw: '' };
}

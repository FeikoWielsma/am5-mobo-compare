import { safeString, safeNumber } from '$lib/types';

export const IGNORED_FIELDS = [
  'release',
  'notes',
  'details',
  'color',
  'heatsink',
  'pcb',
  'primary',
  'accent',
  'textaccent',
  'superiocontroller',
  'super i/o',
  'lane-sharing',
  'bifurcation',
  'website',
  'official page',
  'official website',
  'io_image',
  'image',
  'rear i/o image',
  'rear i/o view'
];

export interface ParsedSpec {
  text: string;
  score: number;
  isNumeric: boolean;
  isEmpty: boolean;
}

export interface CellDiffStatus {
  hasDiff: boolean; // Row has any differences
  isDiff: boolean;  // This specific cell is an outlier/diff
  isBest?: boolean; // Best in row
  isWorst?: boolean; // Worst in row
  isOutlier?: boolean; // Differs from majority
  isMissing?: boolean; // Empty/placeholder
  bgStyle?: string;
  borderStyle?: string;
  badge?: string;
}

export function isFieldIgnored(fieldName: string): boolean {
  const clean = fieldName.replace(/<[^>]+>/g, '').toLowerCase();
  return IGNORED_FIELDS.some((f) => clean.includes(f));
}

export function isLowerBetter(fieldName: string): boolean {
  const clean = fieldName.replace(/<[^>]+>/g, '').toLowerCase();
  return clean.includes('msrp') || clean.includes('price') || clean.includes('cost');
}

/** VCore phases: "2x12+2+1" is 24, "16+2+1" is 16. */
export function vcorePhases(text: string): number {
  const m = text.match(/(?:(\d+)\s*x\s*)?(\d+)/i);
  return m ? Number(m[1] ?? 1) * Number(m[2]) : 0;
}

/** Leading count, adding up split values such as "3+8" and "5(+2)". */
export function parseCount(text: string): number {
  const m = text.trim().match(/^\d+(?:\s*\(?\+\s*\d+\)?)*(?=\s|$)/);
  return m ? [...m[0].matchAll(/\d+/g)].reduce((sum, n) => sum + Number(n[0]), 0) : NaN;
}

const LAN_SPEEDS: [RegExp, number][] = [
  [/rtl8127|aqc113|aqc107/i, 10000],
  [/rtl8126|aqc111|aqc114|e5000/i, 5000],
  [/rtl8125|i-?22[56]-?v|e3100/i, 2500],
  [/rtl8111|rtl8168|i21[0-9]/i, 1000]
];

/** Total speed of the listed controllers in Mbps; 0 when one of them is unknown. */
export function lanSpeed(text: string): number {
  let total = 0;
  for (const part of text.split(/[,&+]/)) {
    const chip = LAN_SPEEDS.find(([pattern]) => pattern.test(part));
    const stated = part.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*G(?:b|bE)?\b/i);
    const speed = chip ? chip[1] : stated ? Number(stated[1]) * 1000 : 0;
    if (!speed) return 0;
    total += speed * (/\(?(?:2x|x2)\)?/i.test(part) ? 2 : 1);
  }
  return total;
}

export function wifiGeneration(text: string): number {
  if (/wi-?fi 7|802\.11be/i.test(text)) return 7;
  if (/wi-?fi 6e/i.test(text)) return 6.5;
  if (/wi-?fi 6|802\.11ax/i.test(text)) return 6;
  if (/wi-?fi 5|802\.11ac/i.test(text)) return 5;
  return 0;
}

/**
 * Score a value so cells in one row can be ranked. Values that have no
 * objective order (codecs, colours, vendor names) are not numeric, so they
 * are marked as different but never as best or lowest.
 */
export function parseSpecScore(raw: unknown, fieldName: string = ''): ParsedSpec {
  const text = safeString(raw);
  if (!text || ['-', 'none', 'n/a', '?', '.'].includes(text.toLowerCase())) {
    return { text: text || '-', score: -Infinity, isNumeric: false, isEmpty: true };
  }

  const ranked = (score: number): ParsedSpec =>
    Number.isFinite(score) && score !== 0
      ? { text, score, isNumeric: true, isEmpty: false }
      : { text, score: 0, isNumeric: false, isEmpty: false };

  const f = fieldName.replace(/<[^>]+>/g, '').toLowerCase();

  if (isLowerBetter(f)) return ranked(-safeNumber(text, NaN));
  if (/^lan\b|lan controller|ethernet/.test(f)) return ranked(lanSpeed(text));
  if (/wireless|wi-?fi/.test(f)) return ranked(wifiGeneration(text));
  if (/audio|codec|sound/.test(f) && !/jack/.test(f)) return ranked(NaN);

  if (/vrm|vcore|mosfet|phase/.test(f) && !/fan/.test(f)) {
    const amps = Number(text.match(/(\d+)\s*A\b/i)?.[1] || 0);
    if (/phase/.test(f)) return ranked(vcorePhases(text));
    if (/vcore|mosfet/.test(f)) return ranked(amps);
    // The combined row ranks by current capacity, which needs both numbers.
    return ranked(vcorePhases(text) * amps);
  }

  if (/x16|electrical|lanes/.test(f) && /\d+x\d+/.test(text)) {
    let score = 0;
    [...text.matchAll(/(\d+)x(\d+)/g)].slice(0, 4).forEach((m, i) => {
      score += (Number(m[1]) * 100 + Number(m[2])) * Math.pow(1000, 3 - i);
    });
    return ranked(score);
  }

  if (f.includes('m.2')) {
    const lists = [...text.matchAll(/(\d+)\*(\d+)x(\d+)/g)];
    if (lists.length) {
      const slots = lists.reduce((sum, m) => sum + Number(m[1]), 0);
      const bandwidth = lists.reduce((sum, m) => sum + Number(m[1]) * Math.pow(2, Number(m[2])) * Number(m[3]), 0);
      return ranked(slots * 10000 + bandwidth);
    }
  }

  if (f.includes('usb-c header')) {
    const headers = [...text.matchAll(/(\d+)\*(\d+)g/gi)];
    return ranked(headers.reduce((sum, m) => sum + Number(m[1]) * Number(m[2]), 0));
  }

  // More power plugs is a requirement, not a win
  if (/-pin/i.test(text)) return ranked(NaN);

  if (/debug|diag|flash/.test(f)) {
    const lower = text.toLowerCase();
    let score = 0;
    if (lower.includes('lcd')) score += 20;
    else if (lower.includes('post')) score += 10;
    else if (lower.includes('debug led')) score += 6;
    else if (lower.includes('power led')) score += 2;
    if (lower.includes('flash')) score += 5;
    return ranked(score);
  }

  const count = parseCount(text);
  if (Number.isFinite(count)) return { text, score: count, isNumeric: true, isEmpty: false };

  const withUnit = text.match(/^(\d+(?:\.\d+)?)\s*(?:GB|MB|W)\b/i);
  return ranked(withUnit ? Number(withUnit[1]) : NaN);
}

/**
 * Analyzes a full row of values across compared boards and determines
 * sophisticated, non-polluting cell highlight statuses.
 */
export function analyzeRowCells(
  rowLabel: string,
  rawValues: unknown[]
): CellDiffStatus[] {
  const n = rawValues.length;
  if (n <= 1) {
    return rawValues.map(() => ({ hasDiff: false, isDiff: false }));
  }

  // If row is in ignored fields (notes, colors, release, etc.), never highlight
  if (isFieldIgnored(rowLabel)) {
    const texts = new Set(rawValues.map((v) => (safeString(v) || '-').trim().toLowerCase()));
    return rawValues.map(() => ({ hasDiff: texts.size > 1, isDiff: false }));
  }

  // Parse all values
  const parsed = rawValues.map((v) => parseSpecScore(v, rowLabel));

  // Check if all normalized values are identical
  const normalizedTexts = parsed.map((p) => p.isEmpty ? '__EMPTY__' : p.text.trim().toLowerCase());
  const first = normalizedTexts[0];
  const allIdentical = normalizedTexts.every((t) => t === first);

  if (allIdentical) {
    return rawValues.map(() => ({ hasDiff: false, isDiff: false }));
  }

  // Row HAS differences!
  // Find majority text/value
  const textCounts = new Map<string, number>();
  normalizedTexts.forEach((t) => {
    textCounts.set(t, (textCounts.get(t) || 0) + 1);
  });

  let majorityText = '';
  let maxCount = 0;
  textCounts.forEach((count, text) => {
    if (count > maxCount) {
      maxCount = count;
      majorityText = text;
    }
  });

  const hasNumeric = parsed.some((p) => p.isNumeric);
  const lowerBetter = isLowerBetter(rowLabel);
  const bestBadge = lowerBetter ? 'Lowest' : 'Best';
  const worstBadge = lowerBetter ? 'Highest' : 'Lowest';

  // If numeric scoring is possible
  if (hasNumeric) {
    const numericScores = parsed.filter((p) => p.isNumeric).map((p) => p.score);
    const maxScore = Math.max(...numericScores);
    const minScore = Math.min(...numericScores);

    // Find majority score
    const scoreCounts = new Map<number, number>();
    parsed.forEach((p) => {
      if (p.isNumeric) {
        scoreCounts.set(p.score, (scoreCounts.get(p.score) || 0) + 1);
      }
    });

    let majorityScore: number | null = null;
    let maxScoreCount = 0;
    scoreCounts.forEach((count, s) => {
      if (count > maxScoreCount) {
        maxScoreCount = count;
        majorityScore = s;
      }
    });

    const hasClearMajority = maxScoreCount > 1;

    return parsed.map((p) => {
      if (p.isEmpty) {
        return {
          hasDiff: true,
          isDiff: true,
          isMissing: true,
          bgStyle: 'rgba(255, 255, 255, 0.02)',
          borderStyle: 'none'
        };
      }

      if (p.isNumeric) {
        // If there is a clear majority and this cell matches the majority, DO NOT highlight!
        if (hasClearMajority && p.score === majorityScore) {
          return { hasDiff: true, isDiff: false };
        }

        // If this is the best score in the lineup
        if (p.score === maxScore && maxScore !== minScore) {
          return {
            hasDiff: true,
            isDiff: true,
            isBest: true,
            bgStyle: 'rgba(108, 200, 157, 0.11)',
            borderStyle: '2px solid #6cc89d',
            badge: bestBadge
          };
        }

        // If this is significantly lower / worst than the rest
        if (p.score === minScore && maxScore !== minScore && p.score !== majorityScore) {
          return {
            hasDiff: true,
            isDiff: true,
            isWorst: true,
            bgStyle: 'rgba(238, 138, 134, 0.1)',
            borderStyle: '2px solid #ee8a86',
            badge: worstBadge
          };
        }

        // Intermediate difference
        return {
          hasDiff: true,
          isDiff: true,
          isOutlier: true,
          bgStyle: 'rgba(255, 255, 255, 0.045)',
          borderStyle: '2px solid #69727b'
        };
      }

      // Non-numeric fallback in a partially-numeric row
      const isOutlier = maxCount > 1 ? p.text.trim().toLowerCase() !== majorityText : true;
      if (!isOutlier) return { hasDiff: true, isDiff: false };

      return {
        hasDiff: true,
        isDiff: true,
        isOutlier: true,
        bgStyle: 'rgba(255, 255, 255, 0.045)',
        borderStyle: '2px solid #69727b'
      };
    });
  }

  // Non-numeric rows (e.g. Form Factor, Chipset, Audio Codec string, etc.)
  return parsed.map((p) => {
    if (p.isEmpty) {
      return {
        hasDiff: true,
        isDiff: true,
        isMissing: true,
        bgStyle: 'rgba(255, 255, 255, 0.02)',
        borderStyle: 'none'
      };
    }

    const norm = p.text.trim().toLowerCase();
    const isOutlier = maxCount > 1 ? norm !== majorityText : true;

    if (!isOutlier) {
      // Cell matches the majority: keep clean and unhighlighted!
      return { hasDiff: true, isDiff: false };
    }

    // Outlier cell: highlight with subtle amber accent
    return {
      hasDiff: true,
      isDiff: true,
      isOutlier: true,
      bgStyle: 'rgba(255, 255, 255, 0.045)',
      borderStyle: '2px solid #69727b'
    };
  });
}

export interface BaselineDelta {
  text: string;
  positive: boolean | null;
}

/**
 * Computes a human-readable relative delta between a current motherboard cell value
 * and the designated baseline motherboard value.
 */
export function computeBaselineDelta(
  rowLabel: string,
  currentVal: unknown,
  baselineVal: unknown
): BaselineDelta | null {
  if (currentVal == null || baselineVal == null) return null;
  if (isFieldIgnored(rowLabel)) return null;

  const curStr = safeString(currentVal).trim();
  const baseStr = safeString(baselineVal).trim();

  if (!curStr || !baseStr || curStr === '-' || baseStr === '-') return null;
  if (curStr.toLowerCase() === baseStr.toLowerCase()) return null;

  const fName = rowLabel.replace(/<[^>]+>/g, '').toLowerCase();

  // 1. Price / MSRP (lower is better)
  if (isLowerBetter(fName)) {
    const curNum = safeNumber(curStr.replace(/[^0-9.]/g, ''), NaN);
    const baseNum = safeNumber(baseStr.replace(/[^0-9.]/g, ''), NaN);
    if (!isNaN(curNum) && !isNaN(baseNum)) {
      const diff = curNum - baseNum;
      if (diff === 0) return null;
      if (diff > 0) {
        return { text: `+$${diff.toFixed(0)}`, positive: false };
      } else {
        return { text: `-$${Math.abs(diff).toFixed(0)}`, positive: true };
      }
    }
  }

  // 2. Pure integers / counts (USB rear count, M.2 count, RAM slots, fan headers, ARGB headers, SATA)
  const isCountField =
    fName.includes('usb rear') ||
    fName.includes('fan') ||
    fName.includes('argb') ||
    fName.includes('ram slots') ||
    fName.includes('m.2 slots') ||
    fName.includes('sata');

  if (isCountField) {
    const curInt = parseCount(curStr);
    const baseInt = parseCount(baseStr);
    if (Number.isFinite(curInt) && Number.isFinite(baseInt)) {
      const diff = curInt - baseInt;
      if (diff !== 0) {
        const sign = diff > 0 ? `+${diff}` : `${diff}`;
        let unit = '';
        if (fName.includes('usb')) unit = ' ports';
        else if (fName.includes('m.2')) unit = ' M.2';
        else if (fName.includes('fan')) unit = ' fans';
        else if (fName.includes('argb')) unit = ' ARGB';
        else if (fName.includes('sata')) unit = ' SATA';
        return { text: `${sign}${unit}`, positive: diff > 0 };
      }
    }
  }

  // 3. Max RAM Capacity (e.g. 192 GB vs 128 GB)
  if (fName.includes('capacity') || fName.includes('max_ram')) {
    const curGb = safeNumber(curStr.replace(/[^0-9]/g, ''), NaN);
    const baseGb = safeNumber(baseStr.replace(/[^0-9]/g, ''), NaN);
    if (!isNaN(curGb) && !isNaN(baseGb)) {
      const diff = curGb - baseGb;
      if (diff !== 0) {
        return { text: `${diff > 0 ? `+${diff}` : diff} GB`, positive: diff > 0 };
      }
    }
  }

  // 4. VRM, LAN, Wireless, Audio, Diagnostics via parseSpecScore
  const curParsed = parseSpecScore(curStr, fName);
  const baseParsed = parseSpecScore(baseStr, fName);

  if (curParsed.isNumeric && baseParsed.isNumeric && !curParsed.isEmpty && !baseParsed.isEmpty) {
    const scoreDiff = curParsed.score - baseParsed.score;
    if (scoreDiff !== 0) {
      if (fName.includes('wireless') || fName.includes('wifi')) {
        const names: Record<string, string> = { '7': 'Wi-Fi 7', '6.5': 'Wi-Fi 6E', '6': 'Wi-Fi 6', '5': 'Wi-Fi 5' };
        const label = (t: string) => names[String(wifiGeneration(t))];
        const curGen = label(curStr);
        const baseGen = label(baseStr);
        return {
          text: scoreDiff > 0 ? `Upgrade (${curGen} vs ${baseGen})` : `Downgrade (${curGen} vs ${baseGen})`,
          positive: scoreDiff > 0
        };
      }
      if (fName.includes('lan')) {
        return {
          text: scoreDiff > 0 ? 'Faster LAN' : 'Slower LAN',
          positive: scoreDiff > 0
        };
      }
      if (fName.includes('vrm') || fName.includes('vcore')) {
        return {
          text: scoreDiff > 0 ? 'Stronger VRM' : 'Weaker VRM',
          positive: scoreDiff > 0
        };
      }
      return {
        text: scoreDiff > 0 ? 'Better' : 'Lower',
        positive: scoreDiff > 0
      };
    }
  }

  return null;
}


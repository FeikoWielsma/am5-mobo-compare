/**
 * PCIe lane simulation for AM5 boards, built only from what the spreadsheet
 * states: the slot layout, the M.2 list, port counts and the sharing notes.
 */

import {
  describesSharing,
  gpuDropTriggers,
  m2Numbers,
  noteItems,
  pcieSlotIds,
  pcieSlots,
  rawNotes,
  sharingRule,
  type SharingRule
} from './lane_notes';

export interface SecondaryPcieCard {
  id: string;
  slot: number; // 2, 3, 4, etc.
  lanes: number; // 1, 4, 8, 16
  label: string;
}

export interface M2Drive {
  id: string;
  slot: string; // e.g. 'M.2_1', 'M.2_2', 'M.2_3', 'M.2_4', 'M.2_5'
  label: string;
}

export interface SimulatorConfig {
  gpuInstalled: boolean;
  secondaryPcieCards: SecondaryPcieCard[];
  m2Drives: M2Drive[];
  sataDrivesCount: number;
}

export type SlotStatusType = 'full_speed' | 'downgraded' | 'disabled';

export interface SlotAllocationResult {
  id: string;
  name: string;
  type: 'gpu' | 'm2' | 'pcie' | 'sata' | 'usb4';
  bus: 'cpu' | 'chipset';
  maxSpeed: string;
  actualSpeed: string;
  status: SlotStatusType;
  occupied: boolean;
  conflictReason?: string;
  details?: string;
}

export interface CpuLaneBudget {
  total: number;
  gpu: number;
  m2Direct: number;
  m2OrUsb4: number;
  downlink: number;
  used: number;
  free: number;
}

export interface SimulationResult {
  slots: Record<string, SlotAllocationResult>;
  slotList: SlotAllocationResult[];
  overallPenalty: boolean;
  warnings: string[];
  /** Notes that describe sharing the simulator cannot model. Show them, do not guess. */
  unmodelled: string[];
  cpuBudget: CpuLaneBudget;
}

export interface SataRule {
  /** Slot ids that take ports away when occupied. */
  triggers: string[];
  ports: number[];
}

export interface BoardLaneRules {
  gpuDropTriggers: string[];
  sharing: SharingRule[];
  sata: SataRule[];
  usb4Triggers: string[];
  unmodelled: string[];
}

/**
 * Normalizes M.2 slot strings like 'm2_2', 'M.2 2', 'm2-2', 'M.2_2' into canonical 'M.2_X'.
 */
export function normalizeM2Slot(slot: string): string {
  if (!slot) return '';
  const cleaned = slot.trim().toUpperCase();
  const match = cleaned.match(/M\.?2[_\s-]?(\d+)/i);
  if (match) {
    return `M.2_${match[1]}`;
  }
  return cleaned;
}

/**
 * Creates default simulator configuration for standard single-GPU gaming build.
 */
export function getDefaultSimulatorConfig(): SimulatorConfig {
  return {
    gpuInstalled: true,
    secondaryPcieCards: [],
    m2Drives: [{ id: 'm2_boot', slot: 'M.2_1', label: 'Boot SSD' }],
    sataDrivesCount: 0
  };
}

function sataPorts(item: string): number[] {
  const ports = new Set<number>();
  for (const m of item.matchAll(/SATA(?:3|6G)?[_ ]?(?:ports? )?(\d)(?:\s*(?:\/|&|and)\s*(\d))?/gi)) {
    ports.add(Number(m[1]));
    if (m[2]) ports.add(Number(m[2]));
  }
  return [...ports];
}

/** Turn a board's notes into rules. */
export function parseBoardLaneRules(board: any): BoardLaneRules {
  const rules: BoardLaneRules = { gpuDropTriggers: [], sharing: [], sata: [], usb4Triggers: [], unmodelled: [] };
  if (!board) return rules;
  const slots = pcieSlots(board);

  for (const item of noteItems(rawNotes(board))) {
    const lower = item.toLowerCase();
    const drop = gpuDropTriggers(item);
    if (drop.length) {
      for (const n of drop) {
        if (!rules.gpuDropTriggers.includes(`M.2_${n}`)) rules.gpuDropTriggers.push(`M.2_${n}`);
      }
      continue;
    }

    const shares = describesSharing(item);

    if (lower.includes('sata') && shares) {
      const ports = sataPorts(item);
      const triggers = [
        ...m2Numbers(item).map((n) => `m2_${n}`),
        ...pcieSlotIds(item, slots)
      ];
      // Only when the slot costs the ports; some notes state the reverse (a drive slows the slot).
      const slotDisablesPorts =
        /(?:disables?|will disable) (?:both |the |2 )?sata|sata\S* (?:and sata\S* )?(?:is|are) disabled/i.test(item) &&
        !/sata m\.2/i.test(item);
      if (slotDisablesPorts && ports.length && triggers.length) rules.sata.push({ triggers, ports });
      else rules.unmodelled.push(item);
      continue;
    }

    if (lower.includes('usb4') && shares) {
      const triggers = m2Numbers(item).map((n) => `M.2_${n}`);
      if (triggers.length && /run at (?:\dx2|x2)/i.test(item)) {
        for (const t of triggers) if (!rules.usb4Triggers.includes(t)) rules.usb4Triggers.push(t);
      } else {
        rules.unmodelled.push(item);
      }
      continue;
    }

    const rule = sharingRule(item, slots);
    if (rule) rules.sharing.push(rule);
    else if (shares) rules.unmodelled.push(item);
  }
  return rules;
}

function speed(gen: string, lanes: number | string): string {
  return gen === '?' ? `x${lanes}` : `Gen ${gen} x${lanes}`;
}

/** M.2 speeds by slot number. The sheet lists totals ("2*5x4 1*4x4"); notes name some slots exactly. */
function m2Speeds(board: any, count: number): string[] {
  const pool: string[] = [];
  for (const m of String(board.typed?.m2_m || '').matchAll(/(\d+)\*(\d)x(\d)/g)) {
    for (let i = 0; i < Number(m[1]); i++) pool.push(`${m[2]}x${m[3]}`);
  }

  const known = new Map<number, string>();
  const texts = `${board.typed?.['Expansion|Storage|PCIe Storage|M.2 (M)_comment'] || ''} ${rawNotes(board)}`;
  for (const m of texts.matchAll(/(M\.?2[_ ]?(?:\d|[A-F](?:_(?:CPU|SB))?))\s*\((\dx\d)\)/g)) {
    const [n] = m2Numbers(m[1]);
    if (n && n <= count && !known.has(n)) {
      known.set(n, m[2]);
      const at = pool.indexOf(m[2]);
      if (at >= 0) pool.splice(at, 1);
    }
  }

  return Array.from({ length: count }, (_, i) => {
    const s = known.get(i + 1) ?? pool.shift();
    return s ? speed(s[0], s[2]) : 'x4';
  });
}

function cpuM2Slots(board: any, count: number): Set<number> {
  const comment = String(board.typed?.['Expansion|Storage|PCIe Storage|M.2 (M)_comment'] || '');
  if (/all slots from cpu/i.test(comment)) return new Set(Array.from({ length: count }, (_, i) => i + 1));
  const stated = comment.match(/((?:M\.?2\S*\s*(?:\(\dx\d\))?[,\s]*(?:and )?)+)from CPU/i);
  const numbers = stated ? m2Numbers(stated[1]) : [];
  return new Set(numbers.length ? numbers : [1]);
}

/** The slots and ports this board actually has. */
export function getBoardSlots(board: any, rules: BoardLaneRules): SlotAllocationResult[] {
  if (!board) return [];
  const slots: SlotAllocationResult[] = [];
  const add = (slot: Pick<SlotAllocationResult, 'id' | 'name' | 'type' | 'bus' | 'maxSpeed'>, occupied = false) =>
    slots.push({ ...slot, actualSpeed: slot.maxSpeed, status: 'full_speed', occupied });

  const pcie = pcieSlots(board);
  const primary = pcie.find((s) => s.primary);
  if (primary) {
    add({ id: 'gpu_primary', name: 'Primary x16 slot (GPU)', type: 'gpu', bus: 'cpu', maxSpeed: speed(primary.gen, 16) });
  }

  const total = board.typed?.m2_total;
  const m2Count = Number(total?.count ?? total) || 0;
  const speeds = m2Speeds(board, m2Count);
  const fromCpu = cpuM2Slots(board, m2Count);
  for (let i = 1; i <= m2Count; i++) {
    const cpu = fromCpu.has(i) || rules.gpuDropTriggers.includes(`M.2_${i}`);
    add({ id: `m2_${i}`, name: `M.2_${i}`, type: 'm2', bus: cpu ? 'cpu' : 'chipset', maxSpeed: speeds[i - 1] });
  }

  for (const s of pcie) {
    if (s.primary) continue;
    // A second slot with 8 lanes takes them from the primary slot.
    const bus = s.lanes >= 8 ? 'cpu' : 'chipset';
    add({ id: `pcie_slot_${s.order}`, name: `PCIe slot ${s.order}`, type: 'pcie', bus, maxSpeed: speed(s.gen, s.lanes) });
  }

  const sata = Number(board.typed?.sata_ports) || 0;
  if (sata > 0) {
    add({ id: 'sata', name: sata === 1 ? 'SATA port' : `${sata} SATA ports`, type: 'sata', bus: 'chipset', maxSpeed: '6 Gbps' });
  }

  if (Number(board.typed?.usb_c_usb4_40g) > 0) {
    add({ id: 'usb4', name: 'Rear USB4', type: 'usb4', bus: 'cpu', maxSpeed: '40 Gbps' }, true);
  }
  return slots;
}

/** Apply the board's rules to a set of installed parts. */
export function simulateLaneAllocation(board: any, config: SimulatorConfig): SimulationResult {
  const gpuInstalled = config?.gpuInstalled ?? true;
  const cards = new Set((config?.secondaryPcieCards || []).map((c) => c.slot));
  const drives = new Set((config?.m2Drives || []).map((d) => normalizeM2Slot(d.slot)));
  const sataDrives = config?.sataDrivesCount ?? 0;

  const rules = parseBoardLaneRules(board);
  const slotList = getBoardSlots(board, rules);
  const slots: Record<string, SlotAllocationResult> = Object.fromEntries(slotList.map((s) => [s.id, s]));
  const warnings: string[] = [];

  for (const slot of slotList) {
    if (slot.type === 'gpu') slot.occupied = gpuInstalled;
    else if (slot.type === 'm2') slot.occupied = drives.has(slot.name);
    else if (slot.type === 'pcie') slot.occupied = cards.has(Number(slot.id.replace('pcie_slot_', '')));
    else if (slot.type === 'sata') slot.occupied = sataDrives > 0;
  }
  const occupied = (ids: string[]) => ids.filter((id) => slots[id]?.occupied);
  const names = (ids: string[]) => ids.map((id) => slots[id].name).join(' and ');

  const gpu = slots['gpu_primary'];
  const dropGpu = (reason: string) => {
    if (!gpu?.occupied || gpu.status !== 'full_speed') return;
    gpu.status = 'downgraded';
    gpu.actualSpeed = gpu.maxSpeed.replace('x16', 'x8');
    gpu.conflictReason = `Runs at x8 because ${reason} is in use`;
    warnings.push(`The GPU slot drops from ${gpu.maxSpeed} to ${gpu.actualSpeed} because ${reason} is in use.`);
  };

  // M.2 slots that take lanes from the GPU slot
  const dropping = occupied(rules.gpuDropTriggers.map((t) => t.replace('M.2_', 'm2_')));
  for (const id of dropping) slots[id].details = 'Takes lanes from the GPU slot';
  if (dropping.length) dropGpu(names(dropping));

  // A second x8 slot wired to the CPU splits the x16 link
  for (const slot of slotList) {
    if (slot.type === 'pcie' && slot.bus === 'cpu' && slot.occupied) dropGpu(slot.name);
  }

  // Slots that share with each other
  for (const rule of rules.sharing) {
    const active = occupied(rule.triggers);
    if (!active.length) continue;
    for (const id of rule.victims) {
      const victim = slots[id];
      if (!victim || victim.status === 'disabled') continue;
      if (rule.action === 'disable') {
        victim.status = 'disabled';
        victim.actualSpeed = 'Disabled';
        victim.conflictReason = `Disabled while ${names(active)} is in use`;
        if (victim.occupied) warnings.push(`${victim.name} does not work while ${names(active)} is in use.`);
      } else {
        victim.status = 'downgraded';
        victim.actualSpeed = victim.maxSpeed.replace(/x\d+$/, 'x2');
        victim.conflictReason = `Runs at x2 while ${names(active)} is in use`;
        if (victim.occupied) warnings.push(`${victim.name} drops to ${victim.actualSpeed} while ${names(active)} is in use.`);
      }
    }
  }

  // SATA ports switched off by a slot
  const sata = slots['sata'];
  const portCount = Number(board?.typed?.sata_ports) || 0;
  if (sata) {
    const lost = new Set<number>();
    const causes = new Set<string>();
    for (const rule of rules.sata) {
      const active = occupied(rule.triggers);
      if (!active.length) continue;
      rule.ports.forEach((p) => lost.add(p));
      active.forEach((id) => causes.add(id));
    }
    if (lost.size) {
      const left = Math.max(0, portCount - lost.size);
      sata.status = left ? 'downgraded' : 'disabled';
      sata.actualSpeed = `${left} of ${portCount} ports`;
      sata.conflictReason = `${lost.size} ports are off while ${names([...causes])} is in use`;
      if (sataDrives > left) {
        warnings.push(`You have ${sataDrives} SATA drives but only ${left} working ports while ${names([...causes])} is in use.`);
      }
    }
  }

  // USB4 sharing its link with an M.2 slot
  const usb4 = slots['usb4'];
  const usb4Active = occupied(rules.usb4Triggers.map((t) => t.replace('M.2_', 'm2_')));
  if (usb4 && usb4Active.length) {
    usb4.status = 'downgraded';
    usb4.actualSpeed = 'x2 link';
    usb4.conflictReason = `Shares its link with ${names(usb4Active)}`;
    warnings.push(`USB4 runs on a x2 link because ${names(usb4Active)} is in use.`);
  }

  // CPU lanes: 28 on AM5, 4 of which always go to the chipset
  const m2Lanes = (id: string) => Number(slots[id].actualSpeed.match(/x(\d)$/)?.[1] ?? 4);
  const cpuM2 = slotList.filter((s) => s.type === 'm2' && s.bus === 'cpu' && s.occupied).map((s) => s.id);
  const splitCard = slotList.some((s) => s.type === 'pcie' && s.bus === 'cpu' && s.occupied) ? 8 : 0;
  const gpuLanes = gpu?.occupied ? (gpu.actualSpeed.includes('x8') ? 8 : 16) : 0;
  const m2Direct = cpuM2.includes('m2_1') ? m2Lanes('m2_1') : 0;
  const otherM2 = cpuM2
    .filter((id) => id !== 'm2_1')
    .reduce((sum, id) => sum + (usb4Active.includes(id) ? 2 : m2Lanes(id)), 0);
  const m2OrUsb4 = otherM2 + (usb4 ? (usb4Active.length ? 2 : 4) : 0);
  const used = Math.min(28, gpuLanes + splitCard + m2Direct + m2OrUsb4 + 4);

  return {
    slots,
    slotList,
    overallPenalty: warnings.length > 0,
    warnings,
    unmodelled: rules.unmodelled,
    cpuBudget: { total: 28, gpu: gpuLanes, m2Direct, m2OrUsb4, downlink: 4, used, free: 28 - used }
  };
}

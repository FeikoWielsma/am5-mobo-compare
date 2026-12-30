import { describesSharing, gpuDropTriggers, noteItems, rawNotes } from './lane_notes';

export interface LaneWarning {
  type: 'gpu_bifurcation' | 'slot_disabled' | 'sata_disabled' | 'usb4_shared';
  severity: 'danger' | 'warning' | 'info';
  title: string;
  detail: string;
  affectsGpu: boolean;
}

export interface LaneAnalysisResult {
  hasGpuPenalty: boolean;
  hasSharing: boolean;
  warnings: LaneWarning[];
  summaryBadge: {
    text: string;
    variant: 'danger' | 'warning' | 'success' | 'secondary';
    icon: string;
    tooltip: string;
  };
}

/** Summarise the lane sharing a board's notes describe. */
export function analyzeLaneSharing(mobo: any): LaneAnalysisResult {
  const warnings: LaneWarning[] = [];

  for (const item of noteItems(rawNotes(mobo))) {
    const lower = item.toLowerCase();
    const shares = describesSharing(item);

    if (gpuDropTriggers(item).length) {
      warnings.push({ type: 'gpu_bifurcation', severity: 'danger', title: 'GPU drops to x8 with M.2', detail: item, affectsGpu: true });
    } else if (lower.includes('sata') && shares) {
      warnings.push({ type: 'sata_disabled', severity: 'warning', title: 'SATA shares lanes', detail: item, affectsGpu: false });
    } else if (lower.includes('usb4') && shares) {
      const known = warnings.find((w) => w.type === 'usb4_shared');
      if (known) known.detail += ` ${item}`;
      else warnings.push({ type: 'usb4_shared', severity: 'info', title: 'USB4 shares bandwidth', detail: item, affectsGpu: false });
    } else if (shares) {
      warnings.push({ type: 'slot_disabled', severity: 'warning', title: 'Slots share bandwidth', detail: item, affectsGpu: false });
    }
  }

  const hasGpuPenalty = warnings.some((w) => w.affectsGpu);
  const hasSharing = warnings.length > 0;
  const summaryBadge: LaneAnalysisResult['summaryBadge'] = hasGpuPenalty
    ? {
        text: 'GPU drops to x8 with M.2',
        variant: 'danger',
        icon: 'bi-exclamation-triangle-fill',
        tooltip: 'Filling certain M.2 slots reduces the primary GPU slot from x16 to x8'
      }
    : hasSharing
      ? {
          text: 'Some slots share lanes',
          variant: 'warning',
          icon: 'bi-info-circle-fill',
          tooltip: 'The notes describe sharing between M.2, PCIe, SATA or USB4, but no drop for the GPU slot'
        }
      : {
          text: 'No sharing noted',
          variant: 'secondary',
          icon: 'bi-dash-circle',
          tooltip: 'The source spreadsheet does not mention lane sharing for this board'
        };

  return { hasGpuPenalty, hasSharing, warnings, summaryBadge };
}

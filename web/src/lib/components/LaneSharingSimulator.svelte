<script lang="ts">
  import {
    simulateLaneAllocation,
    type SimulatorConfig,
    type SlotAllocationResult
  } from '$lib/utils/lane_simulator_engine';
  import { modal } from '$lib/utils/modal';

  let {
    board = null,
    isOpen = false,
    onClose
  }: {
    board: any;
    isOpen: boolean;
    onClose: () => void;
  } = $props();

  type Preset = 'gaming' | 'dual_nvme' | 'creator' | 'storage' | 'reset';

  let gpuInstalled = $state(true);
  /** Ids of the M.2 and PCIe slots with something in them, e.g. "m2_1", "pcie_slot_2". */
  let filled = $state<Set<string>>(new Set(['m2_1']));
  let sataCount = $state(0);

  let config = $derived<SimulatorConfig>({
    gpuInstalled,
    m2Drives: [...filled]
      .filter((id) => id.startsWith('m2_'))
      .map((id) => ({ id, slot: id.replace('m2_', 'M.2_'), label: id })),
    secondaryPcieCards: [...filled]
      .filter((id) => id.startsWith('pcie_slot_'))
      .map((id) => ({ id, slot: Number(id.replace('pcie_slot_', '')), lanes: 0, label: id })),
    sataDrivesCount: sataCount
  });

  let result = $derived(simulateLaneAllocation(board, config));
  let m2Slots = $derived(result.slotList.filter((s) => s.type === 'm2'));
  let pcieSlots = $derived(result.slotList.filter((s) => s.type === 'pcie'));
  let cpuSlots = $derived(result.slotList.filter((s) => s.bus === 'cpu'));
  let chipsetSlots = $derived(result.slotList.filter((s) => s.bus === 'chipset'));
  let sataPorts = $derived(Number(board?.typed?.sata_ports) || 0);

  // A different board has different slots, so start again from the default build.
  $effect(() => {
    if (board?.id && isOpen) setPreset('gaming');
  });

  function setPreset(preset: Preset) {
    const m2 = m2SlotIds();
    const firstCard = pcieSlotIds()[0];
    gpuInstalled = preset !== 'reset';
    sataCount = preset === 'storage' ? sataPorts : preset === 'creator' ? Math.min(2, sataPorts) : 0;
    const picks: Record<Preset, string[]> = {
      gaming: m2.slice(0, 1),
      dual_nvme: m2.slice(0, 2),
      creator: [...m2.slice(0, 3), ...(firstCard ? [firstCard] : [])],
      storage: m2,
      reset: []
    };
    filled = new Set(picks[preset]);
  }

  const m2SlotIds = () => slotIds('m2');
  const pcieSlotIds = () => slotIds('pcie');
  function slotIds(type: string): string[] {
    const empty = { gpuInstalled: false, m2Drives: [], secondaryPcieCards: [], sataDrivesCount: 0 };
    return simulateLaneAllocation(board, empty).slotList.filter((s) => s.type === type).map((s) => s.id);
  }

  function toggle(id: string) {
    const next = new Set(filled);
    if (!next.delete(id)) next.add(id);
    filled = next;
  }

  function statusIcon(slot: SlotAllocationResult): string {
    if (slot.status === 'disabled') return 'bi-x-octagon-fill text-danger';
    if (slot.status === 'downgraded') return 'bi-exclamation-triangle-fill text-warning';
    return slot.occupied ? 'bi-check-circle-fill text-success' : 'bi-circle text-secondary';
  }

  function statusBorder(slot: SlotAllocationResult): string {
    if (slot.status === 'disabled') return 'border-danger';
    if (slot.status === 'downgraded') return 'border-warning';
    return slot.occupied ? 'border-success' : 'border-secondary';
  }
</script>

{#snippet slotCard(slot: SlotAllocationResult)}
  <div class="col-12 col-md-6">
    <div class="p-2 rounded border bg-dark h-100 {statusBorder(slot)}">
      <div class="d-flex justify-content-between align-items-center gap-2">
        <span class="small fw-semibold">
          <i class="bi {statusIcon(slot)} me-1" aria-hidden="true"></i>{slot.name}
        </span>
        <span class="small text-end">{slot.actualSpeed}</span>
      </div>
      <div class="small text-secondary">{slot.occupied ? 'In use' : 'Empty'}</div>
      {#if slot.conflictReason || slot.details}
        <div class="small {slot.status === 'full_speed' ? 'text-secondary' : 'text-warning'}">
          {slot.conflictReason || slot.details}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

{#if isOpen && board}
  <!-- Backdrop -->
  <button
    type="button"
    class="modal-backdrop fade show border-0"
    style="z-index: 1070;"
    onclick={onClose}
    aria-label="Close Lane Sharing Simulator"
  ></button>

  <!-- Modal Dialog -->
  <div
    class="modal fade show d-block"
    tabindex="-1"
    role="dialog"
    style="z-index: 1075;"
    aria-modal="true"
    aria-label="PCIe lane simulator"
    use:modal={onClose}
  >
    <div class="modal-dialog modal-xl modal-dialog-scrollable modal-dialog-centered">
      <div class="modal-content bg-dark text-light border border-secondary shadow-lg">
        <!-- Header -->
        <div class="modal-header bg-black border-secondary py-3 px-4 d-flex align-items-center justify-content-between">
          <div class="d-flex align-items-center gap-3">
            <div>
              <h5 class="modal-title fw-bold text-white mb-0">PCIe lane simulator</h5>
              <p class="text-secondary small mb-0 mt-1">{board.brand} {board.model}</p>
            </div>
          </div>

          <div class="d-flex align-items-center gap-2">
            <button type="button" class="btn-close btn-close-white ms-2" onclick={onClose} aria-label="Close"></button>
          </div>
        </div>

        <!-- Presets Toolbar -->
        <div class="bg-black px-4 py-2 border-bottom border-secondary d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div class="d-flex flex-wrap align-items-center gap-2">
            <button type="button" class="btn btn-sm btn-outline-secondary" onclick={() => setPreset('gaming')}>
              <i class="bi bi-controller"></i> GPU + 1 SSD
            </button>
            <button type="button" class="btn btn-sm btn-outline-secondary" onclick={() => setPreset('dual_nvme')}>
              <i class="bi bi-hdd-stack"></i> GPU + 2 SSDs
            </button>
            <button type="button" class="btn btn-sm btn-outline-secondary" onclick={() => setPreset('creator')}>
              <i class="bi bi-camera-video"></i> GPU + capture card
            </button>
            <button type="button" class="btn btn-sm btn-outline-secondary" onclick={() => setPreset('storage')}>
              <i class="bi bi-database"></i> All drives
            </button>
          </div>

          <button type="button" class="btn btn-outline-danger btn-sm" onclick={() => setPreset('reset')}>
            <i class="bi bi-trash me-1"></i> Clear Hardware
          </button>
        </div>

        <!-- Body Content -->
        <div class="modal-body p-4 bg-dark">
          <div class="mb-4" aria-live="polite">
            {#if result.warnings.length}
              <div class="p-3 rounded border border-warning">
                {#each result.warnings as w}
                  <div class="small"><i class="bi bi-exclamation-triangle-fill text-warning me-1" aria-hidden="true"></i>{w}</div>
                {/each}
              </div>
            {:else}
              <div class="p-3 rounded border border-secondary small">No conflicts noted for these parts.</div>
            {/if}
          </div>

          <div class="row g-4">
            <div class="col-12 col-lg-4 d-flex flex-column gap-4">
              <label class="d-flex align-items-center justify-content-between cursor-pointer">
                <span class="fw-semibold">Graphics card</span>
                <span class="form-check form-switch mb-0">
                  <input class="form-check-input cursor-pointer" type="checkbox" role="switch" id="gpuSwitch" bind:checked={gpuInstalled} />
                </span>
              </label>

              {#each [{ title: 'M.2 drives', slots: m2Slots }, { title: 'PCIe cards', slots: pcieSlots }] as group}
                {#if group.slots.length}
                  <div>
                    <div class="fw-semibold mb-1">{group.title}</div>
                    {#each group.slots as slot (slot.id)}
                      <label class="slot-toggle d-flex align-items-center justify-content-between cursor-pointer small">
                        <span>{slot.name} <span class="text-secondary">{slot.maxSpeed}</span></span>
                        <input class="form-check-input m-0" type="checkbox" checked={filled.has(slot.id)} onchange={() => toggle(slot.id)} />
                      </label>
                    {/each}
                  </div>
                {/if}
              {/each}

              {#if sataPorts > 0}
                <div>
                  <label for="sataDrives" class="fw-semibold d-flex justify-content-between">
                    <span>SATA drives</span><span>{sataCount} of {sataPorts}</span>
                  </label>
                  <input id="sataDrives" type="range" class="form-range" min="0" max={sataPorts} step="1" bind:value={sataCount} />
                </div>
              {/if}
            </div>

            <div class="col-12 col-lg-8 d-flex flex-column gap-4">
              <section>
                <div class="d-flex justify-content-between align-items-baseline mb-2">
                  <h6 class="fw-bold mb-0">Connected to the CPU</h6>
                  <span class="small text-secondary">{result.cpuBudget.used} of 28 lanes used</span>
                </div>
                <div class="row g-2">
                  {#each cpuSlots as slot (slot.id)}{@render slotCard(slot)}{/each}
                </div>
              </section>
              <section>
                <h6 class="fw-bold mb-2">Connected to the chipset</h6>
                <div class="row g-2">
                  {#each chipsetSlots as slot (slot.id)}{@render slotCard(slot)}{/each}
                </div>
              </section>
              {#if result.unmodelled.length}
                <section>
                  <h6 class="fw-bold mb-2">Also noted, not simulated</h6>
                  <ul class="small text-light-emphasis mb-0 ps-3">
                    {#each result.unmodelled as note}<li>{note}</li>{/each}
                  </ul>
                </section>
              {/if}
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="modal-footer bg-black border-secondary py-2 px-4 d-flex justify-content-between align-items-center">
          <div class="small text-secondary">
            <i class="bi bi-info-circle me-1"></i>
            Based on the spreadsheet's notes. Check the board's manual before you buy.
          </div>
          <button type="button" class="btn btn-outline-secondary btn-sm px-3" onclick={onClose}>
            Close Simulator
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .slot-toggle {
    padding: 0.4rem 0;
    border-bottom: 1px solid var(--line);
  }
</style>

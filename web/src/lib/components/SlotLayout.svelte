<script lang="ts">
  import { parseSlotLayout } from '$lib/utils/slot_layout';

  let { value, compact = false }: { value: string; compact?: boolean } = $props();
  let layout = $derived(parseSlotLayout(value));
</script>

<div class:compact class="slot-layout" aria-label="Physical PCIe slot positions from top to bottom">
  {#if layout.slots.length}
    <ol>
      {#each layout.slots as slot}
        <li>
          <span class="position">{slot.position}</span>
          <span class="details">
            {#if slot.physical}
              <span class="physical">{compact ? '' : 'PCIe '}{slot.physical}</span>
              <span class="separator">·</span>
              <span class="electrical">{#if compact}{slot.generation}{slot.lanes}{:else}Gen {slot.generation} {slot.lanes}{/if}</span>
            {:else}
              <span class="empty">Empty position</span>
            {/if}
            {#if slot.note}<span class="note">{slot.note}</span>{/if}
          </span>
        </li>
      {/each}
    </ol>
    {#if layout.note}<div class="trailing-note">{layout.note}</div>{/if}
  {:else}
    <div class="raw">{layout.raw}</div>
  {/if}
</div>

<style>
  .slot-layout {
    min-width: 0;
    max-width: 100%;
    overflow-x: auto;
    padding: 0.25rem 0.5rem;
    border: 1px solid #495057;
    border-radius: 0.375rem;
    background: #0d1117;
    color: #dee2e6;
    font-size: 0.8rem;
    text-align: left;
  }
  ol { list-style: none; margin: 0; padding: 0; }
  li { display: flex; gap: 0.5rem; padding: 0.3rem 0; white-space: nowrap; }
  li + li { border-top: 1px solid #30363d; }
  .position { flex: none; width: 1.1rem; color: #8b949e; font-variant-numeric: tabular-nums; }
  .details { min-width: 0; }
  .physical { color: #f8f9fa; font-weight: 600; }
  .separator { margin: 0 0.3rem; color: #8b949e; }
  .electrical { color: #aab4bf; }
  .empty { color: #8b949e; }
  .note, .trailing-note { color: #aab4bf; overflow-wrap: anywhere; }
  .note { margin-left: 0.3rem; }
  .trailing-note { border-top: 1px solid #30363d; padding: 0.35rem 0; }
  .raw { white-space: normal; overflow-wrap: anywhere; }
  .compact { font-size: 0.75rem; padding: 0.2rem 0.4rem; }
  .compact li { gap: 0.35rem; padding: 0.25rem 0; }
</style>

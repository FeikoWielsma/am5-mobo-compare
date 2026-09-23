<script lang="ts">
  type BoardImage = { src: string; boardName: string; kind: 'board' | 'io' };

  let { image, onClose }: { image: BoardImage | null; onClose: () => void } = $props();
  let zoom = $state(1);
  let offsetX = $state(0);
  let offsetY = $state(0);
  let dragging = $state(false);
  let lastX = 0;
  let lastY = 0;

  const minZoom = 1;
  const maxZoom = 5;

  function reset() {
    zoom = 1;
    offsetX = 0;
    offsetY = 0;
    dragging = false;
  }

  function setZoom(next: number) {
    zoom = Math.min(maxZoom, Math.max(minZoom, next));
    if (zoom === 1) {
      offsetX = 0;
      offsetY = 0;
    }
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    setZoom(zoom + (event.deltaY < 0 ? 0.25 : -0.25));
  }

  function onPointerDown(event: PointerEvent) {
    if (zoom === 1) return;
    dragging = true;
    lastX = event.clientX;
    lastY = event.clientY;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging) return;
    offsetX += event.clientX - lastX;
    offsetY += event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
  }

  function onPointerUp() {
    dragging = false;
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
    if (event.key === '+' || event.key === '=') setZoom(zoom + 0.25);
    if (event.key === '-') setZoom(zoom - 0.25);
    if (event.key === '0') reset();
  }

  function focusViewer(node: HTMLElement) {
    node.focus();
  }

  $effect(() => {
    if (image) reset();
  });
</script>

{#if image}
  <div class="viewer" role="dialog" aria-modal="true" aria-label="{image.kind === 'board' ? 'Motherboard PCB' : 'Rear I/O Panel'}: {image.boardName}" onkeydown={onKeyDown} tabindex="-1" use:focusViewer>
    <button type="button" class="backdrop" aria-label="Close image viewer" onclick={onClose}></button>
    <div class="panel">
      <div class="toolbar">
        <strong>{image.kind === 'board' ? 'Motherboard PCB' : 'Rear I/O Panel'}: {image.boardName}</strong>
        <div class="controls">
          <button type="button" onclick={() => setZoom(zoom - 0.25)} disabled={zoom <= minZoom} aria-label="Zoom out">−</button>
          <span aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button type="button" onclick={() => setZoom(zoom + 0.25)} disabled={zoom >= maxZoom} aria-label="Zoom in">+</button>
          <button type="button" onclick={reset} aria-label="Reset zoom">Fit</button>
          <a href={image.src} target="_blank" rel="noreferrer">Open original</a>
          <button type="button" onclick={onClose} aria-label="Close image viewer">×</button>
        </div>
      </div>
      <div class="canvas" onwheel={onWheel} onpointerdown={onPointerDown} onpointermove={onPointerMove} onpointerup={onPointerUp} onpointercancel={onPointerUp} ondblclick={() => setZoom(zoom === 1 ? 2 : 1)} role="img" aria-label="Zoomable {image.kind === 'board' ? 'motherboard PCB' : 'rear I/O panel'} image">
        <img src={image.src} alt="{image.kind === 'board' ? 'Motherboard PCB' : 'Rear I/O Panel'}: {image.boardName}" draggable="false" style:transform="translate({offsetX}px, {offsetY}px) scale({zoom})" />
      </div>
      <p class="hint">Scroll or use the controls to zoom. Drag to pan when zoomed in. Double click to toggle zoom.</p>
    </div>
  </div>
{/if}

<style>
  .viewer { position: fixed; inset: 0; z-index: 1100; display: grid; place-items: center; padding: 1rem; }
  .backdrop { position: absolute; inset: 0; border: 0; background: rgba(0, 0, 0, .85); }
  .panel { position: relative; display: flex; flex-direction: column; width: min(96vw, 1600px); height: min(94vh, 1200px); background: #090b0e; border: 1px solid #495057; border-radius: .5rem; overflow: hidden; color: white; }
  .toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .75rem; padding: .75rem 1rem; border-bottom: 1px solid #495057; }
  .controls { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; }
  .controls button, .controls a { color: #e9ecef; background: #212529; border: 1px solid #6c757d; border-radius: .3rem; padding: .25rem .6rem; text-decoration: none; }
  .controls button:disabled { opacity: .4; }
  .controls span { min-width: 3.5rem; text-align: center; }
  .canvas { flex: 1; min-height: 0; display: grid; place-items: center; overflow: hidden; touch-action: none; cursor: grab; }
  .canvas:active { cursor: grabbing; }
  .canvas img { max-width: 100%; max-height: 100%; object-fit: contain; user-select: none; transform-origin: center; }
  .hint { color: #adb5bd; text-align: center; font-size: .8rem; margin: 0; padding: .4rem; }
</style>

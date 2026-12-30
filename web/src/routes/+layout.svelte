<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { compareStore } from '$lib/stores/compare';
  import FreshnessBadge from '$lib/components/FreshnessBadge.svelte';
  let { data, children } = $props();

  onMount(() => document.getElementById('boot')?.remove());
</script>

<svelte:head>
  <title>AM5 Motherboard Comparison</title>
</svelte:head>

<div class="min-vh-100 d-flex flex-column app-wrapper">
  <!-- Top Navbar (Non-sticky: scrolls away so sticky search toolbar takes top position) -->
  <nav class="navbar navbar-dark bg-black border-bottom border-secondary px-2 px-sm-3 py-2">
    <div class="container-fluid px-1 px-sm-2 d-flex align-items-center justify-content-between flex-wrap gap-2">
      <div class="d-flex align-items-center flex-wrap gap-1.5 gap-sm-2">
        <a class="navbar-brand d-flex align-items-center gap-1.5 gap-sm-2 fw-bold text-white mb-0 fs-6 fs-sm-5" href="/">
          <i class="bi bi-cpu text-primary fs-5" aria-hidden="true"></i>
          <span>AM5 DB</span>
        </a>
                <span class="text-secondary small d-none d-sm-inline">
          Data by <a href="https://docs.google.com/spreadsheets/d/1NQHkDEcgDPm34Mns3C93K6SJoBnua-x9O-y_6hv8sPs" target="_blank" rel="noreferrer" class="source-link">Thriplerex</a>
        </span>
        {#if data?.buildMeta}
          <div class="d-none d-md-inline-flex align-items-center">
            <FreshnessBadge buildMeta={data.buildMeta} />
          </div>
        {/if}
      </div>

      <div class="d-flex align-items-center gap-1.5 gap-sm-2">
        {#if page.url.pathname !== '/'}
          <a class="btn btn-outline-light btn-sm py-1 px-2" href="/" style="font-size: 0.8rem;">
            <i class="bi bi-grid-3x3"></i> <span class="d-none d-sm-inline">All Boards</span>
          </a>
        {/if}
        {#if page.url.pathname !== '/' && page.url.pathname !== '/compare'}
          <a
            class="btn btn-primary btn-sm position-relative py-1 px-2"
            href="/compare{$compareStore.length ? '?ids=' + $compareStore.join(',') : ''}"
            style="font-size: 0.8rem;"
          >
            <i class="bi bi-columns-gap"></i> Compare
            {#if $compareStore.length > 0}
              <span class="badge bg-danger ms-1">{$compareStore.length}</span>
            {/if}
          </a>
        {/if}
        <a
          class="btn btn-outline-secondary btn-sm py-1 px-2"
          href="https://docs.google.com/spreadsheets/d/1NQHkDEcgDPm34Mns3C93K6SJoBnua-x9O-y_6hv8sPs"
          target="_blank"
          rel="noreferrer"
          title="Original Thriplerex AM5 Spreadsheet"
          style="font-size: 0.8rem;"
        >
          <i class="bi bi-file-earmark-spreadsheet"></i> <span class="d-none d-sm-inline">Source</span>
        </a>
      </div>
    </div>
  </nav>

  <!-- Main Content -->
  <main class="flex-grow-1 pb-4 main-content">
    {#if data.loadFailed}
      <div class="container py-5">
        <h1 class="h3">The board data did not load</h1>
        <p class="text-secondary">Check your connection, then try again.</p>
        <button type="button" class="btn btn-primary" onclick={() => location.reload()}>Try again</button>
      </div>
    {:else}
      {@render children()}
    {/if}
  </main>
</div>

<style>
  .source-link {
    color: var(--ink-2);
    text-underline-offset: 3px;
  }
  :root {
    --app-nav-height: 56px;
  }
  .app-wrapper {
    min-height: 100dvh;
  }
  /* Wide tables scroll the page on desktop, which keeps their header sticky */
  @media (max-width: 991.98px) {
    :global(body),
    .app-wrapper,
    .main-content {
      max-width: 100vw;
      overflow-x: clip;
    }
  }
</style>

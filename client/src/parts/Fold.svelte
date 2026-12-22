<script lang="ts">
  // A panel that folds down to its title, and stays as its player left it.
  import type { Snippet } from "svelte";
  import { fold, folded } from "../lib/folds.svelte";

  let {
    name,
    title,
    quiet = false,
    startShut = false,
    children,
  }: {
    /** What it's remembered by. */
    name: string;
    title: string;
    /** A small label for a title, not a heading. */
    quiet?: boolean;
    /** Folded until the player says otherwise. */
    startShut?: boolean;
    children: Snippet;
  } = $props();

  const shut = $derived(folded(name) ?? startShut);
</script>

<section class="chit fold">
  <h3 class:eyebrow={quiet}>
    <button onclick={() => fold(name, !shut)} aria-expanded={!shut}>
      {title}
      <span class="caret" class:shut aria-hidden="true">▾</span>
    </button>
  </h3>
  {#if !shut}<div class="body">{@render children()}</div>{/if}
</section>

<style>
  h3 {
    margin: 0;
    font-size: 1.05rem;
  }
  h3.eyebrow {
    font-size: 0.72rem;
  }
  /* All of the title's strip folds it, not only the words. */
  button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    width: 100%;
    padding: 0.75rem 0.95rem;
    border: 0;
    border-radius: inherit;
    background: none;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    text-align: left;
    color: inherit;
  }
  button:hover .caret {
    color: var(--ink);
  }
  .caret {
    font: 1.15rem/0.8 var(--body);
    color: var(--muted);
    transition: transform 0.15s;
  }
  .caret.shut {
    transform: rotate(-90deg);
  }
  .body {
    padding: 0 0.95rem 0.85rem;
  }
</style>

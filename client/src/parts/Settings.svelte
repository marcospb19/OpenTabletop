<script lang="ts">
  // The cog along the top, and what a player can set for themselves: how their table looks.
  import { TOPS, type Top, chooseTop, topChosen } from "../lib/tops.svelte";

  let open = $state(false);
  let whole: HTMLDivElement;
  let cog: HTMLButtonElement;

  function pressed(e: PointerEvent) {
    if (open && !whole.contains(e.target as Node)) open = false;
  }
  function keys(e: KeyboardEvent) {
    if (!open || e.key !== "Escape") return;
    open = false;
    cog.focus();
  }
</script>

<svelte:window onpointerdowncapture={pressed} onkeydown={keys} />

<div class="settings" bind:this={whole}>
  <button class="btn glass" bind:this={cog} onclick={() => (open = !open)} aria-expanded={open} aria-label="Settings" title="Settings">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M10.3 2.5h3.4l.5 2.7 1.9.8 2.3-1.6 2.4 2.4-1.6 2.3.8 1.9 2.7.5v3l-2.7.5-.8 1.9 1.6 2.3-2.4 2.4-2.3-1.6-1.9.8-.5 2.7h-3.4l-.5-2.7-1.9-.8-2.3 1.6-2.4-2.4 1.6-2.3-.8-1.9-2.7-.5v-3l2.7-.5.8-1.9-1.6-2.3 2.4-2.4 2.3 1.6 1.9-.8z" />
    </svg>
  </button>
  {#if open}
    <fieldset class="paper">
      <legend class="eyebrow">Table</legend>
      <div class="tops">
        {#each Object.entries(TOPS) as [top, name] (top)}
          <label>
            <input type="radio" name="top" value={top} checked={top === topChosen()} onchange={() => chooseTop(top as Top)} />
            <span class="sample {top}"></span>
            {name}
          </label>
        {/each}
      </div>
      <p class="muted">Only you see this.</p>
    </fieldset>
  {/if}
</div>

<style>
  .settings {
    position: relative;
  }
  .settings > .btn {
    padding-inline: 0.75rem;
  }
  fieldset {
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0;
    width: 17rem;
    margin: 0;
    padding: 1.1rem;
    border: 0;
    animation: rise 0.15s both;
  }
  legend {
    float: left;
    padding: 0;
    margin-bottom: 0.6rem;
  }
  .tops {
    clear: both;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.7rem;
  }
  label {
    position: relative;
    display: grid;
    gap: 0.3rem;
    font-size: 0.86rem;
    font-weight: 600;
    cursor: pointer;
  }
  input {
    position: absolute;
    opacity: 0;
  }
  .sample {
    height: 3.6rem;
    border-radius: var(--corner);
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  }
  label:hover .sample {
    filter: brightness(1.12);
  }
  input:checked + .sample {
    outline: 3px solid var(--brass);
    outline-offset: 1px;
  }
  input:focus-visible + .sample {
    outline: 3px solid var(--ink);
    outline-offset: 1px;
  }
  .felt {
    background: radial-gradient(circle at 40% 30%, #37775a, #1d5c40);
  }
  .walnut {
    background:
      repeating-linear-gradient(0deg, rgba(20, 9, 3, 0.75) 0 1px, transparent 1px 19px),
      repeating-linear-gradient(1.5deg, rgba(40, 20, 8, 0.35) 0 1px, transparent 2px 5px),
      linear-gradient(100deg, #6d452b, #56341f 55%, #73492d);
  }
  .leather {
    background:
      radial-gradient(circle at 50% 45%, rgba(255, 190, 180, 0.16) 0 1.5px, transparent 2.5px) 0 0 / 6px 6px,
      radial-gradient(circle at 50% 45%, rgba(255, 190, 180, 0.12) 0 1.5px, transparent 2.5px) 3px 3px / 6px 6px,
      radial-gradient(circle at 40% 30%, #7d2a2b, #581a1d);
  }
  .linen {
    background:
      repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.13) 0 1px, transparent 1px 3px),
      repeating-linear-gradient(90deg, rgba(8, 16, 32, 0.35) 0 1px, transparent 1px 3px),
      #48658c;
  }
  .marble {
    background:
      linear-gradient(118deg, transparent 38%, rgba(214, 205, 190, 0.7) 39%, transparent 40.5%),
      linear-gradient(152deg, transparent 61%, rgba(214, 205, 190, 0.4) 62%, transparent 63%),
      linear-gradient(74deg, transparent 70%, rgba(214, 205, 190, 0.25) 71%, transparent 72%),
      radial-gradient(circle at 40% 30%, #30323a, #17181c);
  }
  .slate {
    background:
      linear-gradient(168deg, transparent 32%, rgba(12, 16, 20, 0.55) 33%, transparent 37%),
      linear-gradient(192deg, transparent 63%, rgba(12, 16, 20, 0.45) 64%, transparent 69%),
      linear-gradient(100deg, #4b555f, #5d6872 55%, #465059);
  }
  .night {
    background:
      radial-gradient(circle, #fff 0 1px, transparent 1.8px) 4px 9px / 41px 37px,
      radial-gradient(circle, rgba(205, 220, 255, 0.8) 0 0.7px, transparent 1.4px) 13px 3px / 23px 29px,
      radial-gradient(circle, rgba(255, 232, 200, 0.6) 0 0.6px, transparent 1.3px) 7px 15px / 17px 19px,
      radial-gradient(ellipse at 65% 35%, #2a3462, #0d1128 75%);
  }
  .velvet {
    background:
      radial-gradient(ellipse at 25% 30%, rgba(170, 118, 206, 0.5), transparent 45%),
      radial-gradient(ellipse at 75% 70%, rgba(170, 118, 206, 0.4), transparent 40%),
      #452460;
  }
  p {
    margin-top: 0.7rem;
    font-size: 0.82rem;
  }

  /* A phone: the menu hangs from the whole bar along the top, which is as wide as the page. */
  @media (max-width: 640px), (max-height: 520px) {
    .settings {
      position: static;
    }
    fieldset {
      max-width: 100%;
      max-height: calc(100dvh - 4rem);
      overflow-y: auto;
    }
  }
  /* On its side, it's wide rather than tall. */
  @media (max-height: 520px) and (min-width: 521px) {
    fieldset {
      width: 31rem;
    }
    .tops {
      grid-template-columns: repeat(4, 1fr);
    }
    .sample {
      height: 3rem;
    }
  }
</style>

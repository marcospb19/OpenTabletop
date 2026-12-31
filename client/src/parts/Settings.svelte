<script lang="ts">
  // The cog along the top, and what a player can set for themselves: how their table looks.
  import { TOPS, type Top, chooseTop, coverChosen, nextVariant, topChosen, variantOf } from "../lib/tops.svelte";
  import { drawAhead, squareOf, waitedFor } from "../three/tops";

  const tops = Object.keys(TOPS) as Top[];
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

  /** What a screen reader says of a top's variant: "herringbone, 3 of 4". */
  const spoken = (top: Top) => {
    const { variants } = TOPS[top];
    const variant = variantOf(top);
    return `${variants[variant]!.replace(/-/g, " ")}, ${variant + 1} of ${variants.length}`;
  };

  // While the menu is open, the chosen top's next variant is drawn ahead: picked again, it shows at once.
  $effect(() => {
    if (!open) return;
    const top = topChosen();
    drawAhead({ top, variant: (variantOf(top) + 1) % TOPS[top].variants.length });
    return () => drawAhead(null);
  });

  /** The square the table waits for, while it's drawn. */
  let waiting = $state<string | null>(null);
  $effect(() => waitedFor((square) => (waiting = square)));
  /** Whether the chosen top's picture says it's on its way: only once it's been a while, or it'd flicker. */
  let slow = $state(false);
  $effect(() => {
    if (waiting === null || waiting !== squareOf(coverChosen())) return;
    const timer = setTimeout(() => (slow = true), 150);
    return () => {
      clearTimeout(timer);
      slow = false;
    };
  });

  /** Said aloud when the chosen top moves to another variant. */
  let said = $state("");

  /**
   * The chosen top picked again moves to its next variant. A click on a label is passed on
   * to its radio, which is clicked once; an arrow key chooses another top before clicking it,
   * if it does; and a click on the radio already chosen sets off no `change`.
   */
  function picked(top: Top) {
    if (top !== topChosen()) return chooseTop(top);
    nextVariant();
    if (TOPS[top].variants.length > 1) said = spoken(top);
  }
  /** Enter picks a top, and Space picks the chosen one again: on another, it chooses it by clicking it. */
  function pressedOn(e: KeyboardEvent, top: Top) {
    if (e.key !== "Enter" && !(e.key === " " && top === topChosen())) return;
    e.preventDefault();
    picked(top);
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
        {#each tops as top (top)}
          {@const { name, variants } = TOPS[top]}
          {@const variant = variantOf(top)}
          <label>
            <input
              type="radio"
              name="top"
              value={top}
              checked={top === topChosen()}
              aria-describedby={variants.length > 1 ? `variant-${top}` : undefined}
              onclick={() => picked(top)}
              onchange={() => chooseTop(top)}
              onkeydown={(e) => pressedOn(e, top)}
            />
            <!-- Each top as it looks in the variant it'd be shown in; the chosen one's says which, of how many. -->
            <span class="sample {top} {variants[variant]}">
              {#if top === topChosen() && variants.length > 1}
                <span class="count" aria-hidden="true">{variant + 1}/{variants.length}</span>
              {/if}
              {#if top === topChosen() && slow}
                <span class="drawing" aria-hidden="true"></span>
              {/if}
            </span>
            {name}
            {#if variants.length > 1}
              <span id="variant-{top}" hidden>{spoken(top)}</span>
            {/if}
          </label>
        {/each}
      </div>
      <p class="muted">Only you see this. Pick one again for another look.</p>
      <p class="unseen" aria-live="polite">{said}</p>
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
    position: relative;
    display: grid;
    place-items: center;
    height: 3.6rem;
    border-radius: var(--corner);
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  }
  .count {
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.42);
    color: #fff;
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.04em;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
  }
  /* In a corner, clear of the count: the table is still being drawn so. */
  .drawing {
    position: absolute;
    top: 0.35rem;
    right: 0.35rem;
    width: 0.7rem;
    height: 0.7rem;
    border: 2px solid rgba(255, 255, 255, 0.85);
    border-right-color: transparent;
    border-radius: 50%;
    filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.7));
    /* Still, for those who'd rather nothing moved: see app.css. */
    animation: spin 0.8s linear infinite;
  }
  .unseen {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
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
  .walnut.wide-planks {
    background:
      repeating-linear-gradient(90deg, rgba(20, 9, 3, 0.7) 0 1px, transparent 1px 31px),
      repeating-linear-gradient(91deg, rgba(40, 20, 8, 0.22) 0 1px, transparent 2px 7px),
      linear-gradient(10deg, #684129, #573620 50%, #6c4630);
  }
  .walnut.herringbone {
    background:
      linear-gradient(135deg, #5a3720 25%, transparent 25%) -8px 0 / 16px 16px,
      linear-gradient(225deg, #5a3720 25%, transparent 25%) -8px 0 / 16px 16px,
      linear-gradient(315deg, #5a3720 25%, transparent 25%) 0 0 / 16px 16px,
      linear-gradient(45deg, #5a3720 25%, transparent 25%) 0 0 / 16px 16px,
      #6e472c;
  }
  .walnut.slab {
    background:
      repeating-radial-gradient(ellipse 120% 70% at 45% 140%, rgba(30, 14, 5, 0.45) 0 1px, transparent 1.5px 8px),
      linear-gradient(170deg, #67412b, #54351f 50%, #6a4530);
  }
  .leather {
    background:
      radial-gradient(circle at 50% 45%, rgba(255, 190, 180, 0.16) 0 1.5px, transparent 2.5px) 0 0 / 6px 6px,
      radial-gradient(circle at 50% 45%, rgba(255, 190, 180, 0.12) 0 1.5px, transparent 2.5px) 3px 3px / 6px 6px,
      radial-gradient(circle at 40% 30%, #7d2a2b, #581a1d);
  }
  .leather.oxblood {
    background:
      radial-gradient(circle at 50% 45%, rgba(255, 170, 170, 0.12) 0 1px, transparent 1.8px) 0 0 / 4px 4px,
      radial-gradient(circle at 50% 45%, rgba(255, 170, 170, 0.08) 0 1px, transparent 1.8px) 2px 2px / 4px 4px,
      radial-gradient(circle at 40% 30%, #5f1422, #3a0912);
  }
  /* Its seams to one side and above the middle, clear of the number on it. */
  .leather.stitched {
    background:
      repeating-linear-gradient(90deg, rgba(240, 190, 170, 0.55) 0 4px, transparent 4px 7px) 0 calc(28% - 4px) / 100% 1px no-repeat,
      repeating-linear-gradient(90deg, rgba(240, 190, 170, 0.55) 0 4px, transparent 4px 7px) 0 calc(28% + 4px) / 100% 1px no-repeat,
      repeating-linear-gradient(0deg, rgba(240, 190, 170, 0.55) 0 4px, transparent 4px 7px) calc(26% - 4px) 0 / 1px 100% no-repeat,
      repeating-linear-gradient(0deg, rgba(240, 190, 170, 0.55) 0 4px, transparent 4px 7px) calc(26% + 4px) 0 / 1px 100% no-repeat,
      linear-gradient(90deg, transparent calc(26% - 1px), rgba(30, 5, 6, 0.75) 0 calc(26% + 1px), transparent 0),
      linear-gradient(0deg, transparent calc(72% - 1px), rgba(30, 5, 6, 0.75) 0 calc(72% + 1px), transparent 0),
      radial-gradient(circle at 40% 30%, #8a3530, #5e1d1d);
  }
  .linen {
    background:
      repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.13) 0 1px, transparent 1px 3px),
      repeating-linear-gradient(90deg, rgba(8, 16, 32, 0.35) 0 1px, transparent 1px 3px),
      #48658c;
  }
  .linen.fine-weave {
    background:
      repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.08) 0 1px, transparent 1px 2px),
      repeating-linear-gradient(90deg, rgba(4, 8, 20, 0.3) 0 1px, transparent 1px 2px),
      #2c3e62;
  }
  .linen.herringbone {
    background:
      linear-gradient(135deg, #1f2d4b 25%, transparent 25%) -3px 0 / 6px 6px,
      linear-gradient(225deg, #1f2d4b 25%, transparent 25%) -3px 0 / 6px 6px,
      linear-gradient(315deg, #1f2d4b 25%, transparent 25%) 0 0 / 6px 6px,
      linear-gradient(45deg, #1f2d4b 25%, transparent 25%) 0 0 / 6px 6px,
      #33466c;
  }
  .marble {
    background:
      linear-gradient(118deg, transparent 38%, rgba(214, 205, 190, 0.7) 39%, transparent 40.5%),
      linear-gradient(152deg, transparent 61%, rgba(214, 205, 190, 0.4) 62%, transparent 63%),
      linear-gradient(74deg, transparent 70%, rgba(214, 205, 190, 0.25) 71%, transparent 72%),
      radial-gradient(circle at 40% 30%, #30323a, #17181c);
  }
  .marble.gold-veins {
    background:
      linear-gradient(135deg, transparent 40%, rgba(214, 168, 92, 0.85) 41%, transparent 42.5%),
      linear-gradient(128deg, transparent 47%, rgba(214, 168, 92, 0.4) 47.5%, transparent 48.5%),
      linear-gradient(160deg, transparent 66%, rgba(214, 168, 92, 0.3) 66.5%, transparent 67.5%),
      radial-gradient(circle at 40% 30%, #2a2723, #141312);
  }
  .marble.white-veins {
    background:
      linear-gradient(132deg, transparent 44%, rgba(240, 238, 232, 0.9) 44.6%, transparent 45.6%),
      linear-gradient(132deg, transparent 52%, rgba(240, 238, 232, 0.35) 52.3%, transparent 52.9%),
      linear-gradient(60deg, transparent 72%, rgba(240, 238, 232, 0.3) 72.4%, transparent 73.2%),
      radial-gradient(circle at 40% 30%, #1f1f22, #0e0e10);
  }
  .slate {
    background:
      linear-gradient(168deg, transparent 32%, rgba(12, 16, 20, 0.55) 33%, transparent 37%),
      linear-gradient(192deg, transparent 63%, rgba(12, 16, 20, 0.45) 64%, transparent 69%),
      linear-gradient(100deg, #4b555f, #5d6872 55%, #465059);
  }
  .slate.honed {
    background:
      radial-gradient(ellipse at 30% 40%, rgba(120, 128, 138, 0.25), transparent 60%),
      linear-gradient(100deg, #39414a, #434c56 55%, #353c44);
  }
  .slate.tiles {
    background:
      linear-gradient(90deg, transparent calc(40% - 1px), #1d2227 0 40%, transparent 0) 0 0 / 100% 50% no-repeat,
      linear-gradient(90deg, transparent calc(85% - 1px), #1d2227 0 85%, transparent 0) 0 100% / 100% 50% no-repeat,
      linear-gradient(90deg, transparent calc(15% - 1px), #1d2227 0 15%, transparent 0) 0 100% / 100% 50% no-repeat,
      linear-gradient(0deg, transparent calc(50% - 1px), #1d2227 0 50%, transparent 0),
      linear-gradient(100deg, #535d67 40%, #47515a 0) 0 0 / 100% 50% no-repeat,
      linear-gradient(100deg, #4a545e 15%, #5a646e 0 85%, #4d5761 0) 0 100% / 100% 50% no-repeat;
  }
  .night {
    background:
      radial-gradient(circle, #fff 0 1px, transparent 1.8px) 4px 9px / 41px 37px,
      radial-gradient(circle, rgba(205, 220, 255, 0.8) 0 0.7px, transparent 1.4px) 13px 3px / 23px 29px,
      radial-gradient(circle, rgba(255, 232, 200, 0.6) 0 0.6px, transparent 1.3px) 7px 15px / 17px 19px,
      radial-gradient(ellipse at 65% 35%, #2a3462, #0d1128 75%);
  }
  .night.milky-way {
    background:
      radial-gradient(circle, #fff 0 0.8px, transparent 1.5px) 4px 9px / 31px 27px,
      radial-gradient(circle, rgba(205, 220, 255, 0.8) 0 0.6px, transparent 1.2px) 13px 3px / 13px 17px,
      linear-gradient(155deg, transparent 47%, rgba(16, 20, 42, 0.6) 51%, transparent 55%),
      linear-gradient(155deg, transparent 24%, rgba(140, 146, 196, 0.65) 50%, transparent 76%),
      #121731;
  }
  .night.nebula {
    background:
      radial-gradient(circle, #fff 0 1px, transparent 1.8px) 4px 9px / 41px 37px,
      radial-gradient(circle, rgba(255, 214, 232, 0.8) 0 0.7px, transparent 1.4px) 13px 3px / 23px 29px,
      radial-gradient(ellipse 45% 70% at 25% 35%, rgba(122, 62, 156, 0.85), transparent),
      radial-gradient(ellipse 45% 70% at 78% 65%, rgba(36, 118, 140, 0.85), transparent),
      #15142e;
  }
  .night.blue {
    background:
      radial-gradient(circle, #fff 0 1.2px, transparent 2.2px) 4px 9px / 47px 41px,
      radial-gradient(circle, rgba(205, 220, 255, 0.8) 0 0.7px, transparent 1.4px) 13px 3px / 29px 31px,
      radial-gradient(ellipse at 65% 35%, #37588e, #1a2b50 75%);
  }
  .velvet {
    background:
      radial-gradient(ellipse at 25% 30%, rgba(170, 118, 206, 0.5), transparent 45%),
      radial-gradient(ellipse at 75% 70%, rgba(170, 118, 206, 0.4), transparent 40%),
      #452460;
  }
  .velvet.even {
    background: radial-gradient(ellipse at 40% 30%, #573078, #432360);
  }
  .velvet.crushed {
    background:
      radial-gradient(ellipse 30% 22% at 20% 30%, rgba(176, 124, 212, 0.35), transparent),
      radial-gradient(ellipse 22% 30% at 55% 70%, rgba(176, 124, 212, 0.3), transparent),
      radial-gradient(ellipse 26% 18% at 80% 25%, rgba(176, 124, 212, 0.3), transparent),
      radial-gradient(ellipse 16% 24% at 40% 15%, rgba(20, 6, 34, 0.4), transparent),
      radial-gradient(ellipse 20% 16% at 75% 80%, rgba(20, 6, 34, 0.4), transparent),
      #42225e;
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

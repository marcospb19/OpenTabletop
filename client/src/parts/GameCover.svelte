<script lang="ts">
  // A game's box art: its own `cover` image if it has one, a picture of the table
  // (`npm run covers`) or a drawing to lay on it; else, from its own art, a fan of
  // its cards, its board on the table, or, with no art, dice.
  import type { PackInfo } from "../lib/protocol";

  let { pack }: { pack: PackInfo } = $props();

  type Sheet = { url: string; cols: number; rows: number; count: number; back: string | null };

  const sheet = $derived.by((): Sheet | null => {
    for (const [name, asset] of Object.entries(pack.assets)) {
      const url = pack.assetUrls[name];
      if (asset.kind !== "cardSheet" || !url) continue;
      return {
        url,
        cols: asset.cols,
        rows: asset.rows,
        count: asset.count ?? asset.cols * asset.rows,
        back: pack.assetUrls[asset.back] ?? null,
      };
    }
    return null;
  });

  /** A picture the pack made for the purpose. */
  const cover = $derived(pack.assets.cover?.kind === "image" ? (pack.assetUrls.cover ?? null) : null);
  /** Whether that's a drawing, to lay on the cloth: a picture has its own, and fills the frame. */
  const drawn = $derived(pack.assets.cover?.path.toLowerCase().endsWith(".svg") ?? false);

  const board = $derived.by(() => {
    for (const [name, asset] of Object.entries(pack.assets)) {
      if (asset.kind === "image" && pack.assetUrls[name] && /board/i.test(name)) return pack.assetUrls[name]!;
    }
    return null;
  });

  /** Four faces spread over the sheet: high ranks of different suits, on a 13 × 4 deck. */
  const faces = $derived.by(() => {
    if (!sheet) return [];
    const step = Math.max(1, Math.floor(sheet.count / 4));
    return [0, 1, 2, 3].map((i) => Math.min(sheet.count - 1, i * step + Math.max(0, sheet.cols - 1 - i)));
  });

  const facePosition = (s: Sheet, index: number) => {
    const col = index % s.cols;
    const row = Math.floor(index / s.cols);
    const x = s.cols > 1 ? (col / (s.cols - 1)) * 100 : 0;
    const y = s.rows > 1 ? (row / (s.rows - 1)) * 100 : 0;
    return `${x}% ${y}%`;
  };

  const PIPS: Record<number, [number, number][]> = {
    1: [[50, 50]],
    3: [[25, 25], [50, 50], [75, 75]],
    4: [[27, 27], [73, 27], [27, 73], [73, 73]],
    5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
    6: [[27, 25], [73, 25], [27, 50], [73, 50], [27, 75], [73, 75]],
  };
  const dice = [5, 3, 6] as const;
</script>

<div class="cover" aria-hidden="true">
  {#if cover}
    <img class="own" class:drawn class:picture={!drawn} src={cover} alt="" loading="lazy" />
  {:else if sheet}
    <div class="fan">
      {#if sheet.back}
        <span class="card back" style:background-image="url({sheet.back})" style:--i="-2"></span>
      {/if}
      {#each faces as index, i (i)}
        <span
          class="card"
          style:--i={i - 1}
          style:background-image="url({sheet.url})"
          style:background-size="{sheet.cols * 100}% {sheet.rows * 100}%"
          style:background-position={facePosition(sheet, index)}
        ></span>
      {/each}
    </div>
  {:else if board}
    <div class="board"><img src={board} alt="" loading="lazy" /></div>
  {:else}
    <div class="dice">
      {#each dice as value, i (i)}
        <span class="die" class:red={i === 1} style:--d={i}>
          {#each PIPS[value] as [x, y], p (p)}<i style:left="{x}%" style:top="{y}%"></i>{/each}
        </span>
      {/each}
    </div>
  {/if}
</div>

<style>
  .cover {
    position: relative;
    height: 150px;
    overflow: hidden;
    background:
      radial-gradient(ellipse 90% 80% at 50% 30%, rgba(255, 255, 255, 0.14), transparent 70%),
      linear-gradient(160deg, #23704d, #134530);
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.15), inset 0 -20px 40px -20px rgba(0, 0, 0, 0.4);
    perspective: 700px;
  }

  .own {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .own.drawn {
    object-fit: contain;
    padding: 8px;
  }
  :global(.picker .game:hover) .own {
    transform: scale(1.06);
  }
  :global(.picker .game:hover) .own.drawn {
    transform: scale(1.06) rotate(-2deg);
  }

  .fan {
    position: absolute;
    left: 50%;
    bottom: -38px;
    width: 0;
    height: 0;
  }
  .card {
    position: absolute;
    left: -38px;
    bottom: 0;
    width: 76px;
    height: 106px;
    border-radius: 6px;
    background-color: #fff;
    background-repeat: no-repeat;
    transform-origin: 50% 120%;
    transform: rotate(calc(var(--i) * 13deg)) translateY(calc(var(--i) * var(--i) * 3px - 52px));
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.18),
      0 10px 18px -8px rgba(0, 0, 0, 0.6);
    transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .back {
    background-size: cover;
    transform: rotate(-30deg) translate(-26px, -30px);
  }
  :global(.game:hover) .card:not(.back) {
    transform: rotate(calc(var(--i) * 17deg)) translateY(calc(var(--i) * var(--i) * 3px - 60px));
  }

  .board {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    transform-style: preserve-3d;
  }
  .board img {
    width: 150px;
    max-height: 190px;
    object-fit: contain;
    border-radius: 4px;
    transform: translateY(30px) rotateX(52deg) rotateZ(-18deg);
    box-shadow:
      0 0 0 3px #4a2e19,
      0 24px 30px -8px rgba(0, 0, 0, 0.6);
    transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  :global(.game:hover) .board img {
    transform: translateY(26px) rotateX(48deg) rotateZ(-10deg) scale(1.04);
  }

  .dice {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
  }
  .die {
    position: relative;
    width: 48px;
    height: 48px;
    border-radius: 10px;
    background: #fbf6ea;
    box-shadow:
      inset 0 -4px 0 rgba(0, 0, 0, 0.12),
      inset 0 0 0 1px rgba(0, 0, 0, 0.15),
      0 12px 16px -8px rgba(0, 0, 0, 0.6);
    transform: rotate(calc((var(--d) - 1) * 14deg)) translateY(calc((var(--d) - 1) * (var(--d) - 1) * 6px));
    transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  :global(.game:hover) .die {
    transform: rotate(calc((var(--d) - 1) * -10deg)) translateY(-6px);
  }
  .die.red {
    background: var(--red);
  }
  .die.red i {
    background: #fff;
  }
  .die i {
    position: absolute;
    width: 9px;
    height: 9px;
    margin: -4.5px 0 0 -4.5px;
    border-radius: 50%;
    background: #1f1b16;
  }
</style>

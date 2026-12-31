<script lang="ts">
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { tellDrafts } from "../lib/drafts";
  import type { Room } from "../lib/room.svelte";
  import { type Covered, sharedFocus } from "../lib/camera";
  import { onlyWords } from "../lib/panels";
  import { tellSeated } from "../lib/seated";
  import type { Panel } from "../lib/protocol";
  import Backdrop from "../parts/Backdrop.svelte";
  import ActButton from "../parts/ActButton.svelte";
  import Fold from "../parts/Fold.svelte";
  import Lobby from "../parts/Lobby.svelte";
  import Logo from "../parts/Logo.svelte";
  import PanelView from "../parts/PanelView.svelte";
  import Players from "../parts/Players.svelte";
  import Settings from "../parts/Settings.svelte";
  import TableView from "../parts/TableView.svelte";
  import type { Choice } from "../three/scene";

  let { room, onHome }: { room: Room; onHome: () => void } = $props();

  // A phone: panels go into a drawer at the bottom rather than down the sides.
  const phone = matchMedia("(max-width: 640px), (max-height: 520px)");
  let narrow = $state(phone.matches);
  $effect(() => {
    const changed = () => (narrow = phone.matches);
    phone.addEventListener("change", changed);
    return () => phone.removeEventListener("change", changed);
  });
  let drawerOpen = $state(false);
  // Not much wider than a table: the panels at its sides stand on it.
  const cramped = new MediaQuery("max-width: 1200px");

  // Room for only so much along the top: buttons with an icon go without words there.
  // (The same as for `.word`, below.)
  const tight = new MediaQuery("(max-width: 1250px), (max-height: 520px)");

  // What's chosen on the table: a card can be flipped and a die thrown from
  // here. With the rules on, games give buttons of their own for what they allow.
  let choice = $state<Choice | null>(null);
  let actOnChoice = () => {};
  function chose(chosen: Choice | null, act: () => void) {
    choice = chosen;
    actOnChoice = act;
  }

  const view = $derived(room.view);
  // A seat may have a zone of its own that its player looks at up close, or everyone
  // looks at the one of whoever's turn it is.
  let close = $state(true);
  const canLookClose = $derived(
    !!room.manifest &&
      !sharedFocus(room.manifest) &&
      (!!room.manifest.followTurn || (!!view?.seat && !!room.manifest.seats.find((s) => s.id === view.seat)?.focus)),
  );
  // A game's panels are for playing it: between games the room's card has the say.
  const panels = $derived(room.stage === "lobby" ? [] : (view?.panels ?? []));
  const place = (where: string) => panels.filter((p) => p.place === where && !p.pinned);
  // Always in sight: first at the side, or, on a phone, under the table rather than in the drawer.
  const pinned = $derived(panels.filter((p) => p.pinned));
  const topButtons = $derived(place("top").flatMap((p) => p.body.flatMap((node) => (node.kind === "button" ? [node] : []))));
  /**
   * How a side panel folds. What's only there to be read starts folded where it'd cover
   * the table: on a narrow page, or on the left with something pinned on the right.
   */
  const foldOf = (panel: Panel) => ({
    name: `${room.manifest?.id}/${panel.id}`,
    startShut: !narrow && (cramped.current || (panel.place === "left" && pinned.length > 0)) && onlyWords(panel),
  });
  const seatName = (id: string) => room.manifest?.seats.find((s) => s.id === id)?.name ?? id;
  const seatColor = (id: string) => room.manifest?.seats.find((s) => s.id === id)?.color ?? "#999";
  tellDrafts(() => room.drafts);
  tellSeated({
    get me() {
      return view?.seat ?? null;
    },
    who(seat) {
      const sitting = room.members.find((m) => m.seat === seat);
      return {
        name: sitting?.nickname ?? view?.players[seat] ?? seatName(seat),
        color: seatColor(seat),
        away: !!sitting && !sitting.here,
        computer: !!sitting?.computer,
        turn: room.stage === "playing" && (view?.active ?? []).includes(seat),
      };
    },
  });

  // What's pinned, and the buttons, are always over the same edges of the table: the
  // camera keeps clear of them. The drawer, once it's open, is over everything anyway.
  const flat = new MediaQuery("max-height: 520px");
  let sheetWidth = $state(0);
  let dockHeight = $state(0);
  let bottomHeight = $state(0);
  let under = $state.raw<Covered | null>(null);
  $effect(() => {
    if (!pinned.length) under = null;
    else if (!narrow) under = { top: 64, right: sheetWidth + 12, bottom: bottomHeight + 12 };
    else if (!drawerOpen) under = { top: flat.current ? 58 : 92, right: flat.current ? sheetWidth + 8 : 0, bottom: dockHeight };
  });

  /** What the drawer holds, for its handle. */
  const drawerSays = $derived(
    ["Players", ...[...place("left"), ...place("right")].flatMap((p) => (p.title ? [p.title] : [])), ...(room.log.length ? ["Log"] : [])].join(" · "),
  );

  const result = $derived(view?.result ?? null);
  const winners = $derived(result?.winners.map((s) => view?.players[s] ?? seatName(s)).join(" and ") ?? "");
  const iWon = $derived(!!result && !!view?.seat && result.winners.includes(view.seat));
  const myTurn = $derived(room.stage === "playing" && !!view?.seat && (view?.active ?? []).includes(view.seat));

  /**
   * Between games, and while the host chooses one, the room's card covers the
   * table; after a game, it waits until asked for.
   */
  let lobbyOpen = $state(false);
  const showLobby = $derived(
    !!room.stage && (!room.manifest || room.stage === "lobby" || (room.stage === "finished" && lobbyOpen)),
  );
  $effect(() => {
    if (room.stage !== "finished") lobbyOpen = false;
  });

  // A notice shows for a few seconds.
  let shown = $state<string | null>(null);
  $effect(() => {
    const notice = room.notice;
    if (!notice) return;
    shown = notice.text;
    const timer = setTimeout(() => (shown = null), 4000);
    return () => clearTimeout(timer);
  });

  let log: HTMLOListElement | undefined = $state();
  $effect(() => {
    // When a line comes, and when it's unfolded.
    void [room.log.length, log];
    void tick().then(() => log?.scrollTo({ top: log.scrollHeight }));
  });

  let copied = $state(false);
  async function copyLink() {
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  function leave() {
    room.leave();
    onHome();
  }

  function keys(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === "z" && view?.canUndo) {
      e.preventDefault();
      void room.undo();
    }
  }

  const ENDINGS = {
    left: ["You left the room", "See you at the next game."],
    replaced: ["Open somewhere else", "This room is open in another tab or window."],
    no_entry: ["This room is gone", "It closed, or this invitation no longer works."],
    closed: ["The room closed", "Nobody was using it, so it was put away."],
  } as const;
</script>

<svelte:window onkeydown={keys} />

<div class="room" class:dim={showLobby}>
  {#if room.manifest}
    <TableView {room} {close} {under} onChoice={chose} />
  {:else}
    <div class="backdrop felt"><Backdrop /></div>
  {/if}

  <header class="top">
    <div class="chit title">
      <button class="home" title="Leave the room" onclick={leave}><Logo size={28} /></button>
      <strong class="name">{room.manifest?.name ?? (room.stage ? "Choosing a game" : "…")}</strong>
      <button class="code" title="Copy a link to this room" onclick={copyLink}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>
        <span>{copied ? "Copied" : room.joined?.code}</span>
      </button>
    </div>

    {#if view && room.stage === "playing"}
      <div class="status" class:mine={myTurn}>{view.status}</div>
    {/if}
    {#if !room.online && !room.ending}<div class="status offline">Reconnecting…</div>{/if}

    <div class="actions">
      {#if canLookClose && room.stage !== "lobby"}
        {@const says = close ? "Whole table" : room.manifest?.followTurn ? "Follow the turn" : "My side"}
        <button class="btn glass" onclick={() => (close = !close)} title={says} aria-label={says}>
          <svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" /><path d="m20 20-4.8-4.8" /><path d="M7.5 10.5h6" />{#if !close}<path d="M10.5 7.5v6" />{/if}
          </svg>
          <span class="word">{says}</span>
        </button>
      {/if}
      {#if view?.canUndo}
        <button class="btn glass" onclick={() => room.undo()} title="Undo (Ctrl+Z)" aria-label="Undo">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
          <span class="word">Undo</span>
        </button>
      {/if}
      {#each topButtons as b (b.id)}
        <ActButton glass small={tight.current} label={b.label} confirm={b.confirm} icon={b.icon} disabled={b.disabled} act={() => void room.act({ kind: "button", button: b.id })} />
      {/each}
      {#if room.isHost && room.stage === "playing"}
        <ActButton glass small={narrow} label={narrow ? "End" : "End game"} confirm="End it for everyone?" act={() => void room.endGame()} />
      {:else if room.isHost && room.stage === "finished"}
        <button class="btn glass" onclick={() => room.endGame()}>{narrow ? "Room" : "Back to the room"}</button>
      {:else if room.stage === "finished" && !lobbyOpen}
        <button class="btn glass" onclick={() => (lobbyOpen = true)}>{narrow ? "Sides" : "Change sides"}</button>
      {/if}
      {#if room.manifest}<Settings />{/if}
      <button class="btn glass" onclick={leave} aria-label="Leave room" title="Leave room">
        <svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 17l-5-5 5-5" /><path d="M5 12h11" /></svg>
        <span class="word">Leave room</span>
      </button>
    </div>
  </header>

  {#snippet gameLog()}
    {#if room.log.length}
      <Fold name="log" title="Game log" quiet>
        <ol class="log" bind:this={log}>
          {#each room.log as line, i (i)}<li>{line}</li>{/each}
        </ol>
      </Fold>
    {/if}
  {/snippet}

  {#snippet actions()}
    {#each place("bottom") as panel (panel.id)}<PanelView {panel} act={room.act} />{/each}
    {#if choice && !room.rules && (choice.flip || choice.roll)}
      <div class="chit choice">
        <button class="btn" onclick={() => actOnChoice()}>{choice.roll ? "Roll" : "Flip"}</button>
      </div>
    {/if}
  {/snippet}

  {#if room.manifest && !narrow}
    <aside class="left">
      {#each place("left") as panel (panel.id)}<PanelView {panel} act={room.act} fold={foldOf(panel)} />{/each}
    </aside>

    <aside class="right" bind:offsetWidth={sheetWidth}>
      {#each pinned as panel (panel.id)}<PanelView {panel} act={room.act} sheet="tall" />{/each}
      {#if room.stage !== "lobby"}<Players {room} />{/if}
      {#each place("right") as panel (panel.id)}<PanelView {panel} act={room.act} fold={foldOf(panel)} />{/each}
      {@render gameLog()}
    </aside>

    <div class="bottom" class:steady={pinned.length} style:--right="{under?.right ?? 0}px" bind:offsetHeight={bottomHeight}>{@render actions()}</div>
  {:else if room.manifest && room.stage !== "lobby"}
    <!-- On a phone, what goes down the sides is in a drawer, under the actions. -->
    <div class="dock" class:pinning={pinned.length} style:--right="{under?.right ?? 0}px" bind:offsetHeight={dockHeight}>
      <div class="bottom" class:steady={pinned.length}>{@render actions()}</div>
      {#if pinned.length && !drawerOpen}
        <div class="pinned" bind:offsetWidth={sheetWidth}>
          {#each pinned as panel (panel.id)}<PanelView {panel} act={room.act} sheet="tight" />{/each}
        </div>
      {/if}
      <section class="drawer paper" class:open={drawerOpen}>
        <button class="handle" onclick={() => (drawerOpen = !drawerOpen)} aria-expanded={drawerOpen}>
          <span class="grip"></span>
          <span class="says">{drawerSays}</span>
          <span class="caret" class:shut={!drawerOpen}>▾</span>
        </button>
        {#if drawerOpen}
          <div class="drawer-body">
            <Players {room} />
            {#each [...place("left"), ...place("right")] as panel (panel.id)}<PanelView {panel} act={room.act} fold={foldOf(panel)} />{/each}
            {@render gameLog()}
          </div>
        {/if}
      </section>
    </div>
  {/if}

  {#if room.manifest}

    {#if result && room.stage === "finished" && !showLobby}
      <div class="result paper">
        <div class="medal">
          {result.winners.length ? "★" : room.manifest?.together ? "✕" : "="}
        </div>
        <div>
          <h2>{result.winners.length ? (iWon ? "You won!" : `${winners} won`) : room.manifest?.together ? (view?.seat ? "You lost" : "They lost") : "A draw"}</h2>
          <p class="muted">{result.reason}</p>
        </div>
        {#if room.isHost}
          <button class="btn primary" onclick={() => (room.lacks ? (lobbyOpen = true) : void room.start())}>Play again</button>
        {/if}
      </div>
    {/if}

    {#each place("modal") as panel (panel.id)}
      <div class="modal"><PanelView {panel} act={room.act} wide /></div>
    {/each}
  {/if}

  {#if showLobby}
    <div class="overlay">
      <Lobby {room} onClose={room.stage === "finished" && room.manifest ? () => (lobbyOpen = false) : null} />
    </div>
  {/if}

  {#if shown}<div class="notice" role="status">{shown}</div>{/if}

  {#if room.ending}
    <div class="overlay ending">
      <div class="paper card">
        <Logo size={48} />
        <h2>{ENDINGS[room.ending][0]}</h2>
        <p class="muted">{ENDINGS[room.ending][1]}</p>
        <div class="buttons">
          {#if room.ending === "replaced"}<button class="btn primary" onclick={() => room.reclaim()}>Play here instead</button>{/if}
          <button class="btn" onclick={onHome}>Back to the games</button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .room {
    position: fixed;
    inset: 0;
    overflow: hidden;
    background: var(--felt-deep);
  }
  .backdrop {
    isolation: isolate;
    position: absolute;
    inset: 0;
  }
  .room :global(.table) {
    transition: filter 0.4s ease;
  }
  .room.dim :global(.table) {
    filter: blur(3px) brightness(0.7) saturate(0.9);
  }

  .top {
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    right: 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    pointer-events: none;
    z-index: 2;
  }
  .top > :global(*) {
    pointer-events: auto;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-height: 42px;
    padding: 0 0.55rem 0 0.6rem;
  }
  .title strong {
    font: 700 1.1rem/1 var(--display);
    font-variation-settings: "SOFT" 0, "opsz" 72;
    letter-spacing: -0.01em;
  }
  .home {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--corner);
    background: none;
  }
  .home:hover {
    background: var(--paper-2);
  }
  .code {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin-left: 0.2rem;
    padding: 0.45rem 0.65rem 0.45rem 0.75rem;
    border: 0;
    border-left: 1px solid var(--rule);
    background: none;
    font: 650 0.82rem/1.2 var(--mono);
    letter-spacing: 0.06em;
    color: var(--ink-2);
  }
  .code:hover {
    color: var(--ink);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .status {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    padding: 0.57rem 1.1rem;
    border-radius: var(--corner);
    outline: 1px solid rgba(255, 255, 255, 0.2);
    outline-offset: -4px;
    background: rgba(17, 26, 20, 0.78);
    color: #fff;
    font-weight: 650;
    backdrop-filter: blur(8px);
    box-shadow: var(--lift);
    width: max-content;
    white-space: nowrap;
  }
  .status {
    transition:
      background 0.25s,
      color 0.25s;
  }
  .status.mine {
    background: var(--brass);
    color: #2b1d05;
    outline-color: rgba(43, 29, 5, 0.32);
  }
  .status.offline {
    background: var(--red);
  }
  .actions {
    margin-left: auto;
    display: flex;
    gap: 0.5rem;
  }
  .actions :global(.btn) {
    min-height: 42px;
  }

  aside {
    position: absolute;
    top: 4.6rem;
    bottom: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: 290px;
    pointer-events: none;
    /* A long panel scrolls rather than running off the screen. */
    overflow-y: auto;
    scrollbar-width: none;
    padding-bottom: 0.2rem;
  }
  aside > :global(*) {
    pointer-events: auto;
    flex: none;
  }
  .left {
    left: 0.75rem;
  }
  .right {
    right: 0.75rem;
  }

  .caret {
    color: var(--muted);
    transition: transform 0.15s;
  }
  .caret.shut {
    transform: rotate(-90deg);
  }
  .log {
    margin: 0;
    padding: 0 0 0 1.5rem;
    overflow-y: auto;
    font-size: 0.86rem;
    max-height: 28vh;
    color: var(--ink-2);
  }
  .log li {
    padding: 0.15rem 0;
  }
  .log li::marker {
    color: var(--muted);
    font-size: 0.78rem;
  }

  .bottom {
    position: absolute;
    bottom: 0.75rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 0.6rem;
  }

  /* Buttons alone need no sheet under them. */
  .bottom :global(.chit:not(:has(p, table, h3, form, [role="img"]))) {
    padding: 0;
    background: none;
    box-shadow: none;
  }
  .bottom :global(.chit:not(:has(p, table, h3, form, [role="img"])) .btn) {
    min-height: 46px;
    padding-inline: 1.4em;
  }
  .bottom :global(.chit:not(:has(p, table, h3, form, [role="img"])) .btn:not(.primary)) {
    box-shadow: var(--lift);
  }

  /* Beside something pinned: under the middle of what's free, and there whether or not it's one's turn. */
  .bottom.steady {
    left: calc(50% - var(--right, 0px) / 2);
    min-height: 68px;
    align-items: end;
  }

  .result {
    position: absolute;
    top: 4.6rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.1rem 1.35rem;
    animation: pop 0.4s both;
  }
  .result h2 {
    font-size: 1.4rem;
  }
  .medal {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: var(--brass);
    color: #2b1d05;
    font-size: 1.35rem;
  }

  .modal,
  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 1rem;
  }
  .modal {
    background: rgba(8, 20, 13, 0.4);
  }
  .overlay {
    z-index: 1;
    background: rgba(8, 20, 13, 0.25);
  }

  .notice {
    position: absolute;
    bottom: 5.5rem;
    left: 50%;
    transform: translateX(-50%);
    padding: 0.65rem 1.1rem;
    border-radius: var(--corner);
    background: var(--ink);
    color: #fff;
    font-weight: 600;
    box-shadow: var(--lift-small);
    animation: rise 0.25s both;
  }

  .ending {
    z-index: 3;
    background: rgba(8, 20, 13, 0.6);
    backdrop-filter: blur(4px);
  }
  .card {
    width: min(24rem, 100%);
    padding: 2rem;
    display: grid;
    gap: 0.7rem;
    justify-items: center;
    text-align: center;
    animation: pop 0.3s both;
  }
  .card h2 {
    font-size: 1.6rem;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: center;
    margin-top: 0.6rem;
  }

  .title .name {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .code {
    white-space: nowrap;
    flex: none;
  }
  .choice .btn {
    min-width: 6rem;
  }

  @media (max-width: 1250px), (max-height: 520px) {
    .word {
      display: none;
    }
  }
  @media (max-width: 900px) {
    aside {
      width: 240px;
    }
    .status {
      top: 3.6rem;
    }
  }

  /* The long list of games starts below the bar along the top, not under it. */
  @media (min-width: 641px) and (min-height: 521px) {
    .overlay:has(:global(.lobby.wide)) {
      padding-top: 4.4rem;
    }
  }

  /* A phone: one line along the top, the actions and a drawer at the bottom. */
  @media (max-width: 640px), (max-height: 520px) {
    .top {
      top: 0.5rem;
      left: 0.5rem;
      right: 0.5rem;
      gap: 0.4rem;
    }
    .title {
      min-width: 0;
      min-height: 38px;
      gap: 0.35rem;
    }
    /* Short of room, the name goes first, then the end of the code. */
    .title .name {
      flex-shrink: 1000000;
      font-size: 1rem;
    }
    .home,
    .code svg {
      flex: none;
    }
    .code span {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .code {
      flex: 0 1 auto;
      min-width: 0;
      margin-left: 0;
      padding: 0.4rem 0.45rem 0.4rem 0.5rem;
      font-size: 0.74rem;
    }
    .actions {
      flex: none;
      gap: 0.3rem;
    }
    .actions :global(.btn) {
      min-height: 38px;
      padding: 0.5rem 0.7rem;
      font-size: 0.85rem;
    }
    .status {
      top: 3.4rem;
      max-width: calc(100% - 1rem);
      font-size: 0.88rem;
      white-space: normal;
      text-align: center;
    }
    .overlay {
      align-items: start;
      padding: 3.9rem 0.5rem 0.5rem;
    }
    .result {
      top: 6.2rem;
      left: 0.5rem;
      right: 0.5rem;
      transform: none;
      flex-wrap: wrap;
    }
    .result h2 {
      font-size: 1.2rem;
    }
    .notice {
      top: 6.2rem;
      bottom: auto;
      max-width: calc(100% - 1rem);
      text-align: center;
    }
    .dock {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
      pointer-events: none;
    }
    .dock > :global(*) {
      pointer-events: auto;
    }
    .dock .bottom {
      position: static;
      transform: none;
      flex-wrap: wrap;
      justify-content: center;
      padding: 0 0.5rem;
      pointer-events: none;
    }
    .dock .bottom > :global(*) {
      pointer-events: auto;
    }
    .dock .bottom.steady {
      min-height: 54px;
    }
    .pinning .bottom :global(.chit:has(p, table, h3, form, [role="img"])) {
      padding: 0.35rem 0.5rem;
    }
    .pinned {
      display: grid;
      gap: 0.4rem;
      width: calc(100% - 0.8rem);
    }
    .drawer {
      width: 100%;
      border-radius: var(--corner) var(--corner) 0 0;
      padding: 0 0.6rem env(safe-area-inset-bottom);
      display: flex;
      flex-direction: column;
      max-height: 62dvh;
      box-shadow:
        inset 0 3px 0 var(--paper),
        inset 0 4px 0 var(--fine),
        0 -8px 26px -12px rgba(4, 16, 10, 0.6);
    }
    .handle {
      position: relative;
      display: flex;
      align-items: center;
      gap: 0.6rem;
      width: 100%;
      padding: 0.95rem 0.4rem 0.75rem;
      border: 0;
      background: none;
      font-weight: 600;
      font-size: 0.9rem;
      color: var(--ink-2);
    }
    .grip {
      position: absolute;
      top: 0.4rem;
      left: 50%;
      width: 36px;
      height: 4px;
      margin-left: -18px;
      border-radius: 2px;
      background: var(--line-strong);
    }
    .says {
      flex: 1;
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .drawer .caret {
      transform: rotate(180deg);
    }
    .drawer .caret.shut {
      transform: none;
    }
    .drawer-body {
      display: flex;
      flex-direction: column;
      overflow-y: auto;
      padding-bottom: 0.7rem;
    }
    .drawer-body > :global(*) {
      flex: none;
    }
    /* Inside the drawer the panels are on paper already: a line between them will do. */
    .drawer-body :global(.chit) {
      border-top: 1px solid var(--rule);
      border-radius: 0;
      background: none;
      box-shadow: none;
    }
    .drawer-body :global(.fold h3 button),
    .drawer-body :global(.fold > .body) {
      padding-inline: 0.4rem;
    }
    .log {
      max-height: none;
    }
  }
  /* A small phone: the buttons stand closer, to leave the room's code its place. */
  @media (max-width: 380px) {
    .title {
      gap: 0.15rem;
      padding-inline: 0.4rem;
    }
    .actions {
      gap: 0.2rem;
    }
    .actions :global(.btn.glass) {
      padding-inline: 0.5rem;
    }
  }
  /* A phone on its side: the status fits in the top row, off the table's far edge. */
  @media (max-height: 520px) and (min-width: 641px) {
    .status {
      top: 0.5rem;
      max-width: 40%;
    }
    .result,
    .notice {
      top: 3.6rem;
    }
    /* Its sheet is at the side, over the drawer's handle. */
    .pinned {
      position: fixed;
      top: 3.2rem;
      right: 0.5rem;
      width: 19.5rem;
    }
    .pinned:not(:has(:global(table + table))) {
      width: 12rem;
    }
    .pinning .bottom {
      transform: translateX(calc(var(--right) / -2));
    }
  }
</style>

<script lang="ts">
  import { tick } from "svelte";
  import type { Room } from "../lib/room.svelte";
  import PanelView from "../parts/PanelView.svelte";
  import Seats from "../parts/Seats.svelte";
  import TableView from "../parts/TableView.svelte";

  let { room, onHome }: { room: Room; onHome: () => void } = $props();

  const view = $derived(room.view);
  const panels = $derived(view?.panels ?? []);
  const place = (where: string) => panels.filter((p) => p.place === where);
  const press = (button: string) => void room.act({ kind: "button", button });
  const seatName = (id: string) => room.manifest?.seats.find((s) => s.id === id)?.name ?? id;

  const result = $derived(view?.result ?? null);
  const winners = $derived(
    result?.winners.map((s) => `${view?.players[s] ?? seatName(s)} (${seatName(s)})`).join(" and ") ?? "",
  );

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
    void room.log.length;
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
    left: "You left the room.",
    replaced: "This seat is open in another tab or window.",
    no_entry: "That room is gone, or this seat no longer works.",
    closed: "The room closed: nobody was using it.",
  };
</script>

<svelte:window onkeydown={keys} />

<div class="room">
  {#if room.manifest}
    <TableView {room} />
  {/if}

  <header class="top panel">
    <strong>{room.manifest?.name ?? "…"}</strong>
    <button class="code" title="Copy a link to this room" onclick={copyLink}>
      {copied ? "Link copied" : room.joined?.code}
    </button>
    {#if view && room.stage !== "lobby"}
      <span class="status">{view.status}</span>
    {/if}
    {#if !room.online && !room.ending}<span class="offline">Reconnecting…</span>{/if}
    <span class="grow"></span>
    {#if view?.canUndo}<button onclick={() => room.undo()} title="Ctrl+Z">Undo</button>{/if}
    <button onclick={leave}>Leave</button>
  </header>

  {#if room.manifest}
    <aside class="left">
      {#each place("left") as panel (panel.id)}<PanelView {panel} {press} />{/each}
    </aside>

    <aside class="right">
      {#if room.stage !== "lobby"}<Seats {room} />{/if}
      {#each place("right") as panel (panel.id)}<PanelView {panel} {press} />{/each}
      {#if room.log.length}
        <section class="panel log">
          <h3>Log</h3>
          <ol bind:this={log}>
            {#each room.log as line, i (i)}<li>{line}</li>{/each}
          </ol>
        </section>
      {/if}
    </aside>

    <div class="bottom">
      {#each place("bottom") as panel (panel.id)}<PanelView {panel} {press} />{/each}
    </div>

    {#if room.stage === "lobby"}
      <div class="lobby">
        <h2>{room.manifest.name}</h2>
        <p class="muted">Take a seat, then the host starts. Share the room's code: <b>{room.joined?.code}</b></p>
        <Seats {room} />
      </div>
    {/if}

    {#if result && room.stage === "finished"}
      <div class="result panel">
        <h2>{result.winners.length ? `${winners} won` : "A draw"}</h2>
        <p>{result.reason}</p>
      </div>
    {/if}

    {#each place("modal") as panel (panel.id)}
      <div class="modal"><PanelView {panel} {press} /></div>
    {/each}
  {/if}

  {#if shown}<div class="notice panel">{shown}</div>{/if}

  {#if room.ending}
    <div class="ending">
      <div class="panel">
        <p>{ENDINGS[room.ending]}</p>
        <div class="buttons">
          {#if room.ending === "replaced"}<button class="primary" onclick={() => room.reclaim()}>Play here</button>{/if}
          <button onclick={onHome}>Home</button>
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
  }
  .top {
    position: absolute;
    top: 0.6rem;
    left: 0.6rem;
    right: 0.6rem;
    display: flex;
    gap: 0.8rem;
    align-items: center;
    padding: 0.4rem 0.6rem 0.4rem 1rem;
  }
  .code {
    font-family: ui-monospace, monospace;
    letter-spacing: 0.05em;
  }
  .status {
    font-weight: 600;
  }
  .offline {
    color: var(--bad);
  }
  .grow {
    flex: 1;
  }
  aside {
    position: absolute;
    top: 4rem;
    bottom: 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    width: 300px;
    pointer-events: none;
  }
  aside > :global(*) {
    pointer-events: auto;
  }
  .left {
    left: 0.6rem;
  }
  .right {
    right: 0.6rem;
  }
  .log {
    min-height: 0;
    flex-shrink: 1;
    display: flex;
    flex-direction: column;
  }
  .log h3 {
    margin: 0 0 0.3rem;
    font-size: 0.95rem;
  }
  .log ol {
    margin: 0;
    padding: 0 0 0 1.4rem;
    overflow-y: auto;
    font-size: 0.88rem;
    max-height: 30vh;
  }
  .log li {
    padding: 0.1rem 0;
  }
  .bottom {
    position: absolute;
    bottom: 0.6rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 0.6rem;
  }
  .lobby {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 1.4rem 1.6rem;
    display: grid;
    gap: 0.6rem;
    max-width: 440px;
  }
  .lobby h2 {
    margin: 0;
  }
  .lobby p {
    margin: 0;
  }
  .result {
    position: absolute;
    top: 4.4rem;
    left: 50%;
    transform: translateX(-50%);
    text-align: center;
  }
  .result h2 {
    margin: 0;
    color: var(--good);
  }
  .result p {
    margin: 0.3rem 0 0;
  }
  .modal {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.35);
  }
  .notice {
    position: absolute;
    bottom: 5rem;
    left: 50%;
    transform: translateX(-50%);
    border-color: rgba(255, 123, 114, 0.5);
  }
  .ending {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.55);
  }
  .buttons {
    display: flex;
    gap: 0.5rem;
    justify-content: center;
  }
</style>

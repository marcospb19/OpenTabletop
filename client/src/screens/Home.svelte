<script lang="ts">
  import { untrack } from "svelte";
  import { JOIN_ERRORS, joinRoom, listPacks, openRoom, type JoinResult } from "../lib/api";
  import type { Joined, PackInfo } from "../lib/protocol";
  import { keepNickname, lastNickname, tidyCode } from "../lib/seats";

  let { code = "", onEnter }: { code?: string; onEnter: (joined: Joined) => void } = $props();

  let nickname = $state(lastNickname());
  let typedCode = $state(untrack(() => code));
  let error = $state("");
  let busy = $state(false);
  let packs = $state<PackInfo[] | null>(null);
  let offline = $state(false);

  listPacks().then(
    (list) => (packs = list),
    () => (offline = true),
  );

  async function go(attempt: () => Promise<JoinResult>) {
    if (!nickname.trim()) {
      error = "Choose a name first.";
      return;
    }
    busy = true;
    error = "";
    const result = await attempt();
    busy = false;
    if (result.ok) {
      keepNickname(nickname.trim());
      onEnter(result.joined);
    } else {
      error = JOIN_ERRORS[result.error];
    }
  }

  function join(e: SubmitEvent) {
    e.preventDefault();
    const tidy = tidyCode(typedCode);
    if (!tidy) {
      error = "A room's code is eight letters, like MIRU-KAFO.";
      return;
    }
    void go(() => joinRoom(tidy, nickname.trim()));
  }

  const seatList = (pack: PackInfo) =>
    pack.seats.length === pack.minPlayers ? `${pack.seats.length} players` : `${pack.minPlayers}–${pack.seats.length} players`;
</script>

<main>
  <header>
    <h1>OpenTabletop</h1>
    <p class="muted">Board and card games, in your browser, with friends.</p>
  </header>

  <section class="panel who">
    <label>
      Your name
      <input bind:value={nickname} maxlength="24" placeholder="Ana" autocomplete="nickname" />
    </label>
    <form onsubmit={join}>
      <label>
        Join a room
        <input bind:value={typedCode} placeholder="MIRU-KAFO" autocapitalize="characters" spellcheck="false" />
      </label>
      <button type="submit" disabled={busy}>Join</button>
    </form>
    {#if error}<p class="error">{error}</p>{/if}
  </section>

  <section>
    <h2>Or start a game</h2>
    {#if offline}
      <p class="error">The server can't be reached.</p>
    {:else if !packs}
      <p class="muted">Loading the games…</p>
    {:else}
      <ul class="packs">
        {#each packs as pack (pack.id)}
          <li class="panel">
            <h3>{pack.name}</h3>
            <p class="muted">{seatList(pack)}</p>
            <p class="seats">
              {#each pack.seats as seat (seat.id)}
                <span style:--seat={seat.color}>{seat.name}</span>
              {/each}
            </p>
            <button class="primary" disabled={busy} onclick={() => go(() => openRoom(pack.id, nickname.trim()))}>
              Open a room
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</main>

<style>
  main {
    max-width: 960px;
    margin: 0 auto;
    padding: 3rem 1.5rem;
    display: grid;
    gap: 2rem;
  }
  h1 {
    margin: 0;
    font-size: 2.4rem;
    letter-spacing: -0.02em;
  }
  header p {
    margin: 0.3rem 0 0;
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    gap: 1.5rem;
    align-items: end;
  }
  label {
    display: grid;
    gap: 0.3rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  form {
    display: flex;
    gap: 0.5rem;
    align-items: end;
  }
  .error {
    color: var(--bad);
    margin: 0;
    flex-basis: 100%;
  }
  h2 {
    font-size: 1.1rem;
    margin: 0 0 0.8rem;
  }
  .packs {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 1rem;
  }
  .packs li {
    display: grid;
    gap: 0.4rem;
    align-content: start;
  }
  h3 {
    margin: 0;
  }
  .packs p {
    margin: 0;
  }
  .seats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    font-size: 0.8rem;
  }
  .seats span {
    border-left: 4px solid var(--seat);
    padding: 0.05rem 0.4rem;
    background: rgba(255, 255, 255, 0.05);
    border-radius: 4px;
  }
  .packs button {
    margin-top: 0.5rem;
    justify-self: start;
  }
</style>

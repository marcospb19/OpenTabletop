<script lang="ts">
  // The front door: a name, a code to join with, or a game to open a room for.
  import { JOIN_ERRORS, joinRoom, listPacks, openRoom, type JoinResult } from "../lib/api";
  import type { Joined, PackInfo } from "../lib/protocol";
  import { keepNickname, lastNickname, tidyCode } from "../lib/seats";
  import Hero from "../parts/Hero.svelte";
  import GameCover from "../parts/GameCover.svelte";
  import Logo from "../parts/Logo.svelte";

  let { onEnter }: { onEnter: (joined: Joined) => void } = $props();

  let nickname = $state(lastNickname());
  let typedCode = $state("");
  let error = $state("");
  let nameError = $state(false);
  let busy = $state<string | null>(null);
  let packs = $state<PackInfo[] | null>(null);
  let offline = $state(false);
  let nameInput: HTMLInputElement | undefined = $state();

  listPacks().then(
    (list) => (packs = list),
    () => (offline = true),
  );

  async function go(what: string, attempt: () => Promise<JoinResult>) {
    if (!nickname.trim()) {
      nameError = true;
      error = "First, the name the others will see.";
      nameInput?.focus();
      return;
    }
    busy = what;
    error = "";
    nameError = false;
    const result = await attempt();
    busy = null;
    if (result.ok) {
      keepNickname(nickname.trim());
      onEnter(result.joined);
    } else {
      error = JOIN_ERRORS[result.error];
      nameError = result.error === "bad_nickname" || result.error === "nickname_taken";
    }
  }

  function join(e: SubmitEvent) {
    e.preventDefault();
    const tidy = tidyCode(typedCode);
    if (!tidy) {
      error = "A room's code is eight letters, like MIRU-KAFO.";
      return;
    }
    void go("join", () => joinRoom(tidy, nickname.trim()));
  }

  const players = (pack: PackInfo) =>
    pack.seats.length === pack.minPlayers ? `${pack.seats.length} players` : `${pack.minPlayers}–${pack.seats.length} players`;
</script>

<div class="page felt">
  <nav>
    <a class="brand" href="/" aria-label="OpenTabletop">
      <Logo size={38} />
      <span>OpenTabletop</span>
    </a>
  </nav>

  <section class="hero">
    <div class="pitch">

      <h1>Board games together, for free, from anywhere</h1>
      <p class="lede">
        Board and card games in your browser. Create a room, send the link to your friends, and play your favourite board and card games together
      </p>

      <div class="paper start">
        <label class="field">
          Your name
          <input
            class="input"
            class:wrong={nameError}
            bind:this={nameInput}
            bind:value={nickname}
            oninput={() => (nameError = false)}
            maxlength="24"
            placeholder="What should we call you?"
            autocomplete="nickname"
          />
        </label>
        <form onsubmit={join}>
          <label class="field">
            Have a room code?
            <input
              class="input code"
              bind:value={typedCode}
              placeholder="MIRU-KAFO"
              autocapitalize="characters"
              spellcheck="false"
            />
          </label>
          <button class="btn big" type="submit" disabled={busy !== null}>
            {busy === "join" ? "Joining…" : "Join"}
          </button>
        </form>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <div class="or"><span>or</span></div>
        <button class="btn primary big" disabled={busy !== null} onclick={() => go("open", () => openRoom(null, nickname.trim()))}>
          {busy === "open" ? "Creating…" : "Create a room"}
        </button>
      </div>
    </div>

    <div class="stage">
      {#if packs}<Hero {packs} />{/if}
    </div>
  </section>

  <section class="games" id="games">
    <header>
      <h2>Pick a game</h2>
      <p>Opens a room set up for it, with a link to send your friends. You can change the game inside.</p>
    </header>
    {#if offline}
      <p class="paper note error">The server can't be reached. Is it running?</p>
    {:else if !packs}
      <ul class="grid">
        {#each [0, 1, 2] as i (i)}<li class="paper game ghost"></li>{/each}
      </ul>
    {:else}
      <ul class="grid">
        {#each packs as pack, i (pack.id)}
          <li class="paper game" style:animation-delay="{i * 50}ms">
            <GameCover {pack} />
            <div class="about">
              <h3>{pack.name}</h3>
              <p class="muted">{players(pack)}</p>
            </div>
            {#if pack.about}<p class="credit">{pack.about}</p>{/if}
            <button
              class="btn primary"
              disabled={busy !== null}
              onclick={() => go(pack.id, () => openRoom(pack.id, nickname.trim()))}
            >
              {busy === pack.id ? "Opening…" : "Open a room"}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <footer>
    <Logo size={22} />
    <span>https://github.com/vrmiguel/OpenTabletop</span>
  </footer>
</div>

<style>
  .page {
    min-height: 100%;
    color: #fff;
    overflow-x: clip;
  }

  nav {
    max-width: 1180px;
    margin: 0 auto;
    padding: 1.4rem 1.5rem 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    color: #fff;
    text-decoration: none;
    font: 750 1.35rem/1 var(--display);
    letter-spacing: -0.02em;
  }
  .tag {
    font-size: 0.8rem;
    font-weight: 650;
    padding: 0.35rem 0.8rem;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    border: 1px solid rgba(255, 255, 255, 0.18);
  }

  .hero {
    max-width: 1180px;
    margin: 0 auto;
    padding: 2rem 1.5rem 1rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
    gap: 1rem;
    align-items: center;
  }
  .pitch {
    display: grid;
    gap: 1.1rem;
    animation: rise 0.5s both;
  }
  .kicker {
    font-size: 0.8rem;
    font-weight: 750;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brass);
  }
  h1 {
    font-size: clamp(2.6rem, 5.4vw, 4.4rem);
    font-weight: 800;
    font-variation-settings: "SOFT" 100, "WONK" 1, "opsz" 144;
    letter-spacing: -0.03em;
    line-height: 0.98;
    text-shadow: 0 2px 18px rgba(0, 0, 0, 0.25);
  }
  .lede {
    max-width: 34rem;
    font-size: 1.1rem;
    color: rgba(255, 255, 255, 0.85);
  }
  .start {
    margin-top: 0.6rem;
    padding: 1.4rem;
    display: grid;
    gap: 1rem;
    max-width: 30rem;
  }
  .start form {
    display: flex;
    gap: 0.6rem;
    align-items: end;
  }
  .start form .field {
    flex: 1;
  }
  .start .btn.big {
    min-height: 46px;
  }
  .or {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    color: #a79c8c;
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .or::before,
  .or::after {
    content: "";
    flex: 1;
    height: 1px;
    background: var(--line);
  }
  .wrong {
    border-color: var(--red);
    box-shadow: 0 0 0 3px rgba(200, 55, 59, 0.2);
  }
  .stage {
    position: relative;
    height: clamp(340px, 44vw, 560px);
    margin-right: -2rem;
  }

  .games {
    max-width: 1180px;
    margin: 0 auto;
    padding: 2.5rem 1.5rem 3rem;
  }
  .games header {
    display: grid;
    gap: 0.35rem;
    margin-bottom: 1.4rem;
  }
  h2 {
    font-size: 2rem;
    font-weight: 750;
  }
  .games header p {
    color: rgba(255, 255, 255, 0.75);
  }
  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 1.25rem;
  }
  .game {
    padding: 0.9rem 0.9rem 1.1rem;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    animation: rise 0.45s both;
    transition:
      transform 0.2s ease,
      box-shadow 0.2s ease;
  }
  .game:hover {
    transform: translateY(-4px);
    box-shadow:
      inset 0 0 0 6px var(--paper),
      inset 0 0 0 7px var(--line),
      0 28px 50px -20px rgba(5, 20, 12, 0.75),
      0 6px 14px -6px rgba(5, 20, 12, 0.4);
  }
  .game.ghost {
    height: 300px;
    opacity: 0.4;
  }
  .about {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0 0.3rem;
  }
  .about h3 {
    font-size: 1.35rem;
  }
  .about p {
    font-size: 0.88rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .credit {
    margin-top: -0.35rem;
    padding: 0 0.3rem;
    font-size: 0.8rem;
    font-style: italic;
    color: var(--ink-2);
  }
  .game .btn {
    margin: auto 0.3rem 0;
  }
  .note {
    padding: 1rem 1.3rem;
  }

  footer {
    max-width: 1180px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 2.5rem;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    font-size: 0.85rem;
    color: rgba(255, 255, 255, 0.6);
  }

  @media (max-width: 860px) {
    .hero {
      grid-template-columns: 1fr;
    }
    .stage {
      order: -1;
      height: 300px;
      margin: 0 -1.5rem;
    }
  }
  /* Two games to a row on a phone, each smaller. */
  @media (max-width: 560px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.7rem;
    }
    .game {
      padding: 0.5rem 0.5rem 0.65rem;
      gap: 0.5rem;
    }
    .game :global(.cover) {
      height: 96px;
    }
    .game :global(.cover > *) {
      scale: 0.66;
    }
    .about {
      flex-direction: column;
      gap: 0.1rem;
      padding: 0 0.2rem;
    }
    .about h3 {
      font-size: 1.1rem;
    }
    .about p {
      font-size: 0.78rem;
    }
    .game .btn {
      margin: auto 0 0;
      padding: 0.55rem 0.6rem;
      font-size: 0.88rem;
    }
  }
</style>

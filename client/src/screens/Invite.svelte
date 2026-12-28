<script lang="ts">
  // A link to a room: straight in with the name this browser used last, or,
  // without one, only that to ask.
  import { untrack } from "svelte";
  import { JOIN_ERRORS, joinRoom, peekRoom } from "../lib/api";
  import type { Joined, RoomInfo } from "../lib/protocol";
  import Backdrop from "../parts/Backdrop.svelte";
  import Avatar from "../parts/Avatar.svelte";
  import { keepNickname, lastNickname } from "../lib/seats";
  import Logo from "../parts/Logo.svelte";

  let { code, onEnter, onHome }: { code: string; onEnter: (joined: Joined) => void; onHome: () => void } = $props();

  let nickname = $state(lastNickname());
  let error = $state("");
  /** Whether there's no going in: the room is gone or full, so only home is left. */
  let shut = $state(false);
  let busy = $state(false);
  /** What's going on inside, once the server has said. */
  let info = $state<RoomInfo | null>(null);

  // The screen is made anew for each code.
  void peekRoom(untrack(() => code)).then((seen) => {
    if (seen === "offline") return;
    if (!seen) {
      error = JOIN_ERRORS.no_such_room;
      shut = true;
    } else if (seen.full) {
      error = JOIN_ERRORS.room_full;
      shut = true;
    } else {
      info = seen;
    }
  });

  const others = $derived.by(() => {
    if (!info) return "";
    const names = info.members;
    if (names.length <= 3) return names.join(", ").replace(/, ([^,]*)$/, " and $1");
    return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  });

  async function enter() {
    const name = nickname.trim();
    if (!name) {
      error = "Choose the name the others will see.";
      return;
    }
    busy = true;
    error = "";
    const result = await joinRoom(code, name);
    busy = false;
    if (result.ok) {
      keepNickname(name);
      onEnter(result.joined);
      return;
    }
    error = JOIN_ERRORS[result.error];
    shut = result.error === "no_such_room" || result.error === "room_full";
  }

  // Someone who has been here before goes straight in.
  untrack(() => {
    if (nickname.trim()) void enter();
  });

  function submit(e: SubmitEvent) {
    e.preventDefault();
    void enter();
  }

  const focus = (input: HTMLInputElement) => input.focus();
</script>

<div class="page felt">
  <Backdrop />
  {#if busy && !error}
    <div class="joining" aria-live="polite">
      <span class="spinner"></span>
      <p>Joining {#if info?.game}<b>{info.game}</b> in {/if}<b>{code}</b>…</p>
    </div>
  {:else}
    <form class="paper card" onsubmit={submit}>
      <Logo size={52} />
      {#if shut}
        <h1>That room isn't open</h1>
        <p class="muted">{error}</p>
        <button class="btn primary big" type="button" onclick={onHome}>Find a game</button>
      {:else}
        <p class="eyebrow">You're invited to room</p>
        <h1 class="code">{code}</h1>
        {#if info}
          <div class="inside">
            <p class="game">{info.game ? `${info.game}${info.stage === "playing" ? ", being played" : ""}` : `${info.host} is choosing a game`}</p>
            <p class="who">
              <span class="faces">
                {#each info.members.slice(0, 5) as name (name)}<Avatar {name} size={26} />{/each}
              </span>
              {others} {info.members.length === 1 ? "is" : "are"} in the room
            </p>
          </div>
        {/if}
        <label class="field">
          Your name
          <input class="input" bind:value={nickname} maxlength="24" placeholder="What should we call you?" autocomplete="nickname" {@attach focus} />
        </label>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <button class="btn primary big" type="submit" disabled={busy}>{busy ? "Joining…" : "Join the room"}</button>
        <button class="link" type="button" onclick={onHome}>Or start a room of your own</button>
      {/if}
    </form>
  {/if}
</div>

<style>
  .page {
    isolation: isolate;
    min-height: 100%;
    display: grid;
    place-items: center;
    padding: 2rem 1rem;
  }
  .card {
    width: min(26rem, 100%);
    padding: 2.2rem 2rem 1.8rem;
    display: grid;
    gap: 1rem;
    justify-items: center;
    text-align: center;
    animation: pop 0.35s both;
  }
  .card .field {
    justify-self: stretch;
    text-align: left;
  }
  .card .btn {
    justify-self: stretch;
  }
  h1 {
    font-size: 1.9rem;
  }
  .code {
    font: 700 2.2rem/1 var(--mono);
    margin-top: -0.5rem;
  }
  .inside {
    justify-self: stretch;
    display: grid;
    gap: 0.5rem;
    padding: 0.9rem 0;
    border-block: 1px solid var(--rule);
  }
  .game {
    font: 700 1.15rem/1.2 var(--display);
  }
  .who {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.55rem;
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--ink-2);
  }
  .faces {
    display: inline-flex;
  }
  .faces :global(.avatar + .avatar) {
    margin-left: -6px;
  }
  .link {
    font-size: 0.9rem;
    color: var(--ink-2);
  }
  .joining {
    display: grid;
    gap: 1rem;
    justify-items: center;
    color: #fff;
    font-size: 1.1rem;
  }
  .spinner {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 3px solid rgba(255, 255, 255, 0.25);
    border-top-color: var(--brass);
    animation: spin 0.8s linear infinite;
  }
</style>

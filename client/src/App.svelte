<script lang="ts">
  // The page is the home screen, a room, or the way into one, by the address: `#MIRU-KAFO`.
  import { onDestroy } from "svelte";
  import { Room } from "./lib/room.svelte";
  import { savedSeat, tidyCode } from "./lib/seats";
  import type { Joined } from "./lib/protocol";
  import Home from "./screens/Home.svelte";
  import Invite from "./screens/Invite.svelte";
  import RoomScreen from "./screens/RoomScreen.svelte";

  let room = $state<Room | null>(null);
  /** The room in the address, when this browser isn't in it yet. */
  let code = $state("");

  function enter(joined: Joined) {
    room?.close();
    const next = new Room();
    next.connect(joined);
    room = next;
    code = joined.code;
    if (location.hash !== `#${joined.code}`) history.replaceState(null, "", `#${joined.code}`);
  }

  function home() {
    room?.close();
    room = null;
    code = "";
    history.replaceState(null, "", location.pathname);
  }

  /** Goes where the address says: a room this browser is in, or the way into one. */
  function follow() {
    const wanted = tidyCode(location.hash.slice(1)) ?? "";
    if (room && room.joined?.code === wanted) return;
    const saved = wanted ? savedSeat(wanted) : null;
    if (saved) {
      enter(saved);
    } else {
      room?.close();
      room = null;
      code = wanted;
    }
  }

  follow();
  onDestroy(() => room?.close());
</script>

<svelte:window onhashchange={follow} />

{#if room}
  <RoomScreen {room} onHome={home} />
{:else if code}
  {#key code}
    <Invite {code} onEnter={enter} onHome={home} />
  {/key}
{:else}
  <Home onEnter={enter} />
{/if}

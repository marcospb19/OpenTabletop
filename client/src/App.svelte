<script lang="ts">
  // The page is either the home screen or a room, by the address: `#MIRU-KAFO`.
  import { onDestroy } from "svelte";
  import { Room } from "./lib/room.svelte";
  import { savedSeat, tidyCode } from "./lib/seats";
  import type { Joined } from "./lib/protocol";
  import Home from "./screens/Home.svelte";
  import RoomScreen from "./screens/RoomScreen.svelte";

  let room = $state<Room | null>(null);
  /** The room in the address, for the home screen to offer. */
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

  /** Goes where the address says: a room this browser sits in, or home with its code. */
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
{:else}
  {#key code}
    <Home {code} onEnter={enter} />
  {/key}
{/if}

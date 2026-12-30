<script lang="ts">
  // The 3D table, fed by the room's view.
  import { untrack } from "svelte";
  import type { Covered } from "../lib/camera";
  import type { Room } from "../lib/room.svelte";
  import { topChosen } from "../lib/tops.svelte";
  import { type Choice, TableScene } from "../three/scene";

  let {
    room,
    close = true,
    under = null,
    onChoice = () => {},
  }: {
    room: Room;
    /** Whether to look closely at the zone the player's seat has for it, or at the whole table. */
    close?: boolean;
    /** How many pixels of its edges are under panels that the camera keeps clear of, if any are. */
    under?: Covered | null;
    /** What's chosen on the table, and how to flip or throw it from outside. */
    onChoice?: (choice: Choice | null, act: () => void) => void;
  } = $props();

  let container: HTMLDivElement;
  let scene = $state.raw<TableScene | null>(null);
  const pack = $derived(room.manifest?.id);

  $effect(() => {
    if (!pack) return;
    const [manifest, assets] = untrack(() => [room.manifest!, room.assets] as const);
    const made = new TableScene(container, manifest, assets, {
      hints: (object) => room.hints(object),
      move: (object, to, turn) => room.act({ kind: "move", object, to, ...(turn === undefined ? {} : { turn }) }),
      shift: (objects, by) => room.act({ kind: "shift", objects, by }),
      flip: (object) => void room.act({ kind: "flip", object }),
      roll: (dice) => void room.act({ kind: "roll", dice }),
      chosen: (choice) => onChoice(choice, () => made.actOnChosen()),
    }, untrack(topChosen));
    scene = made;
    // Browser tests find the table here (see e2e/).
    if (import.meta.env.DEV) window.table = made;
    return () => {
      if (import.meta.env.DEV && window.table === made) delete window.table;
      onChoice(null, () => {});
      made.dispose();
      scene = null;
    };
  });

  $effect(() => scene?.lookClose(close));
  $effect(() => scene?.keepClear(under));
  $effect(() => scene?.cover(topChosen()));

  $effect(() => {
    const view = room.view;
    const seat = view?.seat ?? room.me?.seat ?? null;
    const canAct = room.stage === "playing" && !!view?.seat;
    scene?.setView(view?.objects ?? [], seat, view?.rolling ?? [], view?.poses ?? {}, canAct, view?.now ?? 0, room.rules);
  });
</script>

<div class="table" bind:this={container}></div>

<style>
  .table {
    position: absolute;
    inset: 0;
  }
</style>

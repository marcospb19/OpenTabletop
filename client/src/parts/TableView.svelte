<script lang="ts">
  // The 3D table, fed by the room's view.
  import { untrack } from "svelte";
  import type { Room } from "../lib/room.svelte";
  import { TableScene } from "../three/scene";

  let { room }: { room: Room } = $props();

  let container: HTMLDivElement;
  let scene = $state.raw<TableScene | null>(null);
  const pack = $derived(room.manifest?.id);

  $effect(() => {
    if (!pack) return;
    const manifest = untrack(() => room.manifest)!;
    const made = new TableScene(container, manifest, {
      hints: (object) => room.hints(object),
      move: (object, to) => room.act({ kind: "move", object, to }),
      flip: (object) => void room.act({ kind: "flip", object }),
      roll: (dice) => void room.act({ kind: "roll", dice }),
    });
    scene = made;
    return () => {
      made.dispose();
      scene = null;
    };
  });

  $effect(() => {
    const view = room.view;
    const seat = view?.seat ?? room.me?.seat ?? null;
    const canAct = room.stage === "playing" && !!view?.seat;
    scene?.setView(view?.objects ?? [], seat, view?.rolling ?? [], view?.poses ?? {}, canAct, view?.now ?? 0);
  });
</script>

<div class="table" bind:this={container}></div>

<style>
  .table {
    position: absolute;
    inset: 0;
  }
</style>

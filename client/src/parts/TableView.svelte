<script lang="ts">
  // The 3D table, fed by the room's view.
  import { untrack } from "svelte";
  import type { Covered } from "../lib/camera";
  import { nameSeats } from "../lib/names";
  import { laidBySeat, laidFor } from "../lib/protocol";
  import type { Room } from "../lib/room.svelte";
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
  // Who's playing, by seat. A reconnection empties the view for a moment, so the last ones
  // stay until others come, or another pack.
  let last: { pack: string; players: Readonly<Record<string, string>> } = { pack: "", players: {} };
  const players = $derived.by(() => {
    const { manifest, view } = room;
    if (!manifest) return {};
    const now = view?.players ?? {};
    if (Object.keys(now).length || last.pack !== manifest.id) last = { pack: manifest.id, players: now };
    return last.players;
  });
  // The seats the table is laid for, in a game where it depends on them: other seats, and
  // it's laid again.
  const seats = $derived(room.manifest && laidBySeat(room.manifest) ? Object.keys(players).sort().join(" ") : "");
  // The names written at the table's edges: it's laid again when one changes. As text,
  // so that an update with the same names doesn't.
  const names = $derived(JSON.stringify(nameSeats(room.manifest?.seats ?? [], players).map((s) => s.name)));

  $effect(() => {
    if (!pack) return;
    const taken = seats ? seats.split(" ") : null;
    const written = JSON.parse(names) as string[];
    const [manifest, assets] = untrack(() => {
      const named = { ...room.manifest!, seats: room.manifest!.seats.map((s, i) => ({ ...s, name: written[i] ?? s.name })) };
      return [taken ? laidFor(named, taken) : named, room.assets] as const;
    });
    const made = new TableScene(container, manifest, assets, {
      hints: (object) => room.hints(object),
      move: (object, to, turn) => room.act({ kind: "move", object, to, ...(turn === undefined ? {} : { turn }) }),
      shift: (objects, by) => room.act({ kind: "shift", objects, by }),
      flip: (object) => void room.act({ kind: "flip", object }),
      roll: (dice) => void room.act({ kind: "roll", dice }),
      chosen: (choice) => onChoice(choice, () => made.actOnChosen()),
    });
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

  $effect(() => {
    const view = room.view;
    const seat = view?.seat ?? room.me?.seat ?? null;
    const canAct = room.stage === "playing" && !!view?.seat;
    scene?.setView(view?.objects ?? [], seat, view?.rolling ?? [], view?.poses ?? {}, canAct, view?.now ?? 0, room.rules, room.stage === "playing" ? (view?.active ?? []) : []);
  });
</script>

<div class="table" bind:this={container}></div>

<style>
  .table {
    position: absolute;
    inset: 0;
  }
</style>

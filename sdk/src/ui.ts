// Declarative UI. Rules never push UI: the `ui` hook returns each seat's panels as a
// pure function of the table and the state, and the engine re-runs it after every
// change and sends each player only their own panels. A prompt ("choose a suit") is
// just a modal panel the hook returns while the state says a choice is pending.
//
// Button presses arrive as ButtonIntents. The engine rejects a press of any button
// that isn't currently shown, enabled, to that seat, so rules don't have to check.
//
// Packs never ship their own DOM or Svelte: the client renders these nodes.

export type Tone = "normal" | "muted" | "strong" | "good" | "bad";

export type UiNode =
  | { readonly kind: "text"; readonly text: string; readonly tone?: Tone }
  | { readonly kind: "button"; readonly id: string; readonly label: string; readonly disabled?: boolean; readonly primary?: boolean }
  | { readonly kind: "row"; readonly children: readonly UiNode[] }
  | {
      readonly kind: "table";
      readonly head?: readonly string[];
      readonly rows: readonly (readonly (string | number | UiNode)[])[];
    };

export interface Panel {
  /** Stable across updates, so the client can keep scroll position and animate changes. */
  readonly id: string;
  readonly title?: string;
  /** "modal" covers the table until the state that shows it changes. */
  readonly place: "left" | "right" | "bottom" | "modal";
  readonly body: readonly UiNode[];
}

export const text = (text: string, tone?: Tone): UiNode =>
  tone === undefined ? { kind: "text", text } : { kind: "text", text, tone };

export const button = (id: string, label: string, opts: { disabled?: boolean; primary?: boolean } = {}): UiNode => ({
  kind: "button",
  id,
  label,
  ...opts,
});

export const row = (...children: UiNode[]): UiNode => ({ kind: "row", children });

/** Every button in a list of panels; what the engine checks a press against. */
export function buttonsIn(panels: readonly Panel[]): { id: string; disabled: boolean }[] {
  const out: { id: string; disabled: boolean }[] = [];
  const walk = (node: UiNode | string | number) => {
    if (typeof node !== "object") return;
    if (node.kind === "button") out.push({ id: node.id, disabled: node.disabled ?? false });
    if (node.kind === "row") node.children.forEach(walk);
    if (node.kind === "table") node.rows.forEach((r) => r.forEach(walk));
  };
  panels.forEach((p) => p.body.forEach(walk));
  return out;
}

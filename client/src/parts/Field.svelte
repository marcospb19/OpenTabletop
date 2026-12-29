<script lang="ts">
  // A line to write something in for the game, maybe something to choose beside it,
  // and the button that sends it. What's written stays there until the game takes it.
  import { type Draft, askDrafts } from "../lib/drafts";
  import type { FieldChoice } from "../lib/protocol";

  let {
    id,
    label,
    send,
    max,
    example,
    choice,
    disabled = false,
    act,
  }: {
    id: string;
    label: string;
    /** What the button says. */
    send: string;
    /** The most characters it takes. */
    max: number;
    example?: string | undefined;
    choice?: FieldChoice | undefined;
    disabled?: boolean | undefined;
    /** Sends what's written and chosen. Whether the game took it. */
    act: (draft: Draft) => Promise<boolean>;
  } = $props();

  const input = $props.id();
  const drafts = askDrafts();
  const draft = $derived<Draft>(drafts()[id] ?? { text: "" });
  const change = (part: Partial<Draft>) => (drafts()[id] = { ...draft, ...part });
  let sending = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (sending || !draft.text.trim()) return;
    sending = true;
    if (await act({ ...draft })) delete drafts()[id];
    sending = false;
  }
</script>

<form class="field" onsubmit={submit}>
  <label for={input}>{label}</label>
  <div class="line">
    <input
      class="input"
      id={input}
      bind:value={() => draft.text, (text) => change({ text })}
      maxlength={max}
      placeholder={example}
      {disabled}
      enterkeyhint="send"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
    />
    {#if choice}
      <!-- Sent without one, the browser asks for it. -->
      <select
        class="input"
        aria-label={choice.label}
        title={choice.label}
        required
        {disabled}
        bind:value={() => draft.choice ?? "", (choice) => change({ choice })}
      >
        <option value="" disabled>–</option>
        {#each choice.from as each (each)}<option>{each}</option>{/each}
      </select>
    {/if}
    <button class="btn primary" disabled={disabled || sending || !draft.text.trim()}>{send}</button>
  </div>
</form>

<style>
  .line {
    display: flex;
    gap: 0.5rem;
  }
  input {
    flex: 1;
    min-width: 0;
  }
  /* As large as the line's own: an iPhone zooms in on anything smaller. */
  select.input {
    flex: none;
    width: auto;
    min-height: 46px;
    font-size: 1rem;
  }
  .btn {
    flex: none;
    min-height: 46px;
  }
</style>

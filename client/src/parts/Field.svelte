<script lang="ts">
  // A line to write something in for the game, and the button that sends it. What's
  // written stays there until the game takes it.
  let {
    label,
    send,
    max,
    example,
    disabled = false,
    act,
  }: {
    label: string;
    /** What the button says. */
    send: string;
    /** The most characters it takes. */
    max: number;
    example?: string | undefined;
    disabled?: boolean | undefined;
    /** Sends what's written. Whether the game took it. */
    act: (text: string) => Promise<boolean>;
  } = $props();

  let text = $state("");
  let sending = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (sending || !text.trim()) return;
    sending = true;
    if (await act(text)) text = "";
    sending = false;
  }
</script>

<form onsubmit={submit}>
  <label class="field">
    {label}
    <input class="input" bind:value={text} maxlength={max} placeholder={example} {disabled} enterkeyhint="send" autocomplete="off" autocapitalize="off" spellcheck="false" />
  </label>
  <button class="btn primary" disabled={disabled || sending || !text.trim()}>{send}</button>
</form>

<style>
  form {
    display: flex;
    align-items: end;
    gap: 0.5rem;
  }
  .field {
    flex: 1;
    min-width: 0;
  }
  .btn {
    flex: none;
    min-height: 46px;
  }
</style>

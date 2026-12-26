<script lang="ts">
  let { handle }: { handle: string } = $props()
  let dialog: HTMLDialogElement

  export function show() {
    dialog.showModal()
    dialog.scrollTop = 0
  }

  export function close() {
    dialog.close()
  }
</script>

<dialog id="details" bind:this={dialog} aria-labelledby="details-title">
  <div class="dialog-head">
    <h2 id="details-title">How it works</h2>
    <form method="dialog">
      <button aria-label="Close" class="close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12 M18 6 6 18" /></svg>
      </button>
    </form>
  </div>
  <div id="guide">
    <h3>Connect your account</h3>
    <p>Use the same Bluesky or AT Protocol account here, on your iPhone and with your agent. Each signs in separately to the same personal Space.</p>
    <h3>Leave a question for later</h3>
    <p>Ask your agent to save a question for your next walk. Open LM Space on your iPhone and choose a topic.</p>
    <h3>Talk it through</h3>
    <p>Record on iPhone, or type or dictate here. Use the arrows to change questions. Drafts stay on this device. Choose <strong>Finish walk</strong> to share your answers with your agent. If you’re offline, they’ll sync when you reconnect.</p>
    <details>
      <summary>Set up your Mac</summary>
      <p>In the Latent Memory checkout, run these commands and register the MCP server with your agent.</p>
      <pre id="setup">{`./lm login ${handle || 'your.handle'}\n./lm mcp-config`}</pre>
      <p>Already using local Executor 1.6.12? Run <code>./lm executor</code> after sign-in.</p>
    </details>
  </div>
</dialog>

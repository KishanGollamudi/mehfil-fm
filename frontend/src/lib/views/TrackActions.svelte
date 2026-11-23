<script>
  let { track, onAlbum, onArtist } = $props();
  let open = $state(false);

  function choose(event, action) {
    event.stopPropagation();
    open = false;
    action(track);
  }
</script>

<div class="track-actions">
  <button
    class="menu-trigger"
    type="button"
    aria-label={`More options for ${track.title}`}
    aria-haspopup="menu"
    aria-expanded={open}
    onclick={(event) => { event.stopPropagation(); open = !open; }}
  >…</button>
  {#if open}
    <div class="menu" role="menu">
      {#if track.albumId || track.album}
        <button type="button" role="menuitem" onclick={(event) => choose(event, onAlbum)}>View Album</button>
      {/if}
      {#if track.artistId}
        <button type="button" role="menuitem" onclick={(event) => choose(event, onArtist)}>View Artist</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .track-actions { position: relative; flex: 0 0 auto; }
  .menu-trigger {
    display: grid;
    width: 32px;
    height: 32px;
    place-items: center;
    border-radius: 50%;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    font-size: 20px;
    opacity: 0.65;
    transition: opacity 130ms ease, color 130ms ease, background 130ms ease;
  }
  .track-actions:hover .menu-trigger,
  .track-actions:focus-within .menu-trigger,
  .menu-trigger[aria-expanded="true"] { opacity: 1; }
  .menu-trigger:hover { background: #ffffff12; color: var(--text); }
  .menu {
    position: absolute;
    z-index: 20;
    top: calc(100% + 4px);
    right: 0;
    display: flex;
    min-width: 130px;
    flex-direction: column;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-3);
    box-shadow: 0 8px 24px #0008;
  }
  .menu button {
    padding: 8px 10px;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    cursor: pointer;
    text-align: left;
    white-space: nowrap;
  }
  .menu button:hover { background: #ffffff12; }
</style>

<script lang="ts">
  // The mark: a card leaning on another, and a die in front of them.
  let { size = 40 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
  <g transform="rotate(-14 20 24)">
    <rect x="7" y="7" width="22" height="31" rx="3.5" fill="#fbf6ea" stroke="#1f1b16" stroke-opacity=".25" />
    <rect x="9.5" y="9.5" width="17" height="26" rx="2" fill="none" stroke="#c8373b" stroke-width="1.2" />
  </g>
  <g transform="rotate(10 28 22)">
    <rect x="17" y="6" width="22" height="31" rx="3.5" fill="#fbf6ea" stroke="#1f1b16" stroke-opacity=".3" />
    <path d="M28 13.5l5 7.5-5 7.5-5-7.5z" fill="#c8373b" />
  </g>
  <g transform="rotate(-8 35 36)">
    <rect x="27" y="27" width="16" height="16" rx="3.5" fill="#e3ad3f" stroke="#7a5512" stroke-width="1" />
    <circle cx="31.5" cy="31.5" r="1.6" fill="#2b1d05" />
    <circle cx="35" cy="35" r="1.6" fill="#2b1d05" />
    <circle cx="38.5" cy="38.5" r="1.6" fill="#2b1d05" />
  </g>
</svg>

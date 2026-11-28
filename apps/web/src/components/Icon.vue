<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 20 });
const paths: Record<string, string> = {
  calculator: 'M5 3h14v18H5V3m3 4h8v3H8V7m0 7h1m3 0h1m3 0h1m-9 3h1m3 0h1m3 0h1',
  home: 'm3 10 9-7 9 7v10H3V10m6 10v-7h6v7',
  box: 'm3 7 9-4 9 4-9 4-9-4m0 0v10l9 4 9-4V7m-9 4v10M7 5l10 4',
  draft: 'M14 3H5v18h14V8l-5-5v5h5M8 12h8M8 16h6',
  send: 'm3 3 18 9-18 9 3-9-3-9m3 9h15',
  store: 'M3 10v11h18V10M2 10l2-7h16l2 7H2m6 11v-7h8v7',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 4l3 1 2-3h6l2 3 3-1 2 5-2 3 2 3-2 5-3-1-2 3H9l-2-3-3 1-2-5 2-3-2-3 2-5',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  check: 'm5 12 4 4L19 6',
  refresh: 'M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 2M18 18A8 8 0 0 1 5 16',
  link: 'm10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 0 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0',
  search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6',
  down: 'm6 9 6 6 6-6',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4v5l3 2',
  shield: 'm12 2 8 3v7c0 5-8 10-8 10S4 17 4 12V5l8-3m-4 10 3 3 5-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6',
  image: 'M3 3h18v18H3V3m0 14 6-6 5 5 3-3 4 4M15 7h.01',
  close: 'm6 6 12 12M6 18 18 6',
  external: 'M13 3h8v8m0-8-11 11M9 3H3v18h18v-6',
  alert: 'm12 3 10 18H2L12 3m0 5v6m0 3h.01',
  menu: 'M4 6h16M4 12h16M4 18h16',
};
</script>
<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="paths[name] || paths.box" />
  </svg>
</template>

<script setup lang="ts">
defineProps<{ count: number }>()
</script>

<template>
  <span
    v-if="count > 0"
    dir="ltr"
    class="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-(--tp-panel) bg-error px-1 text-[11px] font-bold leading-none text-white tabular-nums"
  >{{ count > 99 ? '99+' : count }}</span>
</template>

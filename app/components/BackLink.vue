<script setup lang="ts">
defineProps<{ to: string; label: string; replace?: boolean }>()
</script>

<template>
  <NuxtLink :to="to" :replace="replace"
    class="back-link tp-press inline-flex min-h-11 w-fit shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-semibold">
    <UIcon name="i-lucide-arrow-left" class="size-5 rtl:rotate-180" />
    {{ label }}
  </NuxtLink>
</template>

<style scoped>
.back-link {
  background: color-mix(in srgb, var(--tp-accent) 12%, var(--tp-panel));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tp-accent) 32%, transparent);
}
.back-link:hover, .back-link:focus-visible {
  background: color-mix(in srgb, var(--tp-accent) 21%, var(--tp-panel));
}
</style>

<script setup lang="ts">
defineProps<{ label?: string }>()
const { t } = useI18n()
</script>

<template>
  <div class="flex items-center justify-center" role="status">
    <span class="sr-only">{{ label || t('common.loading') }}</span>
    <span class="tp-loading" aria-hidden="true"><i></i><i></i><i></i></span>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()
usePageTitle(() => t('chats.title'))
</script>

<template>
  <div class="flex flex-1 min-h-0 flex-col">
    <div class="flex flex-1 min-h-0 flex-col lg:hidden">
      <ChatList focus-search />
    </div>
    <div class="hidden lg:flex flex-1 min-h-0 items-center justify-center p-8">
      <div class="flex max-w-sm flex-col items-center gap-3 text-center text-muted">
        <span class="grid size-14 place-items-center rounded-xl border border-(--tp-border) bg-(--tp-panel)">
          <UIcon name="i-lucide-message-square" class="size-6 text-(--tp-accent)" />
        </span>
        <p class="text-sm">{{ t('chats.selectConversation') }}</p>
      </div>
    </div>
  </div>
</template>

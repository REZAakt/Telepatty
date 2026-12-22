<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{
  items: { to: string; icon: string; label: string }[]
  counts: Record<string, number>
  active: number
  preview: number | null
  rtl: boolean
  effects?: boolean
}>()
const emit = defineEmits<{ select: [path: string] }>()
const dragged = ref<number | null>(null)
const position = computed(() => dragged.value ?? props.preview ?? props.active)
const selected = computed(() => Math.round(position.value))
const offset = computed(() => (props.rtl ? props.items.length - 1 - position.value : position.value) * 100)
let pointer: { id: number; start: number; left: number; width: number } | undefined
let blockClick = false

function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return
  blockClick = false
  const track = event.currentTarget as HTMLElement
  const { left, width } = track.getBoundingClientRect()
  pointer = { id: event.pointerId, start: event.clientX, left, width }
}

function move(event: PointerEvent) {
  if (!pointer || pointer.id !== event.pointerId) return
  if (dragged.value === null) {
    if (Math.abs(event.clientX - pointer.start) < 6) return
    const track = event.currentTarget as HTMLElement
    track.setPointerCapture(event.pointerId)
    blockClick = true
  }
  const fraction = (event.clientX - pointer.left) / pointer.width
  const index = (props.rtl ? 1 - fraction : fraction) * props.items.length - 0.5
  dragged.value = Math.max(0, Math.min(props.items.length - 1, index))
}

function finish(event: PointerEvent) {
  if (event.pointerId !== pointer?.id) return
  const item = props.items[selected.value]
  const commit = event.type === 'pointerup' && dragged.value !== null
  pointer = undefined
  dragged.value = null
  if (commit && item) emit('select', item.to)
}

function suppressDragClick(event: MouseEvent) {
  if (!blockClick || !event.detail) return
  event.preventDefault()
  event.stopPropagation()
  blockClick = false
}
</script>

<template>
  <nav class="md:hidden shrink-0 tp-mobile-nav-shell" :aria-label="$t('nav.primary')">
    <div class="tp-mobile-nav">
      <div
        class="track"
        :class="{ tracking: dragged !== null || preview !== null }"
        :style="{ '--tabs': items.length }"
        @pointerdown="start"
        @pointermove="move"
        @pointerup="finish"
        @pointercancel="finish"
        @lostpointercapture.self="finish"
        @click.capture="suppressDragClick"
        @dragstart.prevent
      >
        <LazyCanvasuiRipple v-if="effects" />
        <span v-if="position >= 0" class="indicator" aria-hidden="true" :style="{ transform: 'translateX(' + offset + '%)' }" />
        <NuxtLink
          v-for="(item, index) in items"
          :key="item.to"
          :to="item.to"
          :aria-current="index === active ? 'page' : undefined"
          :class="{ selected: index === selected }"
          class="tab"
          draggable="false"
        >
          <span class="icon" data-wave="icon">
            <UIcon :name="item.icon" class="size-5" />
            <NavBadge :count="counts[item.to] || 0" class="absolute -top-1 -end-2" />
          </span>
          <span data-wave="label">{{ $t(item.label) }}</span>
        </NuxtLink>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.tp-mobile-nav-shell.over-chats {
  position: absolute;
  inset: auto 0 0;
  z-index: 20;
  pointer-events: none;
}
.tp-mobile-nav-shell {
  padding: .35rem max(.625rem, env(safe-area-inset-right)) max(.5rem, env(safe-area-inset-bottom)) max(.625rem, env(safe-area-inset-left));
}
.tp-mobile-nav {
  padding: .25rem;
  border: 1px solid color-mix(in srgb, var(--tp-accent) 9%, transparent);
  border-radius: 2rem;
  pointer-events: auto;
  background: color-mix(in srgb, var(--tp-panel) 58%, transparent);
  -webkit-backdrop-filter: blur(5px) saturate(140%);
  backdrop-filter: blur(5px) saturate(140%);
  box-shadow: inset 0 1px 1px rgb(255 255 255 / 9%), 0 .4rem 1.2rem -.6rem rgb(0 0 0 / 14%);
}
.track {
  border-radius: 2rem;
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--tabs), minmax(0, 1fr));
  touch-action: pan-y pinch-zoom;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}
.indicator {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(100% / var(--tabs));
  pointer-events: none;
  transition: transform 400ms var(--tp-spring);
}
.indicator::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 2rem;
  border: 1px solid color-mix(in srgb, var(--tp-accent) 12%, transparent);
  background: linear-gradient(165deg, color-mix(in srgb, var(--tp-accent) 16%, transparent), color-mix(in srgb, var(--tp-accent) 7%, transparent));
  box-shadow: inset 0 1px 1px rgb(255 255 255 / 18%), 0 2px 6px rgb(0 0 0 / 8%);
  transition: transform 360ms var(--tp-spring);
}
.tracking .indicator { transition: none; }
.tab {
  position: relative;
  display: flex;
  min-height: 3.125rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: .15rem;
  border-radius: 2rem;
  color: var(--ui-text-muted);
  font-size: clamp(.625rem, 3.1vw, .75rem);
  font-weight: 600;
  line-height: 1.3;
  transition: color 140ms ease;
}
.selected { color: color-mix(in srgb, var(--tp-accent) 48%, var(--ui-text)); }
.icon {
  position: relative;
  display: grid;
  height: 1.6rem;
  place-items: center;
  transition: transform 340ms var(--tp-spring);
}
@media (prefers-reduced-motion: no-preference) {
  :where(html:not(.tp-reduced-motion)) .tracking .indicator::before { transform: scale(1.09, .96); }
  :where(html:not(.tp-reduced-motion)) .selected .icon { transform: translateY(-1px) scale(1.09); }
  :where(html:not(.tp-reduced-motion)) .tab:active .icon { transform: scale(.86, .93); transition-duration: 80ms; }
}
</style>

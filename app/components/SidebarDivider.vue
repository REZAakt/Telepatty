<script setup lang="ts">
const props = defineProps<{
  value: number
  min: number
  max: number
  rtl: boolean
  label: string
  controls: string
}>()
const emit = defineEmits<{ resize: [width: number]; dragging: [active: boolean] }>()
const { t } = useI18n()
let drag: { pointer: number; x: number; width: number } | undefined

function start(event: PointerEvent) {
  if (event.button !== 0 || drag) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  drag = { pointer: event.pointerId, x: event.clientX, width: props.value }
  emit('dragging', true)
}

function resize(width: number) {
  emit('resize', Math.min(props.max, Math.max(props.min, Math.round(width))))
}

function move(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId) return
  resize(drag.width + (event.clientX - drag.x) * (props.rtl ? -1 : 1))
}

function stop(event?: PointerEvent) {
  if (!drag || (event && event.pointerId !== drag.pointer)) return
  drag = undefined
  emit('dragging', false)
}
onBeforeUnmount(() => stop())
</script>

<template>
  <div class="divider" tabindex="0" role="separator" aria-orientation="vertical"
    :aria-label="label" :title="t('common.resize')" :aria-controls="controls"
    :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="value"
    @pointerdown.prevent="start" @pointermove="move" @pointerup="stop"
    @pointercancel="stop" @lostpointercapture="stop"
    @keydown.left.prevent="resize(value + (rtl ? 16 : -16))"
    @keydown.right.prevent="resize(value + (rtl ? -16 : 16))"
    @keydown.home.prevent="resize(min)" @keydown.end.prevent="resize(max)"
  />
</template>

<style scoped>
.divider {
  position:absolute; inset-block:0; inset-inline-end:-7px; width:14px; z-index:12;
  cursor:col-resize; touch-action:none; display:grid; place-items:center;
}
.divider::after {
  content:""; width:4px; height:48px; border-radius:4px;
  background:color-mix(in srgb,var(--tp-accent) 45%,var(--tp-border));
}
.divider:is(:hover,:focus-visible,:active)::after {
  background:var(--tp-accent); box-shadow:0 0 10px color-mix(in srgb,var(--tp-accent) 40%,transparent);
}
</style>

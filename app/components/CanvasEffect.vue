<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import type { VisualEffect } from '~~/core/theme'

const props = defineProps<{ name: Exclude<VisualEffect, 'ripple' | 'particleScroll'>; rising?: boolean }>()
const quality = useEffectQuality()
const output = ref<HTMLCanvasElement>()
const source = ref<HTMLCanvasElement>()
const fallback = ref(true)
let instance: { destroy(): void } | null = null

function paint(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
  const { width, height } = canvas
  context.fillStyle = getComputedStyle(canvas).color
  context.fillRect(0, 0, width, height)
  const folds = context.createLinearGradient(0, height, width, 0)
  for (let fold = 0; fold < 5; fold++) {
    folds.addColorStop((fold + .08) / 5, '#0007')
    folds.addColorStop((fold + .41) / 5, '#0003')
    folds.addColorStop((fold + .76) / 5, '#0000')
  }
  context.fillStyle = folds
  context.fillRect(0, 0, width, height)
}

async function mountEffect(signal: AbortSignal) {
  const canvas = output.value
  const texture = source.value
  const host = canvas?.parentElement
  if (!canvas || !texture || !host) return
  const elements = { canvas, content: host, output: canvas, source: texture, paint }
  canvas.addEventListener('webglcontextlost', () => {
    instance?.destroy()
    instance = null
    fallback.value = true
  }, { signal, once: true })
  if (typeof WebGL2RenderingContext === 'undefined') {
    fallback.value = true
    return
  }
  switch (props.name) {
    case 'liquidObject': {
      const { createLiquidObject } = await import('../lib/canvasui/liquid-object.js')
      if (signal.aborted) return
      instance = createLiquidObject(elements, {
        distortion: .75, aberration: .2, cursorForce: .72, splash: .48,
        ambient: .55, grain: .08, iridescence: .58, floatIntensity: 1.4,
        rotationIntensity: .95, floatSpeed: 1.45, orbit: false, zoom: false,
        autoRotate: false, scale: 3.1, tint: '#55cece', yOffset: 0,
      })
      break
    }
    case 'blaze': {
      const { createBlaze } = await import('../lib/canvasui/blaze.js')
      if (signal.aborted) return
      instance = createBlaze({ output: canvas }, props.rising ? {
        flames: true, height: 1, intensity: 1, glow: .85, smoke: .3, sparks: 1, speed: 1.45, scale: .45,
      } : {
        height: .72, intensity: .65, smoke: .12, glow: .4, sparks: .45, speed: .65,
      })
      break
    }
    case 'cloth': {
      const { createCloth } = await import('../lib/canvasui/cloth.js')
      if (signal.aborted) return
      instance = createCloth(elements, {
        pin: 'top', wind: 1.15, cornerRadius: 7, perspective: 2800, brush: .9, drag: false, weave: .8, speed: 1.25, shadow: 0,
      })
      break
    }
    case 'droplets': {
      const { createDroplets } = await import('../lib/canvasui/droplets.js')
      if (signal.aborted) return
      instance = createDroplets({ ...elements, content: host.parentElement ?? host }, {
        intensity: .42, speed: .55, staticDrops: .1, interactionStrength: .45, scale: .52,
      })
      break
    }
    case 'flameWrap': {
      const { createFlameWrap } = await import('../lib/canvasui/flame-wrap.js')
      if (signal.aborted) return
      instance = createFlameWrap(elements, {
        color: [.15, .74, 1], radius: parseFloat(getComputedStyle(host).borderTopLeftRadius) || 20,
        height: 44, spread: 8, intensity: .78, speed: .48, smoke: .28, rim: 1.5, melt: 1.5,
      })
      break
    }
  }
  fallback.value = !instance
}

onMounted(() => {
  watch(quality, (level, _, cleanup) => {
    if (level !== 'full') return
    const controller = new AbortController()
    void mountEffect(controller.signal).catch(() => {
      if (!controller.signal.aborted) fallback.value = true
    })
    cleanup(() => {
      controller.abort()
      instance?.destroy()
      instance = null
      fallback.value = true
    })
  }, { immediate: true, flush: 'post' })
})
</script>

<template>
  <div aria-hidden="true" class="tp-effect" :class="[name, { fallback, rising }]">
    <template v-if="quality === 'full'">
      <canvas ref="source" class="texture" />
      <canvas ref="output" />
    </template>
  </div>
</template>

<style scoped>
.tp-effect {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  border-radius: inherit;
}
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.texture { visibility: hidden; }
.liquidObject { position: relative; flex: none; height: 6rem; }
.liquidObject canvas { pointer-events: auto; animation: float-bubble 4.5s ease-in-out infinite; }
.cloth { color: color-mix(in srgb, var(--tp-accent) 46%, black); }
.cloth:not(.fallback) { overflow: clip; overflow-clip-margin: 11px; }
.droplets { opacity: .55; }
.flameWrap { overflow: visible; z-index: -1; }
.flameWrap canvas:not(.texture) {
  inset: -106px -40px -40px;
  width: calc(100% + 80px);
  height: calc(100% + 146px);
}
.flameWrap.fallback::after {
  inset: -1px;
  border-radius: inherit;
  border: 1px solid #5ce2ff;
  box-shadow: 0 -3px 17px #24bfff99, 0 0 7px #46edfe80;
  animation: breathe 1.8s ease-in-out infinite alternate;
}
@keyframes breathe {
  to { box-shadow: 0 -7px 26px #3c99ffcc, 0 0 12px #46edfeb0; }
}
.blaze {
  top: 100%;
  bottom: auto;
  height: 3rem;
  opacity: .68;
  transform: scaleY(-1);
  mask-image: linear-gradient(to right, black var(--read), #000b calc(var(--read) + 12%));
}
.blaze:dir(rtl) { mask-image: linear-gradient(to left, black var(--read), #000b calc(var(--read) + 12%)); }
.blaze.rising {
  top: auto;
  bottom: 0;
  height: 100%;
  transform: none;
  opacity: 1;
  border-radius: 0;
  mask-image: linear-gradient(to top, black 5%, #0008 32%, #0006 55%, transparent);
}
.fallback canvas { visibility: hidden; }
.cloth.fallback::before, .blaze.fallback::before {
  content: '';
  position: absolute;
  inset: 0;
}
.cloth.fallback::before {
  clip-path: ellipse(125% 94% at 60% 0);
  background: repeating-linear-gradient(115deg, #0007, transparent 12%, #0007 22%), currentColor;
  animation: flutter 4s ease-in-out infinite alternate;
}
.blaze.fallback::before {
  background:
    radial-gradient(ellipse at bottom, #fff3a3 3%, #ff6a1377 25%, transparent 62%) 0 100% / 53px 88% repeat-x,
    radial-gradient(ellipse at bottom, #ffba27, #ff4d1155 33%, transparent 72%) 0 100% / 79px 64% repeat-x;
  transform-origin: bottom;
  animation: flicker 2s ease-in-out infinite alternate;
  opacity: .55;
}
.fallback::after {
  content: '';
  position: absolute;
  inset: 0;
}
.liquidObject.fallback::after {
  width: 3.6rem; height: 3rem; margin: auto;
  border-radius: 48% 48% 48% 12%;
  background: radial-gradient(circle at 35% 22%, white, var(--tp-accent) 28%, transparent 90%);
  animation: float-bubble 4.5s ease-in-out infinite;
}
.droplets.fallback::after {
  background: radial-gradient(circle at center, transparent 3px, #72dcff66 4px, transparent 5px) 0 0 / 61px 83px;
  animation: rain 8s linear infinite;
}
@keyframes float-bubble {
  0%, 100% { transform: translateY(4px) rotate(-3deg); }
  50% { transform: translateY(-5px) rotate(3deg) scale(1.03, .97); }
}
@keyframes flutter {
  from { transform: scale(1.17, 1.08) translateX(-4%) skewX(-4deg); }
  to { transform: scale(1.18, 1.12) translateX(4%) skewX(5deg); }
}
@keyframes flicker {
  0% { transform: scaleY(.72); }
  50% { transform: scaleY(.96); }
  100% { transform: scaleY(.62); background-position: 26px bottom, -35px bottom; }
}
@keyframes rain { to { background-position: 0 83px; } }
</style>

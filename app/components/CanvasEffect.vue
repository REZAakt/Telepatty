<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { VisualEffect } from '~~/core/theme'

const props = defineProps<{ name: Exclude<VisualEffect, 'ripple' | 'particleScroll'> }>()
const output = ref<HTMLCanvasElement>()
const source = ref<HTMLCanvasElement>()
const fallback = ref(true)
let disposed = false
let instance: { destroy(): void } | null = null
let controller: AbortController | undefined

function paint(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
  const { width, height } = canvas
  const gradient = context.createLinearGradient(0, 0, width, 0)
  gradient.addColorStop(0, '#126e83')
  gradient.addColorStop(.28, '#38d4ca')
  gradient.addColorStop(.6, '#3774ce')
  gradient.addColorStop(1, '#6746be')
  context.fillStyle = gradient
  context.fillRect(0, 0, width, height)
  const folds = context.createLinearGradient(0, height, width, 0)
  for (let fold = 0; fold < 5; fold++) {
    folds.addColorStop((fold + .08) / 5, '#000d3966')
    folds.addColorStop((fold + .41) / 5, '#04183c11')
    folds.addColorStop((fold + .76) / 5, '#ddffff66')
  }
  context.fillStyle = folds
  context.fillRect(0, 0, width, height)
}

async function mountEffect() {
  const canvas = output.value
  const texture = source.value
  const host = canvas?.parentElement
  if (!canvas || !texture || !host) return
  const elements = { canvas, content: host, output: canvas, source: texture, paint }
  controller = new AbortController()
  const signal = controller.signal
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
      if (disposed) return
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
      if (disposed) return
      instance = createBlaze({ output: canvas }, {
        height: .95, intensity: 1, smoke: .2, glow: .9, sparks: .94, sparkSize: 1.3, scale: .62, speed: 1,
      })
      break
    }
    case 'cloth': {
      const { createCloth } = await import('../lib/canvasui/cloth.js')
      if (disposed) return
      instance = createCloth(elements, {
        pin: 'top', wind: 1.25, brush: .9, drag: false, weave: .8, speed: 1.25, shadow: .15,
      })
      break
    }
    case 'droplets': {
      const { createDroplets } = await import('../lib/canvasui/droplets.js')
      if (disposed) return
      instance = createDroplets({ ...elements, content: host.parentElement ?? host }, {
        intensity: .42, speed: .55, staticDrops: .1, interactionStrength: .45, scale: .52,
      })
      break
    }
    case 'flameWrap': {
      const { createFlameWrap } = await import('../lib/canvasui/flame-wrap.js')
      if (disposed) return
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
  void mountEffect().catch(() => { fallback.value = true })
})
onBeforeUnmount(() => {
  disposed = true
  controller?.abort()
  instance?.destroy()
})
</script>

<template>
  <div aria-hidden="true" class="tp-effect" :class="[name, { fallback }]">
    <canvas ref="source" class="texture" />
    <canvas ref="output" />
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
.cloth { opacity: .85; }
.cloth canvas:not(.texture) { animation: flutter 5s ease-in-out infinite alternate; }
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
  height: 3.75rem;
  transform: scaleY(-1);
  mask-image: linear-gradient(to right, black var(--read), #000b calc(var(--read) + 12%));
}
.blaze:dir(rtl) { mask-image: linear-gradient(to left, black var(--read), #000b calc(var(--read) + 12%)); }
.fallback canvas { visibility: hidden; }
.cloth::before, .blaze::before {
  content: '';
  position: absolute;
  inset: 0;
}
.cloth::before {
  inset: -20%;
  background: repeating-linear-gradient(115deg, #144565, #39c4cb 11%, #4163ba 20%, #144565 27%);
  animation: flutter 4s ease-in-out infinite alternate;
}
.blaze::before {
  background:
    radial-gradient(ellipse at bottom, #fff3a3 3%, #ff6a1377 25%, transparent 62%) 0 100% / 53px 88% repeat-x,
    radial-gradient(ellipse at bottom, #ffba27, #ff4d1155 33%, transparent 72%) 0 100% / 79px 64% repeat-x;
  transform-origin: bottom;
  animation: flicker 1.3s ease-in-out infinite alternate;
  opacity: .4;
}
.blaze.fallback::before { opacity: 1; }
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

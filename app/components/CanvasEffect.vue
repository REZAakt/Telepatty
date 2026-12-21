<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { VisualEffect } from '~~/core/theme'

const props = defineProps<{ name: Exclude<VisualEffect, 'ripple'>; target?: HTMLElement | null }>()
const output = ref<HTMLCanvasElement>()
const source = ref<HTMLCanvasElement>()
const fallback = ref(false)
let disposed = false
let instance: { destroy(): void } | null = null
let idle: ReturnType<typeof setTimeout> | undefined
let controller: AbortController | undefined

function paint(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
  const { width, height } = canvas
  const gradient = context.createLinearGradient(0, 0, width, 0)
  if (props.name === 'cloth') {
    gradient.addColorStop(0, '#0d9488')
    gradient.addColorStop(.45, '#38bdf8')
    gradient.addColorStop(1, '#6366f1')
  } else {
    gradient.addColorStop(0, '#5eead4')
    gradient.addColorStop(.16, '#60a5fa77')
    gradient.addColorStop(.36, 'transparent')
    gradient.addColorStop(.64, 'transparent')
    gradient.addColorStop(.84, '#5eead477')
    gradient.addColorStop(1, '#7dd3fc')
  }
  context.fillStyle = gradient
  context.fillRect(0, 0, width, height)
}

async function mountEffect() {
  const canvas = output.value
  const texture = source.value
  const host = canvas?.parentElement
  if (!canvas || !texture || !host) return
  const content = props.target ?? host
  const elements = { canvas, content, output: canvas, source: texture, paint }
  controller = new AbortController()
  const signal = controller.signal
  const pulse = () => {
    host.classList.add('moving')
    clearTimeout(idle)
    idle = setTimeout(() => host.classList.remove('moving'), 370)
  }
  if (props.name === 'particleScroll') content.addEventListener('scroll', pulse, { signal, passive: true })
  if (typeof WebGL2RenderingContext === 'undefined') {
    fallback.value = true
    return
  }
  switch (props.name) {
    case 'liquidObject': {
      const { createLiquidObject } = await import('../lib/canvasui/liquid-object.js')
      if (disposed) return
      instance = createLiquidObject(elements, {
        distortion: .55, aberration: .14, cursorForce: .35, splash: .22,
        ambient: .32, grain: .08, iridescence: .45, floatIntensity: .26,
        rotationIntensity: .12, floatSpeed: .6, orbit: false, zoom: false,
        autoRotate: false, scale: 2.8, tint: '#55cece', yOffset: 0,
      })
      break
    }
    case 'blaze': {
      const { createBlaze } = await import('../lib/canvasui/blaze.js')
      if (disposed) return
      instance = createBlaze({ output: canvas }, {
        height: .72, intensity: .65, smoke: .12, glow: .4, sparks: .45, speed: .65,
      })
      break
    }
    case 'cloth': {
      const { createCloth } = await import('../lib/canvasui/cloth.js')
      if (disposed) return
      instance = createCloth(elements, {
        pin: 'top', wind: .37, brush: .5, drag: false, weave: .55, speed: .7, shadow: .1,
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
    case 'particleScroll': {
      const { createParticleScroll } = await import('../lib/canvasui/particle-scroll.js')
      if (disposed) return
      instance = createParticleScroll(elements, {
        density: 5, size: 1.55, point: .75, band: 230, spread: 85, swirl: 24, fade: .72, settle: .5,
      })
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
  clearTimeout(idle)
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
.liquidObject canvas { pointer-events: auto; }
.cloth { opacity: .4; }
.droplets { opacity: .55; }
.particleScroll { opacity: 0; transition: opacity .32s; }
.particleScroll.moving { opacity: .7; transition-duration: 80ms; }
.blaze { top: auto; height: 4rem; opacity: .68; }
.fallback canvas { display: none; }
.fallback::after {
  content: '';
  position: absolute;
  inset: 0;
  animation: shimmer 4s ease-in-out infinite alternate;
}
.liquidObject.fallback::after {
  width: 3.6rem; height: 3rem; margin: auto;
  border-radius: 48% 48% 48% 12%;
  background: radial-gradient(circle at 35% 22%, white, var(--tp-accent) 28%, transparent 90%);
}
.cloth.fallback::after {
  background: repeating-linear-gradient(115deg, transparent, var(--tp-accent) 15%, transparent 35%);
  inset: -30%;
}
.blaze.fallback::after {
  background: radial-gradient(ellipse at bottom, #ffd472, #fc682c88 28%, transparent 69%);
}
.droplets.fallback::after, .particleScroll.fallback::after {
  background: radial-gradient(circle at center, transparent 3px, #72dcff66 4px, transparent 5px) 0 0 / 61px 83px;
  animation: rain 8s linear infinite;
}
.particleScroll.fallback::after {
  background: radial-gradient(circle, #7dd3fc 1px, transparent 2px) 0 0 / 17px 23px;
  mask-image: linear-gradient(90deg, black, transparent 25% 75%, black);
  animation-duration: .7s;
  animation-play-state: paused;
}
.particleScroll.moving::after { animation-play-state: running; }
@keyframes shimmer { to { transform: translateX(5%) skewX(-6deg) scaleY(.88); } }
@keyframes rain { to { background-position: 0 83px; } }
</style>

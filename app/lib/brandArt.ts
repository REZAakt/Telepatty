import type { Occasion } from '~~/core/occasion'

type Brush = CanvasRenderingContext2D
type Edge = { x: number; width: number; bottom: number; top: (u: number) => number }
const tau = Math.PI * 2
const { sin, cos } = Math

// Sample only the word, once per layout change. Keep Persian letters joined and
// let each flame or shoot start at the ink, including the dots over the letters.
function wordEdge(word: HTMLElement, bounds: DOMRect): Edge {
  const box = word.getBoundingClientRect()
  const baseline = word.querySelector('i')!.getBoundingClientRect().top - bounds.top
  const style = getComputedStyle(word)
  const mask = document.createElement('canvas')
  mask.width = Math.ceil(box.width)
  mask.height = Math.ceil(bounds.height)
  const ctx = mask.getContext('2d')!
  ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
  ctx.direction = style.direction === 'rtl' ? 'rtl' : 'ltr'
  ctx.textAlign = 'left'
  ctx.fillText(word.textContent ?? '', 0, baseline)
  const fallback = baseline - parseFloat(style.fontSize) * .46
  const heights = new Array<number>(mask.width).fill(fallback)
  try {
    const pixels = ctx.getImageData(0, 0, mask.width, mask.height).data
    for (let x = 0; x < mask.width; x++) {
      for (let y = Math.floor(box.top - bounds.top); y < baseline; y++) {
        if (pixels[(y * mask.width + x) * 4 + 3]! > 85) {
          heights[x] = y
          break
        }
      }
    }
  } catch { /* Canvas readback can be blocked by privacy settings. */ }
  return {
    x: box.left - bounds.left, width: box.width, bottom: box.bottom - bounds.top - 2,
    top: u => heights[Math.floor(u * box.width)] ?? fallback,
  }
}

function dot(c: Brush, x: number, y: number, radius: number, color: string | CanvasGradient) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, radius, 0, tau)
  c.fill()
}

function halo(c: Brush, x: number, y: number, radius: number, color: string) {
  const light = c.createRadialGradient(x, y, 0, x, y, radius)
  light.addColorStop(0, color)
  light.addColorStop(1, 'transparent')
  dot(c, x, y, radius, light)
}

function fire(c: Brush, edge: Edge, t: number, logo: boolean) {
  const count = Math.ceil(edge.width / (logo ? 5 : 4))
  const step = edge.width / count
  for (let i = 0; i < count; i++) {
    const u = (i + .5) / count
    const x = edge.x + edge.width * u
    const y = edge.top(u) + 2
    const phase = i * 2.4 + (logo ? 1 : 0)
    const pulse = .68 + .18 * sin(5 * t + phase) + .13 * sin(9 * t - phase)
    const h = Math.min(logo ? 13 : 23, y - 1) * pulse
    const bend = 2.3 * sin(t * 4 + i) + 1.5 * cos(t * 7 - phase)
    halo(c, x, y - h * .33, h * .84, '#ff501480')
    // Separate hot core and cooler outer tongue. A moving inflection point
    // sends the bend up the flame instead of rocking the entire word.
    const flame = (height: number, r: number, tip: number, color: string) => {
      const sway = r * .72 * sin(6 * t + phase)
      c.beginPath()
      c.moveTo(x - r, y)
      c.bezierCurveTo(x - r * 1.6, y - height * .46, x + tip + sway - r, y - height * .44, x + tip, y - height)
      c.bezierCurveTo(x + tip - sway * .8, y - height * .61, x + r * 1.95 + sway, y - height * .41, x + r, y)
      c.quadraticCurveTo(x, y + 2, x - r, y)
      c.fillStyle = color
      c.fill()
    }
    flame(h, step * .73, bend, '#ff4812e6')
    flame(h * .74, step * .6, bend * .62, '#ff9611')
    flame(h * .41, step * .47, bend * .22, '#fff88e')
    const age = (t / tau * 4 + i * .618) % 1
    if (i % 2 === 0) {
      c.globalAlpha = sin(age * Math.PI)
      dot(c, x + 3 * sin(phase + age * 5), (y - h * .6) * (1 - age), .8 - age * .45, '#ffe782')
      c.globalAlpha = 1
    }
  }
}

function leaf(c: Brush, x: number, y: number, dx: number, dy: number, color: string) {
  c.beginPath()
  c.moveTo(x, y)
  c.quadraticCurveTo(x + dx * .5 + dy * .32, y + dy * .5 - dx * .32, x + dx, y + dy)
  c.quadraticCurveTo(x + dx * .5 - dy * .32, y + dy * .5 + dx * .32, x, y)
  c.fillStyle = color
  c.fill()
}

function spring(c: Brush, edge: Edge, t: number, logo: boolean) {
  const count = Math.ceil(edge.width)
  // Stagger the blades and gather them into a shallow arc under the lettering.
  const green = c.createLinearGradient(0, edge.bottom - 5, 0, edge.bottom + 5)
  green.addColorStop(0, '#aaff65')
  green.addColorStop(.55, '#4bd954')
  green.addColorStop(1, '#077248')
  for (let i = 0; i < count; i++) {
    const u = (i + .5) / count
    const x = edge.x + u * edge.width
    const h = 3 + 2.5 * (1 + sin(i * 2.3)) + 1.5 * sin(t * 2 + i * .2)
    const lean = 2 * cos(i * 4) + 2 * sin(t * 2 + i * .15) + 5 * (u - .5)
    const y = edge.bottom + 1 + 3 * sin(Math.PI * u)
    c.beginPath()
    c.moveTo(x - .8, y)
    c.quadraticCurveTo(x - .6, y - h * .6, x + lean, y - h)
    c.quadraticCurveTo(x + 1, y - h * .6, x + .8, y)
    c.fillStyle = i % 3 ? green : '#158453'
    c.fill()
  }
  const shoots = logo ? 2 : Math.max(3, Math.round(edge.width / 15))
  for (let i = 0; i < shoots; i++) {
    const u = (i + .5) / shoots
    const x = edge.x + edge.width * u
    const y = edge.top(u) + 1
    const phase = t - i * .52 - (logo ? 1.2 : 0)
    const growth = .5 - .5 * cos(phase)
    const h = Math.min(logo ? 9 : 15, y - 5) * (.27 + .73 * Math.min(1, growth * 2))
    const dx = 2.6 * sin(phase * 2) + (i % 2 ? 1 : -1)
    c.strokeStyle = '#52c75c'
    c.lineWidth = 1.1
    c.beginPath()
    c.moveTo(x, y)
    c.quadraticCurveTo(x - dx * .2, y - h * .6, x + dx, y - h)
    c.stroke()
    leaf(c, x, y - 1, -6, -h * .55, '#36c970')
    leaf(c, x, y - 2, 5, -h * .68, '#aee64f')
    const bloom = Math.max(0, Math.min(1, (growth - .23) * 3))
    if (bloom === 0) continue
    c.save()
    c.translate(x + dx, y - h)
    const size = bloom * bloom * (3 - 2 * bloom) * (i % 2 ? .82 : 1)
    c.scale(size, size)
    c.rotate(sin(phase) * .65)
    const pink = (i % 2 === 0) !== logo
    for (let j = 0; j < 5; j++) {
      c.rotate(tau / 5)
      dot(c, 0, -2.35, 1.95, pink ? '#ff82aa' : '#fffbdd')
    }
    dot(c, 0, 0, 1.6, '#ffbd27')
    c.restore()
  }
}

function decorate(c: Brush, edge: Edge, event: Occasion, t: number, logo: boolean) {
  if (event === 'fire' || event === 'sadeh') return fire(c, edge, t, logo)
  if (event === 'nowruz') return spring(c, edge, t, logo)
  const { x, width, bottom, top } = edge
  if (event === 'bam') {
    // A single, quiet light and its reflection along the word.
    const cx = x + width * .5
    const cy = top(.5)
    halo(c, cx, cy, 15 + sin(t * 2), '#ffb05585')
    if (logo) leaf(c, cx, cy + 2, sin(t * 3), -9 + sin(t * 4), '#ffe3a2')
    return
  }
  if (event === 'yalda') {
    // A watermelon rind tracing the lower edge with a line of glistening seeds.
    for (const [dy, color] of [[4, '#23c67b'], [2, '#c7ff9a'], [0, '#ff4765']] as const) {
      c.beginPath()
      c.moveTo(x, bottom - 3 + dy)
      c.quadraticCurveTo(x + width / 2, bottom + 3 + dy, x + width, bottom - 3 + dy)
      c.strokeStyle = color
      c.lineWidth = dy ? 2 : 3
      c.stroke()
    }
  }
  const n = Math.ceil(width / 11)
  for (let i = 0; i < n; i++) {
    const u = (i + .5) / n
    const k = t * 2 + i * 2.5
    const px = x + width * u + 2 * sin(k)
    const py = top(u)
    if (event === 'tirgan') {
      const y = py - (py - 3) * Math.abs(sin(k))
      dot(c, px, y, 1.8, '#45cfff')
      dot(c, px - .6, y - .6, .65, 'white')
      dot(c, px + 3, bottom + 2 * sin(k), 1.1, '#56ddff')
    } else if (event === 'mehrgan') {
      leaf(c, px, py + 1, 5 * cos(k), -8 + 3 * sin(k), i % 2 ? '#f28435' : '#ffce55')
      leaf(c, px, bottom, -5, 2 * sin(k), '#dc7323')
    } else {
      const y = bottom - 2 + sin(Math.PI * u) * 2
      dot(c, px, y, .72, '#481226')
      dot(c, px, y - 1, .6 + .5 * sin(k), '#ffefde')
    }
  }
}

// DOM measurements and glyph sampling only happen on resize or font changes.
export function createBrandPainter(canvas: HTMLCanvasElement, word: HTMLElement, icon: HTMLElement) {
  const c = canvas.getContext('2d')
  const box = canvas.getBoundingClientRect()
  if (!c || !box.width || !box.height) return
  const scale = Math.min(4, Math.max(2, window.devicePixelRatio))
  canvas.width = Math.round(box.width * scale)
  canvas.height = Math.round(box.height * scale)
  c.scale(canvas.width / box.width, canvas.height / box.height)
  const text = wordEdge(word, box)
  const rect = icon.getBoundingClientRect()
  const mark = {
    x: rect.left - box.left + 2, width: rect.width - 4, bottom: rect.bottom - box.top,
    top: (u: number) => rect.top - box.top + 6 * (u - .5) ** 2,
  }
  return (event: Occasion, seconds: number) => {
    const t = (seconds % 6) / 6 * tau
    c.clearRect(0, 0, box.width, box.height)
    decorate(c, text, event, t, false)
    decorate(c, mark, event, t, true)
  }
}

const format = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'Asia/Tehran', month: 'numeric', day: 'numeric', weekday: 'short',
})
const dayMs = 86_400_000

function dateParts(time: number) {
  const parts = format.formatToParts(time)
  const part = (type: string) => parts.find(p => p.type === type)?.value
  return { month: Number(part('month')), day: Number(part('day')), weekday: part('weekday') }
}

export type Occasion = 'nowruz' | 'tirgan' | 'mehrgan' | 'yalda' | 'bam' | 'sadeh' | 'fire'

/** Fixed celebrations run three days either side. Memorials start on the anniversary. */
export function occasionAt(time: number): Occasion | undefined {
  const { month, day } = dateParts(time)
  if (month === 1 && day <= 14) return 'nowruz'
  if (month === 4 && Math.abs(day - 13) <= 3) return 'tirgan'
  if (month === 7 && Math.abs(day - 16) <= 3) return 'mehrgan'
  if ((month === 9 && day >= 27) || (month === 10 && day <= 3)) return 'yalda'
  if (month === 10 && day >= 5 && day <= 11) return 'bam'
  if (month === 11 && Math.abs(day - 10) <= 3) return 'sadeh'
  // Thursday through the final Wednesday of Esfand. The bonfires are on Tuesday evening.
  if (month === 12 && day >= 17) {
    for (let offset = 0; offset < 7; offset++) {
      const wednesday = time + offset * dayMs
      const date = dateParts(wednesday)
      if (date.month !== 12) break
      if (date.weekday === 'Wed' && dateParts(wednesday + 7 * dayMs).month === 1) return 'fire'
    }
  }
}

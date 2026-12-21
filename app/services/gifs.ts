import { MAX_FILE_BYTES, sanitizeFileName, sniffImageKind } from '~~/core/files'

interface ImageInfo {
  url?: string
  thumburl?: string
  descriptionurl?: string
  mime?: string
  size?: number
  extmetadata?: { Artist?: { value: string }; LicenseShortName?: { value: string } }
}

export interface SearchGif {
  name: string
  url: string
  preview: string
  credit: string
  giphyId?: string
}

export function giphyIdFromLink(body: string): string | undefined {
  return /^https:\/\/(?:www\.)?giphy\.com\/gifs\/(?:[\w-]+-)?([a-zA-Z0-9]{4,64})\/?(?:\?[^\s]*)?$/.exec(body.trim())?.[1]
}

interface GiphyItem {
  id: string
  title?: string
  username?: string
  images?: { fixed_width_small?: { url?: string }; fixed_height?: { url?: string } }
}

export async function searchGiphy(query: string, key: string, signal: AbortSignal, offset = 0) {
  const term = query.trim()
  const endpoint = new URL('https://api.giphy.com/v1/gifs/' + (term ? 'search' : 'trending'))
  endpoint.search = new URLSearchParams({
    api_key: key, rating: 'pg', limit: '18', offset: String(offset),
    ...(term ? { q: term } : {}),
  }).toString()
  const response = await fetch(endpoint, { signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('gif-search')
  const payload = await response.json() as { data?: GiphyItem[]; pagination?: { total_count: number } }
  if (!Array.isArray(payload.data)) throw new Error('gif-search')
  const results: SearchGif[] = []
  for (const item of payload.data) {
    const preview = item.images?.fixed_width_small?.url ?? item.images?.fixed_height?.url
    if (!/^[a-zA-Z0-9]{4,64}$/.test(item.id) || !preview || !/^https:\/\/media\d*\.giphy\.com\//.test(preview)) continue
    results.push({
      giphyId: item.id, name: item.title || 'GIF', preview, credit: item.username || '',
      url: 'https://giphy.com/gifs/' + item.id,
    })
  }
  const next = offset + payload.data.length
  return { results, next: payload.data.length && next < (payload.pagination?.total_count ?? next) ? next : 0 }
}

function fromHost(raw: string | undefined, host: string): raw is string {
  try {
    const url = new URL(raw ?? '')
    return url.protocol === 'https:' && url.hostname === host
  } catch {
    return false
  }
}

function creditName(html = ''): string {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content.textContent?.trim().replace(/\s+/g, ' ').slice(0, 160) ?? ''
}

export async function searchGifs(query: string, signal: AbortSignal): Promise<SearchGif[]> {
  const endpoint = new URL('https://commons.wikimedia.org/w/api.php')
  endpoint.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${query.trim().slice(0, 80)} filemime:image/gif`,
    gsrlimit: '18',
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName',
    iiurlwidth: '120',
  }).toString()
  const response = await fetch(endpoint, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('gif-search')
  const data = await response.json() as { error?: unknown; query?: { pages: { title: string; index?: number; imageinfo?: ImageInfo[] }[] } }
  if (data.error) throw new Error('gif-search')
  const results: SearchGif[] = []
  for (const page of (data.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const info = page.imageinfo?.[0]
    if (!info || info.mime !== 'image/gif' || !info.size || info.size > MAX_FILE_BYTES) continue
    if (!fromHost(info.url, 'upload.wikimedia.org') || !fromHost(info.descriptionurl, 'commons.wikimedia.org')) continue
    const licence = info.extmetadata?.LicenseShortName?.value ?? ''
    const creator = creditName(info.extmetadata?.Artist?.value)
    if (!/^(?:CC0|Public domain|CC BY(?:-SA)? \d(?:\.\d)?)$/i.test(licence)) continue
    if (licence.startsWith('CC BY') && !creator) continue
    results.push({
      name: sanitizeFileName(page.title.replace(/^File:/i, '')),
      url: info.url,
      preview: fromHost(info.thumburl, 'thumb.wikimedia.org') || fromHost(info.thumburl, 'upload.wikimedia.org')
        ? info.thumburl : info.url,
      credit: `${[creator, licence, 'Wikimedia Commons'].filter(Boolean).join(' · ')}\n${info.descriptionurl}`,
    })
  }
  return results
}

export async function downloadGif(gif: SearchGif, signal: AbortSignal): Promise<File> {
  if (gif.giphyId || !fromHost(gif.url, 'upload.wikimedia.org')) throw new Error('gif-download')
  const response = await fetch(gif.url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
  if (!response.ok || !response.body) throw new Error('gif-download')
  const reader = response.body.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_FILE_BYTES) {
        await reader.cancel()
        throw new Error('gif-too-big')
      }
      parts.push(new Uint8Array(value))
    }
  } finally {
    reader.releaseLock()
  }
  const file = new File(parts, gif.name, { type: 'image/gif' })
  if (sniffImageKind(new Uint8Array(await file.slice(0, 12).arrayBuffer())) !== 'gif') throw new Error('gif-format')
  return file
}

/** Older clients appended Commons attribution to the caption. Preserve any user text. */
export function gifDetails(body: string, credit?: string) {
  if (credit) return { caption: body, credit }
  const boundary = body.lastIndexOf('\n\n')
  const suffix = body.slice(boundary < 0 ? 0 : boundary + 2)
  if (/^(?:[^\n]+ · )?(?:CC0|Public domain|CC BY(?:-SA)? \d(?:\.\d)?) · Wikimedia Commons\nhttps:\/\/commons\.wikimedia\.org\/wiki\/File:[^\s]+$/i.test(suffix)) {
    return { caption: boundary < 0 ? '' : body.slice(0, boundary), credit: suffix }
  }
  return { caption: body, credit: undefined }
}

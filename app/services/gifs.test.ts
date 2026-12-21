import { afterEach, expect, it, vi } from 'vitest'
import { downloadGif, gifDetails, giphyIdFromLink, searchGiphy } from './gifs'

afterEach(() => { vi.unstubAllGlobals() })

it('only embeds standalone GIPHY links, including shared slugs', () => {
  expect(giphyIdFromLink('https://giphy.com/gifs/hello-world-AbC123?share=1')).toBe('AbC123')
  expect(giphyIdFromLink('https://giphy.com.evil.example/gifs/AbC123')).toBeUndefined()
  expect(giphyIdFromLink('see https://giphy.com/gifs/AbC123')).toBeUndefined()
})

it('loads trending and paged search, sharing IDs without downloading the files', async () => {
  const fetchMock = vi.fn(async (_url: URL) => Response.json({
    data: [{ id: 'AbC123', images: { fixed_width_small: { url: 'https://media2.giphy.com/media/AbC123/100.gif' } } }],
    pagination: { total_count: 2 },
  }))
  vi.stubGlobal('fetch', fetchMock)
  const signal = new AbortController().signal
  const page = await searchGiphy('', 'test', signal)
  expect(fetchMock.mock.calls[0]?.[0].pathname).toBe('/v1/gifs/trending')
  expect(page.next).toBe(1)
  expect(giphyIdFromLink(page.results[0]!.url)).toBe('AbC123')
  await expect(downloadGif(page.results[0]!, signal)).rejects.toThrow()
  await searchGiphy('happy', 'test', signal, page.next)
  const url = fetchMock.mock.calls[1]![0]
  expect(url.pathname).toBe('/v1/gifs/search')
  expect(url.searchParams.get('q')).toBe('happy')
  expect(url.searchParams.get('offset')).toBe('1')
})

const credit = 'Artist · CC BY-SA 4.0 · Wikimedia Commons\nhttps://commons.wikimedia.org/wiki/File:Cat.gif'

it('separates the old automatic credit from GIF captions', () => {
  expect(gifDetails(credit)).toEqual({ caption: '', credit })
  expect(gifDetails('Hello\n\n' + credit)).toEqual({ caption: 'Hello', credit })
  expect(gifDetails('Hello', credit)).toEqual({ caption: 'Hello', credit })
})

it('preserves ordinary captions and user-entered links', () => {
  const caption = 'Look\nhttps://commons.wikimedia.org/wiki/File:Cat.gif'
  expect(gifDetails(caption).caption).toBe(caption)
})

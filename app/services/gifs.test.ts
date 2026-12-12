import { expect, it } from 'vitest'
import { gifDetails } from './gifs'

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

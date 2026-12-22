import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { entryRedirect, publicLanguage } from './public-routes'
import { publicHtml, publicIndexes } from './public-html'

const guest = {exists:false, locked:false}
const member = {exists:true, locked:false}
describe('public pages', () => {
  it('keeps private routes protected and returning users in the app', () => {
    for (const path of ['/settings','/friends','/chat/abc','/add','/Magazine/en/a/b']) {
      expect(entryRedirect(path,guest)).toBe('/onboarding')
    }
    expect(entryRedirect('/',member)).toBeUndefined()
    expect(entryRedirect('/en/',member)).toBe('/')
    expect(entryRedirect('/onboarding/',guest)).toBeUndefined()
    for (const path of [...publicIndexes,'/Magazine/add-friends/','/Magazine/en/add-friends/']) {
      expect(entryRedirect(path,guest)).toBeUndefined()
      expect(entryRedirect(path,{...member,locked:true})).toBe('/lock')
    }
  })
  it.each(publicIndexes)('renders %s without JavaScript under a base path', path => {
    const lang = publicLanguage(path)
    const html = publicHtml('<html><head></head><body><div id="__nuxt"></div></body></html>',path,
      {origin:'https://example.org',baseURL:'/demo/'},[],
      l=>readFileSync('content/landing/'+l+'.md','utf8'),()=>false)
    expect(html).toContain('lang="'+lang+'"')
    expect(html).toContain('rel="canonical" href="https://example.org/demo'+path+'"')
    expect(html).toContain('<h1>')
    if (!path.includes('Magazine')) {
      const schema = JSON.parse(html.match(/<script data-public-schema[^>]*>(.*?)<\/script>/)![1]!)
      expect(schema.mainEntity).toMatchObject({
        '@type': 'WebApplication', name: 'Telepatty', alternateName: 'تلپاتی',
        url: 'https://example.org/demo/',
      })
      expect(html).toContain('/demo/onboarding/?lang='+lang)
      expect(html).toContain('/demo/Magazine/'+(lang==='fa'?'':'en/')+'add-friends/')
    }
  })
})

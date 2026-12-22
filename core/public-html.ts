import { articleHeadHtml, articleBodyHtml, listHeadHtml, escapeHtml, injectIntoShell, type SeoOriginOptions } from './Magazine/seo'
import { articlePath, type RzArticle } from './Magazine/articles'
import { homePath, magazinePath, publicLanguage } from './public-routes'
import { landing } from './landing'
import type { AppLocale } from './prefs'

export const publicIndexes = [homePath('fa'),homePath('en'),magazinePath('fa'),magazinePath('en')]

export function publicHtml(shell:string, route:string, opts:SeoOriginOptions, articles:RzArticle[],
  readHome:(lang:AppLocale)=>string, exists:(path:string)=>boolean) {
  const path = route.replace(/\/?$/, '/')
  const lang = publicLanguage(path)
  const hidden = () => injectIntoShell(shell, '<meta name="robots" content="noindex">', '')
  if (!lang) return hidden()
  const fa = lang === 'fa'
  const root = opts.baseURL.replace(/\/$/, '')
  const url = opts.origin + root + path
  const list = magazinePath(lang)
  const home = homePath(lang)
  const magazine = fa ? 'مجله تلپاتی' : 'Telepatty Magazine'
  const back = `<a href="${root + home}">${fa ? 'تلپاتی' : 'Telepatty'}</a>`
  let head, body, schema
  if (path === home || path === list) {
    const isHome = path === home
    const link = isHome ? homePath : magazinePath
    const page = isHome ? landing(readHome(lang), lang, opts.baseURL) : {
      title:magazine,
      description:fa ? 'راهنمای استفاده، حریم خصوصی و تازه‌های پیام‌رسان تلپاتی' : 'Guides, privacy and news from the Telepatty messenger.',
      html: `<article>${back}<h1>${magazine}</h1>${articles.filter(a=>a.language===lang).map(a=>
        `<h2><a href="${root + articlePath(a.slug,lang)}">${escapeHtml(a.title)}</a></h2><p>${escapeHtml(a.description)}</p>`).join('')}</article>`,
    }
    head = listHeadHtml(opts, {...page, path:path.slice(1)})
    for (const locale of ['fa','en'] as const)
      head += `<link rel="alternate" hreflang="${locale}" href="${opts.origin + root + link(locale)}">`
    if (isHome) head += `<link rel="stylesheet" href="${root}/landing.css">`
    body = page.html
    schema = isHome ? {
      '@type': 'WebSite',
      name: 'Telepatty',
      alternateName: 'تلپاتی',
      description: page.description,
      mainEntity: {
        '@type': 'WebApplication',
        '@id': opts.origin + opts.baseURL + '#messenger',
        name: 'Telepatty',
        alternateName: 'تلپاتی',
        url: opts.origin + opts.baseURL,
        applicationCategory: 'CommunicationApplication',
        inLanguage: ['fa', 'en'],
        description: page.description,
        creator: {
          '@type': 'Person', name: 'Reza Akbarpour', alternateName: 'رضا اکبرپور',
          url: 'https://rezaakbarpour.ir/',
        },
      },
    } : { '@type': 'CollectionPage', name: magazine, description: page.description }
  } else {
    const a = articles.find(a=>articlePath(a.slug,a.language)===path)
    if (!a) return hidden()
    head = articleHeadHtml(a,{...opts,exists,translated:articles.some(b=>b.slug===a.slug && b.language!==lang)})
    body = `${back} · <a href="${root + list}">${magazine}</a>${articleBodyHtml(a)}`
    schema = { '@type':'Article', headline:a.title, datePublished:new Date(a.date).toISOString(),
      author:a.author ? { '@type':'Person', name:a.author } : undefined }
  }
  const json = JSON.stringify({'@context':'https://schema.org',url,inLanguage:lang,...schema}).replace(/</g,'\\u003c')
  head += `<script data-public-schema type="application/ld+json">${json}</script>`
  const html = injectIntoShell(shell,head,`<div data-preview>${body}</div>`)
  return html.replace(/<html([^>]*)>/i,(_,attrs:string) =>
    `<html${attrs.replace(/ (lang|dir)="[^"]*"/g,'')} lang="${lang}" dir="${fa?'rtl':'ltr'}">`)
}

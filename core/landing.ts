import { splitFrontmatter } from './Magazine/frontmatter'
import { escapeHtml as esc } from './Magazine/seo'
import { articlePath } from './Magazine/articles'
import { homePath, magazinePath } from './public-routes'
import type { AppLocale } from './prefs'

// Shared by the static generator and the guest-only Vue chunk.
export function landing(md: string, lang: AppLocale, base: string) {
  const { data, body } = splitFrontmatter(md)
  const copy = (key: string) => {
    if (!data[key]) throw Error('Missing landing field ' + key)
    return esc(String(data[key]))
  }
  const fa = lang === 'fa'
  const root = esc(base.replace(/\/$/, ''))
  const start = root + '/onboarding/?lang=' + lang
  const magazine = root + magazinePath(lang)
  const arrow = fa ? '←' : '→'
  const slugs = ['your-telepatty-identity', 'add-friends', 'sending-files']
  const [hero, guides, questions] = body.trim().split(/^## /m)
  if (!hero || !guides || !questions) throw Error('Incomplete landing ' + lang)
  const [one, two, intro] = hero.replace(/^# /, '').split(/\n+/).map(esc)
  function section(block: string, faq = false) {
    const [heading, ...items] = block.trim().split(/^### /m)
    if (!faq && items.length !== slugs.length) throw Error('Expected three guides')
    return `<h2>${esc(heading!.trim())}</h2><div>${items.map((item,i) => {
      const [label, ...lines] = item.trim().split('\n').map(esc)
      const p = '<p>' + lines.join(' ') + '</p>'
      return faq ? `<details><summary>${label}</summary>${p}</details>` :
        `<a href="${root}${articlePath(slugs[i]!, lang)}"><small>0${i+1} &nbsp; ${arrow}</small><h3>${label}</h3>${p}</a>`
    }).join('')}</div>`
  }
  const cta = `<a class="tp-go" href="${start}">${copy('start')} <span>${arrow}</span></a>`
  const wave = Array.from({length:32},(_,i) => `<i style="height:${4+Math.round(Math.abs(23*Math.cos(i*.37)*Math.sin(i*7))) }px"></i>`).join('')
  const html = `<main class="tp-home" lang="${lang}" dir="${fa?'rtl':'ltr'}">
    <header><strong><img width="38" height="38" alt="" src="${root}/icons/icon-192.png">${copy('brand')}</strong>
      <nav><a href="#guide">${copy('guides')}</a><a href="${magazine}">${copy('magazine')}</a><a href="#faq">${copy('faq')}</a></nav>
      <a class="tp-switch" href="${root}${homePath(fa?'en':'fa')}" lang="${fa?'en':'fa'}">${fa?'English':'فارسی'} ⇄</a>
    </header>
    <div class="tp-hero"><div>
      <small>● &nbsp; ${copy('tag')}</small>
      <h1>${one}<br><em>${two}</em></h1><p>${intro}</p>
      <div class="tp-actions">${cta}<a href="${magazine}">${copy('magazine')} ${arrow}</a></div>
    </div>
    <div class="tp-scene" aria-hidden="true">
      <div class="tp-demo">
        <strong><b></b><span>${copy('name')}<small>● ${copy('online')}</small></span><s>•••</s></strong>
        <div>${copy('first')} <time>21:04</time></div>
        <div>${copy('second')} <time>21:05 ✓✓</time></div>
        <div dir="ltr">▶ ${wave} <time>0:08</time></div>
      </div>
    </div></div>
    <section id="guide">${section(guides)}</section>
    <section id="faq">${section(questions,true)}</section>
    <footer>${cta}<a href="${root}${articlePath('how-messages-arrive',lang)}">${copy('tag')} ${arrow}</a></footer>
  </main>`
  return { html, title:String(data.title), description:String(data.description) }
}

import type { AppLocale } from '~~/core/prefs'

/** Keep the current URL and sharing metadata in sync across SPA navigations. */
export function usePublicHead(
  lang: Readonly<Ref<AppLocale>>,
  path: (lang: AppLocale) => string,
  copy: () => { title: string; description: string },
) {
  const config = useRuntimeConfig()
  const origin = config.public.siteOrigin + config.app.baseURL.replace(/\/$/, '')
  useHead(() => {
    const { title, description } = copy()
    const url = origin + path(lang.value)
    const image = origin + '/media/og-default.png'
    return {
      title,
      meta: [
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: url },
        { property: 'og:image', content: image },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: description },
        { name: 'twitter:image', content: image },
      ],
      link: [
        { rel: 'canonical', href: url },
        ...(['fa', 'en'] as const).map(hreflang => ({
          rel: 'alternate' as const, type: 'text/html', hreflang, href: origin + path(hreflang),
        })),
      ],
    }
  })
}

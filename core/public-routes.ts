import type { AppLocale } from './prefs'

export function publicLanguage(path: string): AppLocale | undefined {
  if (/^\/en\/?$/.test(path) || /^\/Magazine\/en(?:\/[^/]+)?\/?$/.test(path)) return 'en'
  if (path === '/' || /^\/Magazine(?:\/[^/]+)?\/?$/.test(path)) return 'fa'
}

export function entryRedirect(path: string, account: { exists: boolean; locked: boolean }) {
  const page = path.replace(/\/$/, '') || '/'
  if (!account.exists) return publicLanguage(path) || page === '/onboarding' ? undefined : '/onboarding'
  if (account.locked) return page === '/lock' ? undefined : '/lock'
  if (['/onboarding', '/lock', '/en'].includes(page)) return '/'
}

export const homePath = (lang: AppLocale) => lang === 'en' ? '/en/' : '/'
export const magazinePath = (lang: AppLocale) => lang === 'en' ? '/Magazine/en/' : '/Magazine/'

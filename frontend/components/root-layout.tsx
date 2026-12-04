import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import { DICTS, HOME, type Lang } from '@/lib/i18n'
import { UmamiRecorder } from '@/components/umami-recorder'
import { colorVariables, PALETTE } from '@/lib/colors'
import { SITE } from '@/lib/site'
import '@/app/globals.css'
import '@/app/explorer.css'

/**
 * Shared root layout. Each language has its own root layout
 * (`app/(de)/layout.tsx` for `/`, `app/(en)/en/layout.tsx` for `/en`)
 * so that `<html lang>` is right in the server-rendered page.
 */

export function metadataFor(lang: Lang): Metadata {
  return {
    metadataBase: new URL(SITE),
    title: DICTS[lang].title,
    description: DICTS[lang].description,
    alternates: { canonical: HOME[lang], languages: { de: HOME.de, en: HOME.en, 'x-default': HOME.de } },
    // link previews of the start pages (a shared performance sets its own, `share-page.tsx`)
    openGraph: { type: 'website', siteName: 'Kulturprogramm', locale: lang === 'de' ? 'de_DE' : 'en_GB', url: HOME[lang], title: DICTS[lang].title, description: DICTS[lang].description },
    icons: {
      icon: [
        // the orange star from the masthead
        { url: '/icon.svg', type: 'image/svg+xml' },
        { url: '/icon-32x32.png', sizes: '32x32', type: 'image/png' },
      ],
      apple: '/apple-icon.png',
    },
    // iPhone home screen: the short name under the icon (else the long page title)
    appleWebApp: { capable: true, title: 'Kulturprogramm', statusBarStyle: 'default' },
  }
}

/**
 * Umami, the visitor statistics (dashboard: stats.kulturprogramm.eu). The tracker loads from this
 * domain under /k, and sends its events there too (backend/deploy/Caddyfile). Not a secret: the ID
 * is in every page. `data-do-not-track`: a browser that sends Do Not Track is not counted.
 * `UmamiRecorder`: replays and heatmaps, also not with Do Not Track.
 */
const UMAMI_WEBSITE_ID = '4a1976f2-0bbb-4a67-a11f-d99b4fb190aa'

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: PALETTE.paper,
}

export function RootLayout({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <html lang={lang} style={colorVariables()}>
      <body className="antialiased">
        {children}
        <Script src="/k/s.js" data-website-id={UMAMI_WEBSITE_ID} data-do-not-track="true" />
        <UmamiRecorder websiteId={UMAMI_WEBSITE_ID} />
      </body>
    </html>
  )
}

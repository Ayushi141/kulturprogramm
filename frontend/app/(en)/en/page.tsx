import Guide from '@/components/guide'
import { getProgramme } from '@/lib/get-programme'
import { SiteJsonLd } from '@/lib/json-ld'
import { cultureDay } from '@/lib/time'

// Render on each request: the database is not reachable while the image builds.
export const dynamic = 'force-dynamic'

export default async function Page() {
  return <>
    <SiteJsonLd lang="en" />
    <Guide programme={await getProgramme()} lang="en" start={cultureDay(new Date())} />
  </>
}

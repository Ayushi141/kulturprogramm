import { notFound } from 'next/navigation'
import { CityPage, cityMetadata, findCity } from '@/components/city-page'

// Render on each request: the database is not reachable while the image builds.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ city: string }> }

export async function generateMetadata({ params }: Props) {
  const found = await findCity((await params).city)
  return found ? cityMetadata(found.city, found.productions.length, 'en') : {}
}

export default async function Page({ params }: Props) {
  const found = await findCity((await params).city)
  if (!found) notFound()
  return <CityPage city={found.city} productions={found.productions} lang="en" />
}

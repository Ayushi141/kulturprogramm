import { notFound } from 'next/navigation'
import { ProductionPage, productionMetadata } from '@/components/production-page'
import { findProduction } from '@/lib/productions'

// Render on each request: the database is not reachable while the image builds.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ source: string; title: string }> }

export async function generateMetadata({ params }: Props) {
  const { source, title } = await params
  const p = await findProduction(source, title)
  return p ? productionMetadata(p, 'en') : {}
}

export default async function Page({ params }: Props) {
  const { source, title } = await params
  const p = await findProduction(source, title)
  if (!p) notFound()
  return <ProductionPage p={p} lang="en" />
}

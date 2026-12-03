import type { GetServerSideProps } from "next"
import dynamic from "next/dynamic"
import Head from "next/head"
import { useState } from "react"
import Layout from "../../components/Layout"

const Explorer = dynamic(() => import("../../components/orthoscape/Explorer.mjs"), {
  ssr: false,
  loading: () => <p role="status">Loading OrthoScape…</p>,
})

type Props = { singleCell: boolean }
const atlasUrl = "/tools/expression-atlas"

export const getServerSideProps: GetServerSideProps<Props> = async ({ query }) => ({
  props: { singleCell: query.mode === "single-cell" },
})

export default function ExpressionAtlas({ singleCell }: Props) {
  const [family, setFamily] = useState<string | null>(null)
  const bulkSelection = family ? `#colorMode=og_expr&og=${encodeURIComponent(family)}` : ""
  const cellSelection = family ? `#ds=plant-atlas-v63&color=${encodeURIComponent(`gene:33090:${family}`)}` : ""

  return (
    <Layout mainClassName="min-w-0">
      <Head>
        <title>OrthoScape | PEO</title>
        <link rel="stylesheet" href="/orthoscape/explorer-3a8770b43fd4.css" />
      </Head>
      <section aria-labelledby="atlas-title">
        <header className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 md:px-6">
          <h1 id="atlas-title" className="text-2xl font-medium text-gray-800">OrthoScape</h1>
          <nav aria-label="OrthoScape modes" className="flex flex-wrap gap-x-4 text-sm">
            <a href={atlasUrl + bulkSelection} aria-current={!singleCell ? "page" : undefined}
              className={!singleCell ? "font-semibold underline underline-offset-4" : "hover:underline"}>
              bulkOrthoScape <span className="sr-only">Bulk RNA-seq</span>
            </a>
            <a href={atlasUrl + "?mode=single-cell" + cellSelection} aria-current={singleCell ? "page" : undefined}
              className={singleCell ? "font-semibold underline underline-offset-4" : "hover:underline"}>
              scOrthoScape <span className="sr-only">Single-cell RNA-seq</span>
            </a>
          </nav>
        </header>
        <div className="ortho-explorer">
          <Explorer key={singleCell ? "single-cell" : "bulk"} singleCell={singleCell} onFamilyChange={setFamily} />
        </div>
      </section>
    </Layout>
  )
}

import { withPageInput } from "../../../../utils/withPageInput"
import React from "react"
import { NextPage } from "next"
import { useRouter } from "next/router"
import Head from "next/head"
import dynamic from "next/dynamic"

import Layout from "../../../../components/Layout"
import TextLink from "../../../../components/atomic/TextLink"
import MapmanSimpleTable from "../../../../components/tables/MapmanSimpleTable"
import InterproSimpleTable from "../../../../components/tables/InterproSimpleTable"
import Header1 from "../../../../components/atomic/texts/Header1"
import Header2 from "../../../../components/atomic/texts/Header2"
import ExpressionDownloadLink from "../../../../components/graphs/ExpressionDownloadLink"
import { TabBodyGroup, TabBodyItem, TabGroup, TabHeaderGroup, TabHeaderItem } from "../../../../components/atomic/tabs"
import TopSpmOrgansSection from "../../../../components/cards/TopSpmOrgansSection"
import SingleCellFamilyExpression from "../../../../components/orthoscape/SingleCellFamilyExpression"
import { findSingleCellFamily } from "../../../../utils/singleCellGeneFamilies"
import GeneFamilyExpression from "../../../../components/orthoscape/GeneFamilyExpression"
import PccTable from "../../../../components/tables/PccTable"

const ExpressionTabs = dynamic(() => import("../../../../components/graphs/ExpressionTabs"), {ssr: false})

import connectMongo from "../../../../utils/connectMongo"
import {
  findTopSpmSA,
  getSampleAnnotationsGraphData,
} from "../../../../utils/sampleAnnotations"
import { getOneSpecies } from "../../../../utils/species"
import { getOneGene } from "../../../../utils/genes"
import { isBlastDerivedAlias } from "../../../../utils/alias"
import { findArabidopsisHit } from "../../../../utils/arabidopsisHit"
import symbols from "../../../../data/arabidopsis-symbols.json"
import { findOrthoScapeFamilies } from "../../../../utils/orthoscapeGeneFamilies"

export const getServerSideProps = withPageInput(async ({ params, query }) => {
  connectMongo()
  const species = await getOneSpecies(params.taxid)
  /*
    Both lookups can legitimately miss and must 404 rather than throw.
    Protein (DIAMOND) search runs against the 147_pep/ peptide FASTAs, which
    contain sequences for genes that have no expression record in PEO — and
    for several species use a different ID namespace entirely — so hits can
    link here for genes that simply do not exist in this database.
    Dereferencing the null was returning a 500 for every such link.
  */
  if (!species) {
    return { notFound: true }
  }
  const gene = await getOneGene(species._id, params.geneLabel)
  if (!gene) {
    return { notFound: true }
  }
  const curatedAliases = species.tax === 3702 ? symbols[gene.label] ?? [] : []
  const aliases = [...new Set<string>([
    ...curatedAliases,
    ...gene.alias.filter(alias => !isBlastDerivedAlias(alias)).map(alias => alias.label),
  ].map(label => label?.trim()).filter(label => label && label.toUpperCase() !== gene.label.toUpperCase()))]
  const [orthoscapeMapping, arabidopsisHit] = await Promise.all([
    findOrthoScapeFamilies(species.tax, gene.label, gene.alias),
    aliases.length ? null : findArabidopsisHit(species.tax, gene.label),
  ])
  const singleCellFamily = await findSingleCellFamily(species.tax, gene.label, gene.alias, orthoscapeMapping)
  const hitAliases = new Map<string, string>()
  if (arabidopsisHit?.status === "hit") {
    const { label, referenceSymbols } = arabidopsisHit.hit
    const locus = label.replace(/\.\d+$/, "").toUpperCase()
    for (const alias of [...(symbols[locus] ?? []), ...referenceSymbols]) {
      const key = alias.toUpperCase()
      if (key !== locus && key !== label.toUpperCase() && !hitAliases.has(key)) {
        hitAliases.set(key, alias)
      }
    }
  }
  const mapmanGas = gene.gene_annotations.filter(ga => ga.type === "MAPMAN")
  const interproGas = gene.gene_annotations.filter(ga => ga.type === "INTERPRO")
  const sampleAnnotations = await getSampleAnnotationsGraphData(params.taxid, params.geneLabel, "PO")
  const topSpmSasMean = findTopSpmSA(sampleAnnotations, 3, "mean")
  const topSpmSasMedian = findTopSpmSA(sampleAnnotations, 3, "median")


  return {
    props: {
      species: JSON.parse(JSON.stringify(species)),
      gene: JSON.parse(JSON.stringify(gene)),
      orthoscapeMapping,
      singleCellFamily,
      aliases,
      arabidopsisHit,
      arabidopsisHitAliases: [...hitAliases.values()],
      mapmanGas: JSON.parse(JSON.stringify(mapmanGas)),
      interproGas: JSON.parse(JSON.stringify(interproGas)),
      sampleAnnotations: JSON.parse(JSON.stringify(sampleAnnotations)),
      topSpmSasMean: JSON.parse(JSON.stringify(topSpmSasMean)),
      topSpmSasMedian: JSON.parse(JSON.stringify(topSpmSasMedian)),
    }
  }
})

interface GeneShowContextType {
  geneLabel: string
}

export const GeneShowContext = React.createContext<GeneShowContextType | null>(null)

const GenePage: NextPage = ({species, gene, orthoscapeMapping, singleCellFamily, aliases, arabidopsisHit, arabidopsisHitAliases, mapmanGas, interproGas, sampleAnnotations, topSpmSasMean, topSpmSasMedian }) => {
  const router = useRouter()
  const { taxid, geneLabel } = router.query
  const families = new Map<string, string>()
  for (const family of orthoscapeMapping?.families ?? []) {
    families.set(family.id, "#orthoscape-expression")
  }
  if (singleCellFamily && !families.has(singleCellFamily.id)) {
    families.set(singleCellFamily.id, "#single-cell-expression")
  }
  const hit = arabidopsisHit?.status === "hit" ? arabidopsisHit.hit : null
  const hitStatus = {
    "no-peptide": "No peptide sequence available",
    "no-hit": "No significant hit found",
    unavailable: "Search temporarily unavailable",
  }

  return (
    <Layout>
      <Head>
        <title>{`Gene ${geneLabel}`}</title>
      </Head>

      <GeneShowContext.Provider value={{ geneLabel: gene.label }}>
        <section className="mb-4">
          <Header1>Gene {geneLabel}</Header1>
          <p>Species name: <span className="italic">{species.name}</span></p>
          <p>Taxonomic ID: {taxid}</p>
        </section>

        <section className="my-4 border-y border-gray-500/30 py-3" aria-labelledby="gene-identity">
          <h2 id="gene-identity" className="mb-2 text-lg font-semibold">Gene identity</h2>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
            <dt className="font-medium">{aliases.length ? "Gene alias" : "Best Arabidopsis protein hit"}</dt>
            <dd className="break-words">
              {aliases.length ? aliases.join(", ") : hit ? (
                <>
                  <span className="font-mono">{hit.label}</span>
                  {arabidopsisHitAliases.length > 0 && ` (${arabidopsisHitAliases.join(", ")})`}
                  {" · "}{hit.bitScore} bits · E-value {hit.evalue.toExponential()} · {hit.identity}% identity
                </>
              ) : hitStatus[arabidopsisHit?.status]}
            </dd>
            <dt className="font-medium">Gene family</dt>
            <dd>
              {families.size ? Array.from(families, ([id, href], index) => (
                <React.Fragment key={id}>
                  {index > 0 && ", "}
                  <TextLink href={href}>{id}</TextLink>
                </React.Fragment>
              )) : "No family mapping available"}
            </dd>
          </dl>
        </section>

        <div className="flex flex-wrap italic text-sm gap-2 my-3">
          <TextLink href="#top-spm">
            Organ specificity
          </TextLink>|
          <TextLink href="#expression-graph">
            Expression graph
          </TextLink>|
          <TextLink href="#orthoscape-expression">
            Cross-species family expression
          </TextLink>|
          <TextLink href="#single-cell-expression">
            Single-cell family expression
          </TextLink>|
          <TextLink href="#mapman-annotations">
            Mapman annotations
          </TextLink>|
          <TextLink href="#interpro-annotations">
            PFAM annotations
          </TextLink>|
          <TextLink href="#coexpression-table">
            Co-expressed genes
          </TextLink>
        </div>

        <section className="mt-8 mb-4" id="top-spm">
          <Header2>Organ specificity</Header2>
          <div className="my-2">
            {!sampleAnnotations.length ? (
              <p>No annotated samples yet 😢</p>
            ) : (
              <p>For gene {geneLabel}, we found these organs to have the highest SPM values. Do explore and inspect the data distribution plot to make your inference.</p>
            )}
          </div>
          <TabGroup>
            <TabHeaderGroup>
              <TabHeaderItem key="spm-mean" tabIndex={0}>
                SPM by mean TPM
              </TabHeaderItem>
              <TabHeaderItem key="spm-median" tabIndex={1}>
                SPM by median TPM
              </TabHeaderItem>
            </TabHeaderGroup>
            <TabBodyGroup>
              <TabBodyItem key="spm-mean" tabIndex={0}>
                <TopSpmOrgansSection topSpmSas={topSpmSasMean} by="mean" />
              </TabBodyItem>
              <TabBodyItem key="spm-median" tabIndex={1}>
                <TopSpmOrgansSection topSpmSas={topSpmSasMedian} by="median" />
              </TabBodyItem>
            </TabBodyGroup>
          </TabGroup>
        </section>

        <section className="mt-10 mb-4" id="expression-graph">
          <Header2>Gene expression profile by organs</Header2>
          {!sampleAnnotations.length ? (
            <p>No annotated samples yet 😢</p>
          ) : (
            <>
              <ExpressionTabs sampleAnnotations={sampleAnnotations} />
              <ExpressionDownloadLink
                taxid={taxid}
                geneLabel={geneLabel}
                sampleAnnotations={sampleAnnotations}
              />
            </>
          )}
        </section>

        <GeneFamilyExpression key={`${species.tax}:${gene.label}`} mapping={orthoscapeMapping} />
        <SingleCellFamilyExpression family={singleCellFamily} />

        <section className="mt-10 mb-4" id="mapman-annotations">
          <Header2>Mapman annotations</Header2>
          <MapmanSimpleTable geneAnnotations={mapmanGas} />
        </section>

        <section className="mt-10 mb-4" id="interpro-annotations">
          <Header2>PFAM annotations</Header2>
          <InterproSimpleTable geneAnnotations={interproGas} />
        </section>

        <section className="mt-10 mb-4" id="coexpression-table">
          <Header2>Top co-expressed genes</Header2>
          {(!gene.neighbors || gene.neighbors.length === 0)
            ?
            <p>No coexpressed neighbors</p>
            :
            <PccTable taxid={species.tax} data={gene.neighbors} />
          }
        </section>
      </GeneShowContext.Provider>
    </Layout>
  )
}

export default GenePage

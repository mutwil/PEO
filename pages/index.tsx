import type { NextPage, GetStaticProps } from 'next'
import connectMongo from '../utils/connectMongo'
import Species from '../models/species'
import Head from 'next/head'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/router'

import Layout from '../components/Layout'
import SearchBox from '../components/search/SearchBox'
import TextLink from '../components/atomic/TextLink'

const Home: NextPage<{ speciesCount: number }> = ({ speciesCount }) => {
  const router = useRouter()

  const getGenesSuggestions = async (query) => {
    const genes = await fetch(`/api/search/geneLabels?searchTerm=${encodeURIComponent(query)}`)
      .then(res => res.json())
      .then(data => data.genes)
    return genes
  }

  return (
    <Layout>
      <Head>
        <title>Plant Gene Expression Omnibus</title>
      </Head>

      <section id="home-banner-section">
        <div className="pt-16 pb-8" id="home-banner-img-container">
          <div className="relative w-64 h-64 mx-auto drop-shadow-2xl" id="home-banner-img">
            <Image
              src="/images/binary-code-bro-green.svg"
              alt="home banner image"
              layout="fill"
              objectFit="cover"
              priority
            />
          </div>
        </div>
        <div className="text-center drop-shadow" id="home-banner-text">
          <h1 className="text-4xl py-3">
            Plant Gene Expression Omnibus
          </h1>
          <p className="text-xl py-3">
            The largest annotated gene expression resource for{" "}
            <Link href="/species">
              <a className="hover:underline active:text-plb-green">
                <span className="font-bold text-xl text-plb-red">{speciesCount}</span> plant species
              </a>
            </Link>
          </p>
        </div>
      </section>

      <section className="py-4" id="home-search-global">
        <div className="max-w-4xl mx-auto my-4" id="search-box">
          {/*
            * Give suggestions
            * Redirect to search page on enter
          */}
          <SearchBox
            initialValue=""
            placeholder="Enter a gene ID or symbol"
            getSuggestions={getGenesSuggestions}
            submitSearchQuery={(query: string) => {
              router.push({
                pathname: "/search",
                query: {...router.query, searchTerm: query, loadResults: true}
              },)
            }}
            handleSelectRedirect={(geneId: string) => {
              fetch(`/api/search/geneParams/${geneId}`)
                .then(res => res.json())
                .then(gene => {
                  const taxid = gene.species.tax
                  const geneLabel = gene.label
                  router.push({
                    pathname: `/species/${taxid}/genes/${geneLabel}`
                  })
                })
            }}
          />
          Examples: <TextLink href="/species/3702/genes/AT4G32410"> AT4G31410</TextLink> <TextLink href="/species/4530/genes/LOC_OS01G06450.1">LOC_OS01G06450</TextLink>
          <br></br>
          Alternatively, search by:  <TextLink href="/search/proteins">protein sequence similarity</TextLink>, <TextLink href="/interpro"> protein domains</TextLink>, <TextLink href="/mapman"> biological functions</TextLink> or <TextLink href="/species"> species.</TextLink>
        
        </div>
      </section>

      <section aria-labelledby="related-tools-heading" className="mx-auto my-8 max-w-4xl overflow-hidden rounded-xl border border-stone-200 bg-white">
        <h2 id="related-tools-heading" className="border-b border-stone-200 px-5 py-4 text-xl font-semibold text-stone-800">
          Explore related tools
        </h2>
        <ul className="grid gap-x-8 gap-y-5 px-5 py-5 sm:grid-cols-2">
          <li>
            <h3 className="font-semibold text-stone-800">
              <a href="https://conekt.plant.tools/" className="underline decoration-stone-300 underline-offset-4 hover:text-plb-green">More CoNekT</a>
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">
              Explore co-expression resources for <a href="https://fungi.guru/" className="underline hover:text-plb-green">fungi</a>,{" "}
              <a href="https://bacteria.guru/" className="underline hover:text-plb-green">bacteria</a>, and{" "}
              <a href="https://protist.guru/" className="underline hover:text-plb-green">protists</a>.
            </p>
          </li>
          {[
            { name: "PlantConnectome", href: "https://plant.connectome.tools/", description: "Explore evidence from the plant literature." },
            { name: "PlantChatbot", href: "https://plantchatbot.connectome.tools/", description: "Ask graph-grounded plant biology questions." },
            { name: "Mutwil Lab", href: "https://mutwillab.com/", description: "Visit the lab website for research and news." },
          ].map(({ name, href, description }) => (
            <li key={name}>
              <h3 className="font-semibold text-stone-800">
                <a href={href} className="underline decoration-stone-300 underline-offset-4 hover:text-plb-green">{name}</a>
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-stone-600">{description}</p>
            </li>
          ))}
        </ul>
      </section>
    </Layout>
  )
}


export const getStaticProps: GetStaticProps = async () => {
  await connectMongo()
  const speciesCount = await Species.estimatedDocumentCount()
  return {
    props: { speciesCount },
    revalidate: 3600,  // re-fetch the count at most once per hour
  }
}

export default Home

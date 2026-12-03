import { faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { useEffect, useRef, useState, type ReactNode } from "react"

import TextLink from "./atomic/TextLink";

type GeneMatch = { _id: string, label: string, matchedSymbol?: string }

function HeaderGeneSearch() {
  const [query, setQuery] = useState("")
  const [matches, setMatches] = useState<GeneMatch[]>([])
  const [active, setActive] = useState(-1)
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState("")

  function close() {
    setOpen(false)
    setActive(-1)
  }

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ searchTerm: query })
        const response = await fetch(`/api/search/geneLabels?${params}`, { signal: controller.signal })
        if (!response.ok) throw new Error()
        const { genes } = await response.json()
        if (!controller.signal.aborted) {
          setMatches(genes)
          setStatus("No suggestions found")
        }
      } catch {
        if (!controller.signal.aborted) setStatus("Suggestions unavailable")
      }
    }, 500)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query])

  useEffect(() => {
    if (active >= 0) document.getElementById("header-gene-" + active)?.scrollIntoView({ block: "nearest" })
  }, [active])

  async function select(match: GeneMatch) {
    close()
    setQuery(match.label)
    try {
      const response = await fetch(`/api/search/geneParams/${encodeURIComponent(match._id)}`)
      if (!response.ok) throw new Error()
      const gene = await response.json()
      window.location.assign(`/species/${encodeURIComponent(gene.species.tax)}/genes/${encodeURIComponent(gene.label)}`)
    } catch {
      window.location.assign(`/search?searchTerm=${encodeURIComponent(match.label)}`)
    }
  }

  return (
    <form
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }}
      action="/search"
      method="get"
      role="search"
      aria-label="Gene search"
      className="relative flex w-28 items-center rounded-md border border-gray-300 bg-white text-gray-800 focus-within:ring-2 focus-within:ring-white sm:w-32 lg:w-48"
    >
      <input
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="header-gene-options"
        aria-expanded={open}
        aria-activedescendant={active >= 0 ? "header-gene-" + active : undefined}
        value={query}
        onChange={event => {
          setQuery(event.target.value)
          setMatches([])
          setActive(-1)
          setStatus("Checking suggestions …")
          setOpen(Boolean(event.target.value.trim()))
        }}
        onKeyDown={event => {
          if (!open) return
          if (event.key === "Escape") {
            event.preventDefault()
            close()
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault()
            const step = event.key === "ArrowDown" ? 1 : -1
            setActive(index => Math.max(-1, Math.min(matches.length - 1, index + step)))
          } else if (event.key === "Enter" && matches[active]) {
            event.preventDefault()
            select(matches[active])
          }
        }}
        name="searchTerm"
        aria-label="Gene ID or symbol"
        placeholder="Gene ID or symbol"
        required
        autoComplete="off"
        className="min-w-0 flex-1 border-0 bg-transparent py-2 pl-2 pr-0 text-sm focus:ring-0"
      />
      <button
        type="submit"
        aria-label="Search genes"
        className="shrink-0 rounded px-2 py-2 text-sm hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-plb-green"
      >
        <FontAwesomeIcon icon={faMagnifyingGlass} aria-hidden="true" />
      </button>
      <div hidden={!open} className="absolute left-0 top-full z-30 mt-1 w-44 max-h-60 overflow-auto rounded-md border bg-white p-1 text-sm text-gray-800 shadow-lg">
        <div id="header-gene-options" role="listbox" aria-label="Gene suggestions">
          {matches.map((gene, index) => (
            <div key={gene._id} id={"header-gene-" + index} role="option" aria-selected={active === index}
              className={`cursor-pointer break-all rounded px-2 py-1 hover:bg-gray-100 ${active === index ? "bg-plb-green/25" : ""}`}
              onMouseDown={event => event.preventDefault()}
              onClick={() => select(gene)}>
              {gene.matchedSymbol && gene.matchedSymbol + " · "}{gene.label}
            </div>
          ))}
        </div>
        {!matches.length && <span role="status" className="block px-2 py-1">{status}</span>}
      </div>
    </form>
  )
}

export default function Layout({
  children,
  mainClassName = "container mx-auto py-4 px-8",
}: {
  children: ReactNode
  mainClassName?: string
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [darkMode, setDarkMode] = useState(false)

  useEffect(() => {
    setDarkMode(document.documentElement.dataset.theme === "dark")
  }, [])

  function toggleTheme() {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = nextTheme
    setDarkMode(nextTheme === "dark")
    try {
      localStorage.setItem("peo-theme", nextTheme)
    } catch {
      // The current page still switches themes when storage is blocked.
    }
  }
  const { pathname } = useRouter()
  const toolsMenu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const menu = toolsMenu.current
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false
    }
    document.addEventListener("pointerdown", closeOutside)
    return () => document.removeEventListener("pointerdown", closeOutside)
  }, [])
  return (
    <div className={`flex flex-col items-stretch min-h-screen font-ttinterfaces tracking-wide bg-stone-100 ${pathname === "/tools/expression-atlas" ? "min-w-0" : "min-w-min"}`}>
      <Head>
        <title>Plant Gene Expression Omnibus</title>
        <meta
          name="description"
          content="A kingdom-wide resource for plant gene expression across organs"
        />
        {/* <meta httpEquiv="Content-Security-Policy" content="upgrade-insecure-requests" /> */}
        <link rel="icon" href="/favicon.ico" />
      </Head>

      <header className="sticky top-0 z-20">
        <nav className="bg-plb-green py-4 pl-4 pr-2 md:px-6">
          <div className="flex flex-wrap justify-between items-center">
            <Link href="/" className="self-center whitespace-nowrap rounded-md px-2 py-1.5 text-base font-medium text-gray-50 sm:px-3 sm:text-xl hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Home
            </Link>
            <div className="ml-auto flex items-center gap-1 md:order-last md:ml-2 lg:ml-6">
              <HeaderGeneSearch />
              <button
                type="button"
                aria-pressed={darkMode}
                onClick={toggleTheme}
                className="peo-theme-toggle rounded-md border border-white/50 px-2 py-2 text-xs text-white hover:bg-white/10 sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:px-3"
              >
                Dark mode
              </button>
              <button type="button" onClick={() => setMenuOpen(open => !open)} className="md:hidden inline-flex items-center p-1 text-sm text-gray-50 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-200" aria-controls="navbar-default" aria-expanded={menuOpen}>
                <span className="sr-only">{menuOpen ? "Close main menu" : "Open main menu"}</span>
                <svg className="w-6 h-6" aria-hidden="true" fill="currentColor" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path fillRule="evenodd" d="M3 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM3 10a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM3 15a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1z" clipRule="evenodd"></path></svg>
              </button>
            </div>
            <div className={`${menuOpen ? "block" : "hidden"} w-full md:block md:w-auto`} id="navbar-default">
              <ul className="flex flex-col md:flex-row bg-gray-50 md:bg-transparent rounded-xl border border-gray-200 md:border-0 md:space-x-4 lg:space-x-6 py-0 mt-2 md:mt-0">
                {[
                  ["Species", "/species"],
                  ["Organs", "/organs"],
                  ["PFAM", "/interpro"],
                  ["Mapman", "/mapman"],
                  ["Help", "/help"]
                ].map(([title, url]) => (
                  <li key={title} className="hover:bg-gray-200 first:hover:rounded-t-xl last:hover:rounded-b-xl md:hover:bg-inherit">
                    <TextLink
                      href={url}
                      aria-current={pathname === url ? "page" : undefined}
                      onClick={() => setMenuOpen(false)}
                      className="block py-2 px-3 md:p-0 text-gray-700 md:text-gray-50 hover:font-medium md:hover:font-normal hover:no-underline md:hover:underline"
                    >
                      {title}
                    </TextLink>
                  </li>
                ))}
                <li className="relative">
                  <details ref={toolsMenu} onKeyDown={event => {
                    if (event.key === "Escape" && toolsMenu.current?.open) {
                      toolsMenu.current.open = false
                      toolsMenu.current.querySelector("summary")?.focus()
                    }
                  }}>
                    <summary className="cursor-pointer px-3 py-2 text-gray-700 md:p-0 md:text-gray-50">Tools</summary>
                    <div className="z-30 rounded-md bg-white p-2 text-gray-800 shadow-lg md:absolute md:right-0 md:top-full" style={{minWidth:"16rem"}}>
                      <Link href="/tools/expression-atlas" aria-current={pathname === "/tools/expression-atlas" ? "page" : undefined}
                        className="block rounded px-3 py-2 hover:bg-gray-100" onClick={() => {
                          if (toolsMenu.current) toolsMenu.current.open = false
                          setMenuOpen(false)
                        }}>OrthoScape</Link>
                    </div>
                  </details>
                </li>
              </ul>
            </div>
          </div>
        </nav>
        {/* <nav className="sticky w-full bg-plb-green text-white shadow-sm shadow-slate-200">
          <div className="flex flex-row items-end py-4">
            <Link href="/">
              <a className="grow text-2xl font-medium hover:underline active:text-black ml-6 mr-3">
                Omnibus
              </a>
            </Link>
            {[
              ["Species", "/species"],
              ["Organs", "/organs"],
              ["PFAM", "/interpro"],
              ["Mapman", "/mapman"],
            ].map(([title, url]) => (
              <Link href={url} key={title}>
                <a className="text-lg mx-3 last:mr-8 hover:underline active:text-blue-800">
                  {title}
                </a>
              </Link>
            ))}
          </div>
        </nav> */}
      </header>

      <main className={mainClassName}>{children}</main>

      <footer className="mt-auto">
        <div className="text-center px-8 my-3">
          <a
            href="https://plant.tools"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            Mutwil Lab
          </a>{" "}
          🌱 , University of Copenhagen
        </div>
        <div className="text-center px-3 pb-3">
          <p className="text-sm text-stone-500">
            <TextLink href="https://discord.gg/qr8tYYHu7Y" target="_blank" rel="noopener noreferrer">
              Join our discord channel and give us feedback
            </TextLink>
          </p>
        </div>
      </footer>
    </div>
  );
}

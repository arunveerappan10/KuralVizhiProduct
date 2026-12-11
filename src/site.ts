import { useEffect, useState } from 'react'
import { demoSchool } from './auth/accounts'
import type { Site } from './core'

// The school's name and the address students open, as the server is set up. Pages show the demonstration school's
// name until the server answers, and keep it if the server cannot be reached.

const fallback: Site = { school: demoSchool, publicUrl: null }
let loading: Promise<Site> | null = null
let loaded: Site | null = null

function loadSite(): Promise<Site> {
  loading ??= fetch('/api/site', { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() as Promise<Site> : fallback))
    .then((site) => {
      const valid = site && typeof site.school?.name === 'string' && typeof site.school?.nameTa === 'string'
      loaded = valid ? { school: site.school, publicUrl: typeof site.publicUrl === 'string' ? site.publicUrl : null } : fallback
      return loaded
    })
    .catch(() => {
      // Try again on the next page that asks.
      loading = null
      return fallback
    })
  return loading
}

/** The school's name and public address. Fetched once for the whole page. */
export function useSite(): Site {
  const [site, setSite] = useState<Site>(loaded ?? fallback)
  useEffect(() => {
    let active = true
    void loadSite().then((value) => { if (active) setSite(value) })
    return () => { active = false }
  }, [])
  return site
}

/** The school's name in the chosen language. */
export const schoolName = (site: Site, tamil: boolean) => (tamil ? site.school.nameTa : site.school.name)

/** Whether the server runs the fictional demonstration school, rather than a school that named itself. */
export const isDemoSchool = (site: Site) => site.school.name === demoSchool.name

/** Whether an address opens only on the computer it is typed on, such as localhost. */
export function onlyThisComputer(address: string): boolean {
  try {
    const host = new URL(address).hostname.replace(/^\[|\]$/gu, '')
    return host === 'localhost' || host.endsWith('.localhost') || /^127\./u.test(host) || host === '::1' || host === '0.0.0.0'
  } catch {
    return false
  }
}

/** The address people open to sign in: PUBLIC_URL when the server has one, or the address of this page. */
export const siteAddress = (site: Site) => site.publicUrl ?? window.location.origin

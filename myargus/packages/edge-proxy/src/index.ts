// The one place a UI Worker decides how it talks to its self-hosted origin (ADR-012, decision 1 and the
// "Self-hosted-backed UI Worker pattern" of spec issue). Every thin UI Worker imports this, so
// they all behave identically: the browser calls same-origin `/api/*`, the Worker forwards it over a
// Workers VPC service binding, and the tunnel hostname is never public.

export { proxyApi, type ProxyApiOptions } from './proxy-api'
export { withShellHeaders } from './shell-headers'

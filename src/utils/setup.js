import { baseImages } from '../data/baseImages.js'
import { initialState } from '../data/initialState.js'
import { emptyConnection } from './network.js'

// Saving, opening and sharing a setup. Everything that is read here may come from a stranger.

const VERSION = 1
const MAX_LINK_BYTES = 1_000_000

const USER = { name: '', sshKeys: '', passwordHash: '', groups: [], shell: '/bin/bash', homeDir: '', passwordMissing: false }
const LIST_ITEMS = {
  users: USER,
  customRepos: { name: '', url: '', gpgKey: '' },
  systemdUnits: { name: '', contents: '', enabled: false },
  networkConfig: { ...emptyConnection('ethernet'), passwordMissing: false },
}

// Fields the wizard has no screen for are not saved.
const FIELDS = Object.keys(initialState).filter(f => f !== 'currentStep' && !f.startsWith('storage'))

// Whoever controls these can control the machine, so they never travel in a link.
const NOT_IN_LINKS = ['imageAddress', 'logo']

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function isChanged(state) {
  return FIELDS.some(f => !same(state[f], initialState[f]))
}

function withoutPasswords(config) {
  const strip = (item, key) => ({ ...item, [key]: '', passwordMissing: Boolean(item[key] || item.passwordMissing) })
  return {
    ...config,
    users: config.users.map(u => strip(u, 'passwordHash')),
    networkConfig: config.networkConfig.map(c => strip(c, 'password')),
  }
}

function withoutAccess(config) {
  const safe = { ...config, users: config.users.map(u => ({ ...u, sshKeys: '' })) }
  for (const field of NOT_IN_LINKS) safe[field] = initialState[field]
  return safe
}

export function toSetup(state, { step = false, link = false } = {}) {
  let config = withoutPasswords(state)
  if (link) config = withoutAccess(config)
  // The base image is always written, because the default changes with every Fedora release.
  const changed = FIELDS.filter(f => f === 'baseImage' || !same(config[f], initialState[f]))
  return {
    daedalus: VERSION,
    config: Object.fromEntries(changed.map(f => [f, config[f]])),
    ...(step && { step: state.currentStep }),
  }
}

// Keeps what has the same shape as the template and replaces the rest.
function conform(value, template) {
  if (Array.isArray(template)) return Array.isArray(value) ? value.filter(v => typeof v === 'string') : template
  if (template && typeof template === 'object') {
    return Object.fromEntries(Object.entries(template).map(([k, t]) => [k, conform(value?.[k], t)]))
  }
  return typeof value === typeof template ? value : template
}

export function readSetup(setup, { link = false } = {}) {
  if (!setup || typeof setup !== 'object' || !setup.config || typeof setup.config !== 'object' || !Number.isInteger(setup.daedalus)) {
    throw new Error('This is not a Daedalus setup.')
  }
  if (setup.daedalus > VERSION) throw new Error('This setup was made with a newer version of Daedalus.')

  let config = { ...initialState }
  for (const field of FIELDS) {
    const value = setup.config[field]
    if (value === undefined) continue
    if (field === 'logo') {
      if (typeof value === 'string' && value.startsWith('data:image/')) config.logo = value
    } else if (LIST_ITEMS[field]) {
      if (Array.isArray(value)) config[field] = value.map(item => conform(item, LIST_ITEMS[field]))
    } else {
      config[field] = conform(value, initialState[field])
    }
  }
  if (!config.users.length) config.users = initialState.users

  // An image that is no longer in the list still has to be visible in the wizard.
  if (config.baseImage && !baseImages.some(i => i.url === config.baseImage)) {
    config.customBaseImage ||= config.baseImage
    config.baseImage = ''
  }

  if (Number.isInteger(setup.step) && setup.step >= 0 && setup.step < 12) config.currentStep = setup.step
  config = withoutPasswords(config)
  return link ? withoutAccess(config) : config
}

async function pipe(bytes, transform, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    // A small link can unpack to gigabytes.
    if (size > limit) {
      reader.cancel().catch(() => {})
      throw new Error('too large')
    }
    chunks.push(value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

// The part after "#" is never sent to a server.
export async function toLink(state, page) {
  const json = new TextEncoder().encode(JSON.stringify(toSetup(state, { link: true })))
  const packed = await pipe(json, new CompressionStream('deflate-raw'))
  const text = btoa(Array.from(packed, b => String.fromCharCode(b)).join(''))
  return `${page}#setup=${text.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

export async function readLink(hash) {
  let setup
  try {
    const text = hash.slice(hash.indexOf('=') + 1).replace(/-/g, '+').replace(/_/g, '/')
    const packed = Uint8Array.from(atob(text), c => c.charCodeAt(0))
    const json = await pipe(packed, new DecompressionStream('deflate-raw'), MAX_LINK_BYTES)
    setup = JSON.parse(new TextDecoder().decode(json))
  } catch {
    throw new Error('This link is damaged or incomplete. Ask for a new one.')
  }
  return readSetup(setup, { link: true })
}

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/
const PATH_PART = /^[a-z0-9]+([._-]+[a-z0-9]+)*$/
const TAG = /^\w[\w.-]{0,127}$/

// Splits "ghcr.io/name/my-os:latest". Registries only accept lowercase names, so those are fixed here.
function parse(text) {
  const [, name, tag = 'latest'] = (text || '').trim().replace(/^(https?|docker):\/\//, '').match(/^(.*?)(?::([^:/]*))?$/)
  const [host, ...path] = name.toLowerCase().split('/')
  return { host, path, tag }
}

export function imageAddressProblem(text) {
  if (!text?.trim()) return null
  const { host, path, tag } = parse(text)
  if (!HOST.test(host)) return 'Start with the registry, for example ghcr.io.'
  if (host === 'ghcr.io' && path.length < 2) return 'Add your GitHub name and an image name: ghcr.io/your-github-name/my-os'
  if (!path.length || !path.every(p => PATH_PART.test(p))) return 'Use letters, digits, dots and dashes in each part of the name.'
  if (!TAG.test(tag)) return 'The part after ":" is not a valid tag.'
  return null
}

// The full address that machines get updates from, or null when there is none.
export function imageAddress(config) {
  if (!config.imageAddress?.trim() || imageAddressProblem(config.imageAddress)) return null
  const { host, path, tag } = parse(config.imageAddress)
  return `${host}/${path.join('/')}:${tag}`
}

// GitHub's registry is the one the generated workflow can publish to without extra secrets.
export function isOnGitHub(config) {
  return imageAddress(config)?.startsWith('ghcr.io/') ?? false
}

// Without an address there is nowhere to get updates from.
export function updatesAutomatically(config) {
  return config.updateStrategy !== 'disabled' && imageAddress(config) !== null
}

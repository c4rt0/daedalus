import { isKarg, splitList, validConnections } from '../utils/network.js'

// [{ name, contents }] in NetworkManager's keyfile format
export function networkKeyfiles(config) {
  return validConnections(config).filter(c => !isKarg(c)).map(c => ({
    name: `${c.name}.nmconnection`,
    contents: keyfile(c),
  }))
}

export function hasWifi(config) {
  return validConnections(config).some(c => c.type === 'wifi')
}

// Typed arguments first, then the ones from the Networking step.
export function kernelArgs(config) {
  // Quotes keep a value with spaces together, as they do for the kernel.
  const typed = (config.kernelArgs || '').match(/(?:"[^"\n]*"|\S)+/g) || []
  const network = validConnections(config).filter(isKarg).flatMap(ipArgs)
  return [...new Set([...typed, ...network])]
}

function keyfile(conn) {
  const sections = [
    ['connection', [
      ['id', conn.name],
      ['type', conn.type],
      conn.iface && ['interface-name', conn.iface],
    ]],
  ]

  if (conn.type === 'wifi') {
    sections.push(['wifi', [['mode', 'infrastructure'], ['ssid', escapeSsid(conn.ssid)]]])
    if (conn.password) {
      sections.push(['wifi-security', [['key-mgmt', 'wpa-psk'], ['psk', escapeValue(conn.password)]]])
    }
  }

  const dns = splitList(conn.dns)
  const manual = conn.method === 'manual'
  sections.push(
    ['ipv4', [
      ['method', manual ? 'manual' : 'auto'],
      manual && ['address1', conn.address],
      manual && conn.gateway && ['gateway', conn.gateway],
      dns.length && ['dns', `${dns.join(';')};`],
    ]],
    ['ipv6', [['method', 'auto']]],
  )

  return sections
    .map(([name, entries]) => `[${name}]\n${entries.filter(Boolean).map(([k, v]) => `${k}=${v}\n`).join('')}`)
    .join('\n')
}

function escapeValue(text) {
  return text.replace(/\\/g, '\\\\').replace(/^ +/, s => '\\s'.repeat(s.length)).replace(/ +$/, s => '\\s'.repeat(s.length))
}

// NetworkManager also reads an SSID like "1;2;3;" as a list of bytes, so ";" has its own escape.
function escapeSsid(ssid) {
  return escapeValue(ssid.replace(/;/g, '\\;'))
}

// See dracut.cmdline(7)
function ipArgs(conn) {
  const dns = splitList(conn.dns).map(d => `nameserver=${d}`)
  if (conn.method !== 'manual') return [`ip=${conn.iface}:dhcp`, ...dns]
  const [ip, prefix] = conn.address.split('/')
  return [`ip=${ip}::${conn.gateway}:${netmask(Number(prefix))}::${conn.iface}:none`, ...dns]
}

function netmask(prefix) {
  return [0, 8, 16, 24].map(shift => {
    const bits = Math.max(0, Math.min(8, prefix - shift))
    return 256 - 2 ** (8 - bits)
  }).join('.')
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/

export function emptyConnection(type) {
  return {
    type, name: '', iface: '', ssid: '', password: '',
    method: 'auto', address: '', gateway: '', dns: '',
    // Where a wired connection is written: 'keyfile' or 'karg'
    writeAs: 'keyfile',
  }
}

export function splitList(text) {
  return (text || '').split(/[\s,]+/).filter(Boolean)
}

export function isKarg(conn) {
  return conn.type === 'ethernet' && conn.writeAs === 'karg'
}

// Everything that would stop this connection from working, in words for the user.
export function connectionProblems(conn, others = []) {
  const problems = []

  if (isKarg(conn)) {
    if (!conn.iface) problems.push('A kernel argument needs the interface name.')
  } else if (!conn.name) {
    problems.push('Give the connection a name.')
  } else if (!/^[\w.-]+$/.test(conn.name) || conn.name.startsWith('.')) {
    problems.push('The name can use letters, digits, dots, dashes and underscores.')
  } else if (others.some(o => !isKarg(o) && o.name === conn.name)) {
    problems.push('Another connection already has this name.')
  }

  // The kernel's own limit is 15 characters.
  if (conn.iface && !/^[^\s/:]{1,15}$/.test(conn.iface)) problems.push('The interface name is not valid.')

  if (conn.type === 'wifi') {
    if (!conn.ssid) problems.push('Enter the Wi-Fi network name.')
    if (new TextEncoder().encode(conn.ssid).length > 32) problems.push('A Wi-Fi network name has at most 32 bytes.')
    // Without this, a protected network would quietly turn into an open one.
    if (conn.passwordMissing && !conn.password) problems.push('Enter the Wi-Fi password again: it is never saved.')
    if (conn.password && !/^([\x20-\x7e]{8,63}|[0-9a-fA-F]{64})$/.test(conn.password)) {
      problems.push('A Wi-Fi password has 8 to 63 characters, without accents.')
    }
  }

  if (conn.method === 'manual') {
    const [ip, prefix, ...rest] = conn.address.split('/')
    if (!IPV4.test(ip) || !/^([1-9]|[12]\d|3[0-2])$/.test(prefix) || rest.length) {
      problems.push('Write the address with its prefix length, like 192.168.1.10/24.')
    }
    if (conn.gateway && !IPV4.test(conn.gateway)) problems.push('The gateway is not an IPv4 address.')
  }
  if (splitList(conn.dns).some(d => !IPV4.test(d))) problems.push('DNS servers must be IPv4 addresses.')

  return problems
}

// Connections with a problem are left out of the generated files.
export function validConnections(config) {
  const all = config.networkConfig || []
  return all.filter((c, i) => !connectionProblems(c, all.slice(0, i)).length)
}

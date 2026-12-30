// Key types sshd accepts in authorized_keys. Options may come before the type.
const KEY = /(^|\s)(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp(256|384|521)|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com)\s+[A-Za-z0-9+/]+=*(\s|$)/

function keyLines(text) {
  return (text || '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
}

export function parseSshKeys(text) {
  return keyLines(text).filter(line => KEY.test(line))
}

export function invalidSshKeys(text) {
  return keyLines(text).filter(line => !KEY.test(line))
}

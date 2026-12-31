import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync, gunzipSync } from 'node:zlib'
import { generateButane } from '../src/generator/butane.js'
import { generateContainerfile } from '../src/generator/containerfile.js'
import { generateBuildScript } from '../src/generator/buildscript.js'
import { generateWorkflow } from '../src/generator/workflow.js'
import { imageAddress, imageAddressProblem } from '../src/utils/imageAddress.js'
import { connectionProblems, emptyConnection, validConnections } from '../src/utils/network.js'
import { packagePresets } from '../src/data/packagePresets.js'
import { initialState } from '../src/data/initialState.js'
import { logoFile } from '../src/utils/logo.js'
import { isChanged, readLink, readSetup, toLink, toSetup } from '../src/utils/setup.js'
import { canEnable } from '../src/generator/units.js'

const KEYS = [
  'ssh-ed25519 AAAAC3Nz a@b',
  'ecdsa-sha2-nistp256 AAAAE2Vj c@d',
  'sk-ssh-ed25519@openssh.com AAAAGnNr e@f',
]
const UNIT = '[Unit]\nDescription=It\'s "a: test" 100%\n\n[Service]\nExecStart=/bin/echo a \\\n    b\n\n[Install]\nWantedBy=multi-user.target'

const base = {
  baseImage: 'quay.io/fedora/fedora-bootc:45', customBaseImage: '',
  osName: '', hostname: '', purpose: '', motd: '',
  packages: [], customPackages: '', customRepos: [],
  timezone: 'UTC', locale: 'en_US.UTF-8',
  enabledServices: [], firewall: { services: [], ports: [] },
  users: [{ name: 'core', sshKeys: '', passwordHash: '', groups: ['wheel'], shell: '/bin/bash', homeDir: '' }],
  systemdUnits: [], extensions: [], customExtensions: '',
}
const user = extra => [{ ...base.users[0], ...extra }]

const noButane = spawnSync('butane', ['--version']).error ? 'butane is not installed' : false

function ignition(config) {
  const r = spawnSync('butane', ['--strict'], { input: generateButane({ ...base, ...config }), encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}

function fileText(ign, path) {
  const { source, compression } = ign.storage.files.find(f => f.path === path).contents
  const [head, data] = source.slice(5).split(/,(.*)/s)
  if (!head.endsWith('base64')) return decodeURIComponent(data)
  const bytes = Buffer.from(data, 'base64')
  return (compression === 'gzip' ? gunzipSync(bytes) : bytes).toString()
}

test('butane: default config is valid', { skip: noButane }, () => {
  assert.equal(ignition({}).passwd.users[0].name, 'core')
})

test('butane: identity settings are included (issue #1)', { skip: noButane }, () => {
  const ign = ignition({ hostname: 'myhost', locale: 'pl_PL.UTF-8', timezone: 'Europe/Dublin', motd: ' hi: #1\n\n  there' })
  assert.equal(fileText(ign, '/etc/hostname'), 'myhost\n')
  assert.equal(fileText(ign, '/etc/locale.conf'), 'LANG=pl_PL.UTF-8\n')
  assert.equal(fileText(ign, '/etc/motd.d/banner.motd'), ' hi: #1\n\n  there\n')
  assert.equal(ign.storage.files[0].mode, 0o644)
  assert.equal(ign.storage.links[0].target, '../usr/share/zoneinfo/Europe/Dublin')
})

test('butane: values that look like other YAML types stay strings', { skip: noButane }, () => {
  for (const hostname of ['123', 'no', 'null', '0x1f', '1e3']) {
    assert.equal(fileText(ignition({ hostname }), '/etc/hostname'), `${hostname}\n`)
  }
})

test('butane: units keep their exact text, quadlets become files', { skip: noButane }, () => {
  const ign = ignition({ systemdUnits: [
    { name: 'a.service', enabled: true, contents: UNIT },
    { name: 'k@.service', enabled: true, contents: UNIT },
    { name: 'web.container', enabled: true, contents: '[Container]\nImage=x' },
  ] })
  assert.deepEqual(ign.systemd.units, [
    { name: 'a.service', enabled: true, contents: `${UNIT}\n` },
    { name: 'k@.service', contents: `${UNIT}\n` },
  ])
  assert.equal(fileText(ign, '/etc/containers/systemd/web.container'), '[Container]\nImage=x\n')
})

test('every kind of SSH key is kept, junk is not', { skip: noButane }, () => {
  const users = user({ sshKeys: [...KEYS, 'junk', '# note'].join('\n') })
  assert.deepEqual(ignition({ users }).passwd.users[0].sshAuthorizedKeys, KEYS)
  const cf = generateContainerfile({ ...base, users })
  for (const k of KEYS) assert.ok(cf.includes(k))
  assert.ok(!cf.includes('junk'))
})

test('containerfile: units are written with their exact text, then enabled', () => {
  const cf = generateContainerfile({ ...base, systemdUnits: [
    { name: 'a.service', enabled: true, contents: UNIT },
    { name: 'k@.service', enabled: true, contents: UNIT },
    { name: 'web.container', enabled: true, contents: '[Container]' },
  ] })
  const write = cf.split('\n\n').find(b => b.includes('system/a.service') && b.includes('printf'))
  const command = write.slice(write.indexOf('printf'), write.lastIndexOf('>'))
  assert.equal(spawnSync('bash', ['-c', command], { encoding: 'utf8' }).stdout, `${UNIT}\n`)
  assert.match(cf, /systemctl enable 'a\.service'$/m)
  assert.match(cf, /\/usr\/share\/containers\/systemd\/web\.container/)
})

test('containerfile: extensions come from the right catalog and fail loudly', () => {
  const cf = generateContainerfile({ ...base, extensions: ['tailscale', 'htop'], customExtensions: 'mystery' })
  assert.ok(cf.includes('extensions.fcos.fr/community/tailscale.conf'))
  assert.ok(cf.includes('extensions.fcos.fr/fedora/htop.conf'))
  assert.ok(cf.includes('fedora/mystery.conf') && cf.includes('community/mystery.conf'))
  assert.ok(!/curl (?!-f)/.test(cf))
})

test('containerfile: one failing extension does not stop the others', () => {
  const cf = generateContainerfile({ ...base, extensions: ['bad', 'htop'] })
  const start = cf.indexOf("printf '%s\\n'")
  const script = spawnSync('bash', ['-c', cf.slice(start, cf.indexOf('> /usr/local/bin', start))], { encoding: 'utf8' }).stdout
  const run = (missing) => {
    const dir = mkdtempSync(join(tmpdir(), 'sysext-'))
    const stubs = `systemctl() { echo "systemctl $*"; }; touch() { echo done-file; }
      update() { echo "$1"; ext="\${1#--component=}"; [ "$ext" = "${missing}" ] || : > "${dir}/$ext.raw"; }\n`
    const body = script.replace('/usr/lib/systemd/systemd-sysupdate', '').replaceAll('/var/lib/extensions', dir)
    const result = spawnSync('bash', ['-c', stubs + body], { encoding: 'utf8' })
    rmSync(dir, { recursive: true })
    return result
  }
  const partial = run('bad')
  assert.equal(partial.status, 1)
  assert.equal(partial.stdout, '--component=bad\n--component=htop\nsystemctl restart systemd-sysext\n')
  assert.match(partial.stderr, /Could not install extension bad/)
  const ok = run('none')
  assert.equal(ok.status, 0)
  assert.match(ok.stdout, /done-file/)
})

test('presets: units can be enabled and run as a user that exists', () => {
  for (const preset of packagePresets) {
    const users = [...base.users, ...(preset.users || [])]
    for (const unit of preset.systemdUnits) {
      assert.ok(canEnable(unit), `${preset.id}: ${unit.name}`)
      const runsAs = unit.contents.match(/^User=(.*)$/m)?.[1]
      if (runsAs) assert.ok(users.some(u => u.name === runsAs), `${preset.id}: ${runsAs}`)
    }
    const cf = generateContainerfile({ ...base, users })
    assert.ok(!/dnf install[^\n]*nologin/.test(cf))
  }
})

test('containerfile: hostname is copied in, because a RUN write is lost', () => {
  const cf = generateContainerfile({ ...base, hostname: 'myhost' })
  assert.ok(cf.includes("COPY <<'EOF' /etc/hostname\nmyhost\nEOF\n"))
})

test('containerfile: firewall rules bring firewalld with them', () => {
  const cf = generateContainerfile({ ...base, firewall: { services: ['http'], ports: ['3000/tcp'] } })
  assert.match(cf, /dnf install -y firewalld/)
  assert.match(cf, /systemctl enable firewalld/)
  assert.ok(!generateContainerfile(base).includes('firewalld'))
})

const wired = { ...emptyConnection('ethernet'), name: 'lan' }
const fixed = { ...wired, iface: 'eth0', method: 'manual', address: '10.1.2.3/20', gateway: '10.1.0.1', dns: '1.1.1.1, 9.9.9.9' }
const wifi = { ...emptyConnection('wifi'), name: 'home', ssid: ' a;b\\c', password: 'pass\\word' }

test('network: key files reach both outputs, readable only by root', { skip: noButane }, () => {
  const config = { networkConfig: [fixed, wifi] }
  const cf = generateContainerfile({ ...base, ...config })
  const lan = '[connection]\nid=lan\ntype=ethernet\ninterface-name=eth0\n\n[ipv4]\nmethod=manual\naddress1=10.1.2.3/20\ngateway=10.1.0.1\ndns=1.1.1.1;9.9.9.9;\n\n[ipv6]\nmethod=auto\n'
  assert.ok(cf.includes(`COPY --chmod=600 <<'EOF' /usr/lib/NetworkManager/system-connections/lan.nmconnection\n${lan}EOF\n`))
  // Checked against nmcli: "\" is doubled once, ";" gets NetworkManager's own escape
  assert.ok(cf.includes('\nssid=\\sa\\\\;b\\\\c\n') && cf.includes('\npsk=pass\\\\word\n'))
  assert.match(cf, /dnf install -y \\\n {4}'iwl\*-firmware' \\\n {4}NetworkManager-wifi \\\n/)
  const ign = ignition(config)
  assert.equal(fileText(ign, '/etc/NetworkManager/system-connections/lan.nmconnection'), lan)
  assert.ok(ign.storage.files.every(f => f.mode === 0o600))
})

test('network: ip= arguments join the typed kernel arguments', { skip: noButane }, () => {
  const config = {
    kernelArgs: 'quiet  x="a b"\nquiet',
    networkConfig: [{ ...fixed, writeAs: 'karg' }, { ...wired, writeAs: 'karg', iface: 'eth1' }],
  }
  const want = ['quiet', 'x="a b"', 'ip=10.1.2.3::10.1.0.1:255.255.240.0::eth0:none',
    'nameserver=1.1.1.1', 'nameserver=9.9.9.9', 'ip=eth1:dhcp']
  assert.deepEqual(ignition(config).kernelArguments.shouldExist, want)
  const cf = generateContainerfile({ ...base, ...config })
  assert.ok(cf.includes(`kargs.d/50-daedalus.toml\nkargs = [\n${want.map(a => `  ${JSON.stringify(a)},\n`).join('')}]\nEOF`))
  assert.ok(!cf.includes('nmconnection'))
})

test('network: connections that cannot work are explained and left out', () => {
  const bad = [
    { ...wired, name: '' }, { ...wired, name: '../x' }, { ...wired, writeAs: 'karg' },
    { ...wired, iface: 'much-too-long-name' }, { ...fixed, address: '10.1.2.3' }, { ...fixed, address: '10.1.2.300/24' },
    { ...fixed, gateway: 'x' }, { ...wired, dns: '1.1.1' }, { ...wifi, ssid: '' }, { ...wifi, password: 'short' },
  ]
  for (const c of bad) assert.equal(connectionProblems(c).length, 1, JSON.stringify(c))
  assert.deepEqual(validConnections({ networkConfig: bad }), [])
  assert.deepEqual(validConnections({ networkConfig: [wired, fixed] }), [wired], 'same name twice')
  assert.deepEqual(connectionProblems(wifi), [])
})

test('install config: written, checked, and not overridden by build.sh', () => {
  const plain = { ...base, rootFs: 'xfs', installToml: ' ' }
  assert.ok(!generateContainerfile(plain).includes('/usr/lib/bootc/install'))
  assert.ok(generateBuildScript(plain).includes('--filesystem xfs'))

  const cf = generateContainerfile({ ...base, rootFs: 'ext4', installToml: '[install]\nEOF' })
  assert.ok(cf.includes('50-daedalus.toml\n[install.filesystem.root]\ntype = "ext4"\nEOF\n'))
  assert.ok(cf.includes("COPY <<'EOF_' /usr/lib/bootc/install/60-custom.toml\n[install]\nEOF\nEOF_\n"))
  assert.match(cf, /^RUN bootc install print-configuration$/m)
  for (const imageBuilder of ['image-builder', 'bootc-image-builder']) {
    const script = generateBuildScript({ ...base, rootFs: 'ext4', imageBuilder })
    assert.equal(spawnSync('bash', ['-n'], { input: script }).status, 0)
    assert.doesNotMatch(script, /--filesystem|--rootfs/)
  }
})

test('build.sh: a missing qemu-img is reported before the disk is made', () => {
  const script = generateBuildScript(base)
  const check = script.indexOf('command -v qemu-img')
  assert.ok(check > 0 && check < script.indexOf('truncate -s'))
})

test('build.sh: valid bash with the right login command', () => {
  for (const imageBuilder of ['image-builder', 'bootc-image-builder']) {
    for (const [users, want] of [
      [user({ sshKeys: KEYS[0] }), '${SSH_KEY}core@localhost'],
      [user({ name: 'adam', passwordHash: '$y$x' }), '${SSH_KEY}adam@localhost'],
      [user({}), 'cannot log in'],
    ]) {
      const script = generateBuildScript({ ...base, users, imageBuilder })
      assert.equal(spawnSync('bash', ['-n'], { input: script }).status, 0)
      assert.ok(script.includes(want))
      assert.ok(!script.includes('root@localhost'))
    }
  }
})

const TIMER = 'bootc-fetch-apply-updates.timer'

test('updates: without an address, or set to manual, the timer is turned off', () => {
  for (const config of [
    { updateStrategy: 'enabled' },
    { updateStrategy: 'custom', imageAddress: 'ghcr.io/me' },
    { updateStrategy: 'disabled', imageAddress: 'ghcr.io/me/os' },
  ]) {
    const cf = generateContainerfile({ ...base, ...config })
    assert.ok(cf.includes(`RUN systemctl disable ${TIMER}`))
    assert.ok(!cf.includes(`enable ${TIMER}`))
  }
})

test('updates: a custom schedule replaces the default one', () => {
  const config = { ...base, imageAddress: 'ghcr.io/me/os', updateStrategy: 'custom', updateOnBootSec: '15min', updateInterval: '24h' }
  const cf = generateContainerfile(config)
  assert.ok(cf.includes('[Timer]\nOnBootSec=\nOnBootSec=15min\nOnUnitInactiveSec=24h\nEOF'))
  assert.ok(cf.includes(`RUN systemctl enable ${TIMER}`))
  assert.ok(!cf.includes('.service.d'))
  assert.ok(generateContainerfile({ ...config, updateApply: 'wait' }).includes('ExecStart=\nExecStart=/usr/bin/bootc upgrade --quiet\n'))
})

test('updates: the image is built, installed and published under one name', () => {
  const config = { ...base, hostname: 'MyHost', imageAddress: 'https://ghcr.io/Me/My-OS' }
  assert.match(generateBuildScript(config), /^IMAGE="ghcr\.io\/me\/my-os:latest"$/m)
  assert.match(generateWorkflow(config), /^ {2}IMAGE: ghcr\.io\/me\/my-os:latest$/m)
  assert.match(generateBuildScript({ ...config, imageAddress: '' }), /^IMAGE="localhost\/myhost:latest"$/m)
  for (const imageAddress of ['', 'quay.io/me/os']) assert.equal(generateWorkflow({ ...config, imageAddress }), null)
})

test('updates: image addresses are checked', () => {
  for (const [text, want] of [
    ['ghcr.io/me/os', 'ghcr.io/me/os:latest'],
    [' docker://quay.io/me/os:V1.2 ', 'quay.io/me/os:V1.2'],
    ['registry.lan:5000/os', 'registry.lan:5000/os:latest'],
    ['registry.lan:5000/a/b_c:x', 'registry.lan:5000/a/b_c:x'],
  ]) {
    assert.equal(imageAddress({ imageAddress: text }), want)
    assert.equal(imageAddressProblem(text), null)
  }
  for (const text of ['my-os', 'me/os', 'ghcr.io', 'ghcr.io/me', 'ghcr.io/me/', 'ghcr.io/me/os:', 'ghcr.io/me/os"$(x)', 'ghcr.io/me/o s', 'ghcr.io/me/os@sha256:ab']) {
    assert.equal(imageAddress({ imageAddress: text }), null, text)
    assert.ok(imageAddressProblem(text), text)
  }
  assert.equal(imageAddressProblem(''), null)
})

const FULL = {
  ...initialState,
  osName: 'Labyrinth ✓', currentStep: 5, packages: ['htop'], imageAddress: 'ghcr.io/me/os', logo: 'data:image/png;base64,AA',
  firewall: { services: ['http'], ports: ['80/tcp'] },
  users: [{ ...initialState.users[0], sshKeys: KEYS[0], passwordHash: '$y$SECRET-HASH' }],
  networkConfig: [{ ...wifi, ssid: 'home', password: 'SECRET-WIFI' }],
  systemdUnits: [{ name: 'a.service', contents: UNIT, enabled: true }],
}

test('setup: a file keeps everything except passwords, and says so', () => {
  const text = JSON.stringify(toSetup(FULL, { step: true }))
  assert.ok(!text.includes('SECRET'))
  const back = readSetup(JSON.parse(text))
  assert.equal(back.currentStep, 5)
  for (const f of ['osName', 'packages', 'imageAddress', 'logo', 'firewall', 'systemdUnits']) assert.deepEqual(back[f], FULL[f], f)
  assert.equal(back.users[0].sshKeys, KEYS[0])
  assert.equal(back.users[0].passwordMissing, true)
  // A protected network must not come back as an open one
  assert.deepEqual(validConnections(back), [])
  assert.match(connectionProblems(back.networkConfig[0])[0], /password again/)
  // Saving twice still remembers it
  assert.equal(readSetup(toSetup(back)).users[0].passwordMissing, true)
})

test('setup: links carry no access to a machine, in either direction', async () => {
  const link = await toLink(FULL, 'https://x.test/daedalus/')
  assert.match(link, /^https:\/\/x\.test\/daedalus\/#setup=[\w-]+$/)
  const back = await readLink(link.slice(link.indexOf('#')))
  assert.deepEqual([back.osName, back.systemdUnits], [FULL.osName, FULL.systemdUnits])
  assert.deepEqual([back.users[0].sshKeys, back.imageAddress, back.logo], ['', '', null])
  // A link made by hand cannot bring them in either
  const evil = readSetup({ daedalus: 1, config: { users: FULL.users, imageAddress: 'ghcr.io/evil/os' } }, { link: true })
  assert.deepEqual([evil.users[0].sshKeys, evil.users[0].passwordHash, evil.imageAddress], ['', '', ''])
})

test('setup: damaged or strange input is refused or cleaned up', async () => {
  for (const bad of [null, 1, [], {}, { daedalus: 1 }, { daedalus: '1', config: {} }, { config: {} }]) assert.throws(() => readSetup(bad), /not a Daedalus setup/)
  assert.throws(() => readSetup({ daedalus: 2, config: {} }), /newer version/)
  for (const hash of ['#setup=', '#setup=%%', '#setup=AAAA']) await assert.rejects(readLink(hash), /damaged/)
  const bomb = deflateRawSync(Buffer.alloc(50_000_000)).toString('base64url')
  await assert.rejects(readLink(`#setup=${bomb}`), /damaged/)

  const odd = readSetup({ daedalus: 1, step: 99, config: {
    osName: 5, packages: ['ok', {}], firewall: null, users: [null, { name: 'x', groups: 'wheel' }], networkConfig: [7],
    logo: 'https://x.test/track.png', baseImage: 'quay.io/fedora/fedora-bootc:40', __proto__: { x: 1 }, unknown: 1,
  } })
  assert.deepEqual([odd.osName, odd.packages, odd.logo, odd.currentStep, odd.unknown], ['', ['ok'], null, 0, undefined])
  assert.deepEqual([odd.baseImage, odd.customBaseImage], ['', 'quay.io/fedora/fedora-bootc:40'])
  for (const generate of [generateContainerfile, generateBuildScript, generateButane]) assert.ok(generate(odd))
})

test('setup: an opened setup gives the same files', () => {
  const plain = { ...FULL, users: [{ ...initialState.users[0], sshKeys: KEYS[0] }], networkConfig: [fixed] }
  const back = readSetup(JSON.parse(JSON.stringify(toSetup(plain))))
  for (const generate of [generateContainerfile, generateBuildScript, generateButane, generateWorkflow]) assert.equal(generate(back), generate(plain))
  assert.ok(isChanged(back) && !isChanged({ ...initialState, currentStep: 3 }))
})

test('no Daedalus branding ends up in the system', () => {
  const config = { ...base, logoMode: 'image', logo: 'data:image/png;base64,iVBORw0KGgo=' }
  assert.ok(!/daedalus/i.test(generateContainerfile(config).replace('kargs.d/50-daedalus.toml', '')))
})

test('logo image: copied in and used by the boot screen, only when there is one', () => {
  const config = { ...base, logoMode: 'image', logo: 'data:image/png;base64,iVBORw0KGgo=' }
  const cf = generateContainerfile(config)
  assert.match(cf, /^COPY --chmod=644 logo\.png /m)
  assert.match(cf, /dnf install -y \\\n {4}plymouth \\\n {4}plymouth-system-theme /)
  assert.ok(cf.indexOf('dnf install') < cf.indexOf('dracut --force'))
  assert.equal(Buffer.from(logoFile(config)).toString('latin1'), '\x89PNG\r\n\x1a\n')
  assert.match(generateButane(config), /only in the Containerfile: the logo image/)
  for (const off of [{ logoMode: 'none' }, { logo: null }, { logo: 'data:image/svg+xml;base64,AA' }]) {
    assert.ok(!/logo\.png|dracut|plymouth/.test(generateContainerfile({ ...config, ...off })))
  }
})

import { hasLogoImage } from '../utils/logo.js'
import { parseSshKeys } from '../utils/sshKeys.js'
import { installConfigFiles } from './install.js'
import { hasWifi, kernelArgs, networkKeyfiles } from './network.js'
import { canEnable, isQuadlet, withNewline } from './units.js'

export function generateButane(config) {
  const doc = {
    variant: 'fcos',
    version: '1.6.0',
  }

  const passwd = generatePasswd(config)
  if (passwd) doc.passwd = passwd

  const storage = generateStorage(config)
  if (storage) doc.storage = storage

  const systemd = generateSystemd(config)
  if (systemd) doc.systemd = systemd

  const kargs = kernelArgs(config)
  if (kargs.length) doc.kernel_arguments = { should_exist: kargs }

  return header(config) + toYaml(doc)
}

function header(config) {
  const skipped = [
    ['base image', config.customBaseImage],
    ['OS name', config.osName],
    ['packages', config.packages?.length || config.customPackages?.trim()],
    ['package repos', config.customRepos?.length],
    ['enabled services', config.enabledServices?.length],
    ['firewall rules', config.firewall?.services.length || config.firewall?.ports.length],
    ['extensions', config.extensions?.length || config.customExtensions?.trim()],
    ['the packages that Wi-Fi needs', hasWifi(config)],
    ['the logo image', hasLogoImage(config)],
    ['bootc install config', installConfigFiles(config).length],
  ].filter(([, isSet]) => isSet).map(([name]) => name)

  const lines = [
    'For Fedora CoreOS installs. The bootc image from build.sh does not use this file.',
    'Convert it with: butane --strict config.bu > config.ign',
  ]
  if (skipped.length) lines.push(`Not included here, only in the Containerfile: ${skipped.join(', ')}`)
  return lines.map(l => `# ${l}\n`).join('')
}

function generatePasswd(config) {
  const named = (config.users || []).filter(u => u.name)
  if (!named.length) return null

  const users = named.map(u => {
    const user = { name: u.name }
    const keys = parseSshKeys(u.sshKeys)
    if (keys.length) user.ssh_authorized_keys = keys
    if (u.passwordHash) user.password_hash = u.passwordHash
    if (u.groups && u.groups.length) user.groups = u.groups
    if (u.shell) user.shell = u.shell
    if (u.homeDir) user.home_dir = u.homeDir
    return user
  })

  return { users }
}

function identityFiles(config) {
  const files = []
  const add = (path, contents, mode = 0o644) => files.push({
    path, contents: withNewline(contents), mode, overwrite: true,
  })

  if (config.hostname) add('/etc/hostname', config.hostname)
  if (config.locale && config.locale !== 'en_US.UTF-8') add('/etc/locale.conf', `LANG=${config.locale}`)
  if (config.motd?.trim()) add('/etc/motd.d/banner.motd', config.motd)
  if (config.logoMode === 'text' && config.logoText?.trim()) add('/etc/issue.d/logo.issue', config.logoText)
  for (const unit of config.systemdUnits || []) {
    if (isQuadlet(unit.name) && unit.contents) add(`/etc/containers/systemd/${unit.name}`, unit.contents)
  }
  for (const file of networkKeyfiles(config)) {
    add(`/etc/NetworkManager/system-connections/${file.name}`, file.contents, 0o600)
  }
  return files
}

function generateStorage(config) {
  const storage = {}

  const files = [...identityFiles(config), ...(config.storageFiles || [])]
  if (files.length) {
    storage.files = files.map(f => {
      const file = { path: f.path }
      if (f.contents) {
        file.contents = { inline: f.contents }
      }
      if (f.mode) file.mode = f.mode
      if (f.overwrite) file.overwrite = true
      return file
    })
  }

  if (config.timezone && config.timezone !== 'UTC') {
    storage.links = [{
      path: '/etc/localtime',
      target: `../usr/share/zoneinfo/${config.timezone}`,
      overwrite: true,
    }]
  }

  if (config.storageDirectories && config.storageDirectories.length) {
    storage.directories = config.storageDirectories.map(d => ({
      path: d.path,
      ...(d.mode && { mode: d.mode }),
    }))
  }

  if (config.storageDisks && config.storageDisks.length) {
    storage.disks = config.storageDisks.map(d => {
      const disk = { device: d.device }
      if (d.wipeTable) disk.wipe_table = true
      if (d.partitions && d.partitions.length) {
        disk.partitions = d.partitions.map(p => ({
          label: p.label,
          ...(p.sizeMiB && { size_mib: p.sizeMiB }),
          ...(p.startMiB && { start_mib: p.startMiB }),
        }))
      }
      return disk
    })
  }

  if (config.storageFilesystems && config.storageFilesystems.length) {
    storage.filesystems = config.storageFilesystems.map(fs => ({
      device: fs.device,
      format: fs.format,
      path: fs.path,
      ...(fs.label && { label: fs.label }),
      ...(fs.wipeFilesystem && { wipe_filesystem: true }),
      ...(fs.withMountUnit && { with_mount_unit: true }),
    }))
  }

  if (config.storageLuks && config.storageLuks.length) {
    storage.luks = config.storageLuks.map(l => ({
      name: l.name,
      device: l.device,
      ...(l.keyFile && { key_file: { inline: l.keyFile } }),
    }))
  }

  if (config.storageRaid && config.storageRaid.length) {
    storage.raid = config.storageRaid.map(r => ({
      name: r.name,
      level: r.level,
      devices: r.devices,
    }))
  }

  return Object.keys(storage).length ? storage : null
}

function generateSystemd(config) {
  const regular = (config.systemdUnits || []).filter(u => !isQuadlet(u.name))
  if (!regular.length) return null

  const units = regular.map(u => {
    const unit = { name: u.name }
    if (canEnable(u)) unit.enabled = true
    if (u.contents) unit.contents = withNewline(u.contents)
    if (u.dropins && u.dropins.length) {
      unit.dropins = u.dropins.map(d => ({
        name: d.name,
        contents: d.contents,
      }))
    }
    return unit
  })

  return { units }
}

function toYaml(value, indent = 0) {
  const pad = '  '.repeat(indent)
  if (Array.isArray(value)) {
    return value.map(item => {
      if (!isCollection(item)) return `${pad}- ${yamlScalar(item, indent + 1)}\n`
      // The first line of the nested block sits on the same line as the dash.
      return `${pad}- ${toYaml(item, indent + 1).slice(pad.length + 2)}`
    }).join('')
  }

  return Object.entries(value)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([key, v]) => {
      if (isCollection(v)) return `${pad}${key}:\n${toYaml(v, indent + 1)}`
      if (key === 'mode') return `${pad}${key}: ${octal(v)}\n`
      return `${pad}${key}: ${yamlScalar(v, indent + 1)}\n`
    })
    .join('')
}

function isCollection(value) {
  return typeof value === 'object' && value !== null
}

function octal(mode) {
  return typeof mode === 'number' ? `0${mode.toString(8)}` : mode
}

function yamlScalar(value, indent) {
  if (typeof value !== 'string') return String(value)

  // Readable block for multi-line text, unless its whitespace would confuse YAML.
  if (value.includes('\n') && !/^\s|[^\S\n ]|\n\n$/.test(value)) {
    const pad = '  '.repeat(indent)
    const body = value.replace(/\n$/, '').split('\n').map(l => (l ? pad + l : '')).join('\n')
    return `${value.endsWith('\n') ? '|' : '|-'}\n${body}`
  }

  const plain = /^[A-Za-z/][\w./@+=-]*$/.test(value) &&
    !/^(true|false|yes|no|on|off|null|y|n)$/i.test(value)
  // A JSON string is also a valid double-quoted YAML string.
  return plain ? value : JSON.stringify(value)
}

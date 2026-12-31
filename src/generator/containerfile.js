import { extensionRepo } from '../data/extensions.js'
import { updatesAutomatically } from '../utils/imageAddress.js'
import { hasLogoImage } from '../utils/logo.js'
import { parseSshKeys } from '../utils/sshKeys.js'
import { installConfigFiles } from './install.js'
import { hasWifi, kernelArgs, networkKeyfiles } from './network.js'
import { canEnable, isQuadlet } from './units.js'

export function generateContainerfile(config) {
  const sections = [
    generateFrom(config),
    generateLabels(config),
    generateHostname(config),
    generateTimezone(config),
    generateLocale(config),
    generateRepos(config),
    generatePackages(config),
    generateUnits(config),
    generateServices(config),
    generateFirewall(config),
    generateNetwork(config),
    generateKernelArgs(config),
    generateInstallConfig(config),
    generateUsers(config),
    generateAutoUpdates(config),
    generateExtensions(config),
    generateMotd(config),
    generateLogoText(config),
    generateLogoImage(config),
  ]

  return sections.filter(Boolean).join('\n\n') + '\n'
}

function generateFrom(config) {
  const image = config.customBaseImage || config.baseImage
  return `FROM ${image}`
}

function generateLabels(config) {
  const lines = []
  if (config.osName) {
    lines.push(`LABEL org.opencontainers.image.title="${config.osName}"`)
    lines.push(`RUN sed -i 's/PRETTY_NAME=.*/PRETTY_NAME="${config.osName}"/' /etc/os-release`)
  }
  if (config.purpose) {
    lines.push(`LABEL org.opencontainers.image.description="${config.purpose}"`)
  }
  return lines.length ? lines.join('\n') : null
}

function generateHostname(config) {
  if (!config.hostname) return null
  // Not RUN: builders mount their own /etc/hostname during RUN, so the write would be lost.
  return copyFile('/etc/hostname', `${config.hostname}\n`)
}

function generateTimezone(config) {
  if (!config.timezone || config.timezone === 'UTC') return null
  return `RUN ln -sf /usr/share/zoneinfo/${config.timezone} /etc/localtime`
}

function generateLocale(config) {
  if (!config.locale || config.locale === 'en_US.UTF-8') return null
  return `RUN echo "LANG=${config.locale}" > /etc/locale.conf`
}

function generateRepos(config) {
  if (!config.customRepos.length) return null
  const blocks = config.customRepos.map(repo => {
    const lines = [
      `[${repo.name}]`,
      `name=${repo.name}`,
      `baseurl=${repo.url}`,
      `enabled=1`,
    ]
    if (repo.gpgKey) {
      lines.push(`gpgcheck=1`, `gpgkey=${repo.gpgKey}`)
    } else {
      lines.push(`gpgcheck=0`)
    }
    const content = lines.map(l => `    echo '${l}'`).join(' && \\\n')
    return `RUN { \\\n${content}; \\\n    } > /etc/yum.repos.d/${repo.name}.repo`
  })
  return blocks.join('\n\n')
}

function generatePackages(config) {
  const allPkgs = [...config.packages]
  if (config.customPackages) {
    const custom = config.customPackages
      .split(/[\s,]+/)
      .map(p => p.trim())
      .filter(Boolean)
    allPkgs.push(...custom)
  }
  const shells = (config.users || [])
    .map(u => u.shell)
    .filter(s => s && !['/bin/bash', '/bin/sh', '/sbin/nologin'].includes(s))
    .map(s => s.split('/').pop())
  shells.forEach(s => { if (!allPkgs.includes(s)) allPkgs.push(s) })
  if (hasFirewallRules(config)) allPkgs.push('firewalld')
  // The base images leave out the firmware for Intel cards. Its package names differ per release.
  if (hasWifi(config)) allPkgs.push('NetworkManager-wifi', "'iwl*-firmware'")
  // The base images have no boot screen.
  if (hasLogoImage(config)) allPkgs.push('plymouth', 'plymouth-system-theme')
  if (!allPkgs.length) return null

  const unique = [...new Set(allPkgs)].sort()
  if (unique.length === 1) {
    return `RUN dnf install -y ${unique[0]} && dnf clean all`
  }
  const pkgLines = unique.map(p => `    ${p}`).join(' \\\n')
  return `RUN dnf install -y \\\n${pkgLines} \\\n    && dnf clean all`
}

// Base images do not ship firewalld, so rules need the package and the service.
function hasFirewallRules(config) {
  return config.firewall.services.length > 0 || config.firewall.ports.length > 0
}

function generateServices(config) {
  const services = [...config.enabledServices]
  if (hasFirewallRules(config)) services.push('firewalld')
  if (!services.length) return null
  return `RUN systemctl enable ${[...new Set(services)].join(' ')}`
}

function generateFirewall(config) {
  const cmds = []
  for (const svc of config.firewall.services) {
    cmds.push(`firewall-offline-cmd --add-service=${svc}`)
  }
  for (const port of config.firewall.ports) {
    cmds.push(`firewall-offline-cmd --add-port=${port}`)
  }
  if (!cmds.length) return null
  if (cmds.length === 1) return `RUN ${cmds[0]}`
  return `RUN ${cmds.join(' \\\n    && ')}`
}

function generateNetwork(config) {
  // NetworkManager ignores key files that other users can read.
  return networkKeyfiles(config)
    .map(f => copyFile(`/usr/lib/NetworkManager/system-connections/${f.name}`, f.contents, '600'))
    .join('\n\n')
}

function generateKernelArgs(config) {
  const args = kernelArgs(config)
  if (!args.length) return null
  // A JSON string is also a valid TOML string.
  const list = args.map(a => `  ${JSON.stringify(a)},\n`).join('')
  return copyFile('/usr/lib/bootc/kargs.d/50-daedalus.toml', `kargs = [\n${list}]\n`)
}

function generateInstallConfig(config) {
  const files = installConfigFiles(config)
  if (!files.length) return null
  return [
    ...files.map(f => copyFile(`/usr/lib/bootc/install/${f.name}`, f.contents)),
    '# Stop here if bootc cannot read the install config\nRUN bootc install print-configuration',
  ].join('\n\n')
}

function copyFile(path, contents, mode) {
  let end = 'EOF'
  while (contents.split('\n').includes(end)) end += '_'
  return `COPY ${mode ? `--chmod=${mode} ` : ''}<<'${end}' ${path}\n${contents}${end}`
}

function generateUsers(config) {
  const users = (config.users || []).filter(u => u.name)
  if (!users.length) return null

  const hasWheel = users.some(u => (u.groups || []).includes('wheel'))

  const blocks = users.map(user => {
    const cmds = []
    const groups = (user.groups || []).filter(g => g && g !== 'sudo')
    const shell = user.shell || '/bin/bash'
    const groupArg = groups.length ? ` -G ${groups.join(',')}` : ''
    cmds.push(`useradd -m${groupArg} -s ${shell} ${user.name}`)

    const pubKeys = parseSshKeys(user.sshKeys)
    if (pubKeys.length) {
      const home = user.name === 'root' ? '/root' : `/var/home/${user.name}`
      cmds.push(`mkdir -p ${home}/.ssh`)
      const echoLines = pubKeys.map(k => `echo '${escapeShell(k)}'`).join(' && \\\n    ')
      cmds.push(`{ ${echoLines}; } > ${home}/.ssh/authorized_keys`)
      cmds.push(`chmod 700 ${home}/.ssh`)
      cmds.push(`chmod 600 ${home}/.ssh/authorized_keys`)
      cmds.push(`chown -R ${user.name}:${user.name} ${home}/.ssh`)
    }

    if (user.passwordHash) {
      cmds.push(`echo '${user.name}:${escapeShell(user.passwordHash)}' | chpasswd -e`)
    }

    return `RUN ${cmds.join(' && \\\n    ')}`
  })

  if (hasWheel) {
    blocks.push(`RUN echo '%wheel ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/wheel-nopasswd && \\\n    chmod 440 /etc/sudoers.d/wheel-nopasswd`)
  }

  return blocks.join('\n\n')
}

function generateUnits(config) {
  const units = (config.systemdUnits || []).filter(u => u.name && u.contents)
  if (!units.length) return null

  const blocks = units.map(u => {
    const dir = isQuadlet(u.name) ? '/usr/share/containers/systemd' : '/usr/lib/systemd/system'
    const lines = u.contents.replace(/\n$/, '').split('\n')
      .map(l => `    '${escapeShell(l)}' \\\n`).join('')
    return `RUN mkdir -p ${dir} && printf '%s\\n' \\\n${lines}    > '${dir}/${escapeShell(u.name)}'`
  })

  const enabled = units.filter(canEnable).map(u => `'${escapeShell(u.name)}'`)
  if (enabled.length) blocks.push(`RUN systemctl enable ${enabled.join(' ')}`)
  return blocks.join('\n\n')
}

function generateAutoUpdates(config) {
  const timer = 'bootc-fetch-apply-updates.timer'
  // The base images turn the timer on, so leaving it out is not enough.
  if (!updatesAutomatically(config)) return `RUN systemctl disable ${timer}`
  if (config.updateStrategy === 'enabled') return `RUN systemctl enable ${timer}`

  const dropIn = '/usr/lib/systemd/system/bootc-fetch-apply-updates'
  const blocks = [
    // systemd adds times to the ones already set; the empty line clears those first.
    copyFile(`${dropIn}.timer.d/override.conf`,
      `[Timer]\nOnBootSec=\nOnBootSec=${config.updateOnBootSec || '1h'}\nOnUnitInactiveSec=${config.updateInterval || '8h'}\n`),
  ]
  if (config.updateApply === 'wait') {
    blocks.push(copyFile(`${dropIn}.service.d/override.conf`,
      '[Service]\nExecStart=\nExecStart=/usr/bin/bootc upgrade --quiet\n'))
  }
  return [...blocks, `RUN systemctl enable ${timer}`].join('\n\n')
}

function generateExtensions(config) {
  const allExts = [...(config.extensions || [])]
  if (config.customExtensions) {
    const custom = config.customExtensions
      .split(/[\s,]+/)
      .map(e => e.trim())
      .filter(Boolean)
    allExts.push(...custom)
  }
  if (!allExts.length) return null

  const unique = [...new Set(allExts)]
  const lines = []

  lines.push(`# Extensions (sysexts): ${unique.join(', ')}`)

  lines.push(`RUN dnf install -y systemd-container && dnf clean all`)

  const configCmds = unique.map(ext => {
    const fetch = repo =>
      `curl -fsSL -o /etc/sysupdate.${ext}.d/${ext}.transfer \\\n    https://extensions.fcos.fr/${repo}/${ext}.conf`
    // A custom name can live in either catalog, so try both.
    const repo = extensionRepo(ext)
    const download = repo
      ? fetch(repo)
      : `{ ${fetch('fedora')} || \\\n    ${fetch('community')}; }`
    return `mkdir -p /etc/sysupdate.${ext}.d && \\\n    ${download}`
  })
  lines.push(`RUN ${configCmds.join(' && \\\n    ')}`)

  // One extension that cannot be installed must not hold back the others.
  // sysupdate reports success when there is no build for this release, so look for the file.
  // Without the done file, the service tries again on the next boot.
  const script = [
    '#!/bin/bash',
    'failed=0',
    `for ext in ${unique.join(' ')}; do`,
    '  /usr/lib/systemd/systemd-sysupdate update --component="$ext"',
    '  [ -e "/var/lib/extensions/$ext.raw" ] || { echo "Could not install extension $ext: is there a build for this release?" >&2; failed=1; }',
    'done',
    'systemctl restart systemd-sysext || failed=1',
    '[ "$failed" = 0 ] && touch /var/lib/.sysext-firstboot-done',
    'exit "$failed"',
  ].map(l => `    '${l}' \\\n`).join('')

  lines.push(
    `RUN printf '%s\\n' \\\n${script}` +
    `    > /usr/local/bin/sysext-firstboot.sh && \\\n` +
    `    chmod +x /usr/local/bin/sysext-firstboot.sh`
  )

  lines.push(
    `RUN printf '[Unit]\\nDescription=Download system extensions on first boot\\n` +
    `After=network-online.target\\nWants=network-online.target\\n` +
    `ConditionPathExists=!/var/lib/.sysext-firstboot-done\\n\\n[Service]\\nType=oneshot\\n` +
    `ExecStart=/usr/local/bin/sysext-firstboot.sh\\n\\n` +
    `[Install]\\nWantedBy=multi-user.target\\n' \\\n` +
    `    > /usr/lib/systemd/system/sysext-firstboot.service && \\\n` +
    `    systemctl enable sysext-firstboot.service`
  )

  lines.push(`RUN systemctl enable systemd-sysupdate.timer`)

  return lines.join('\n\n')
}

function generateMotd(config) {
  if (!config.motd.trim()) return null
  const lines = config.motd.split('\n')
  if (lines.length === 1) {
    return `RUN echo '${escapeShell(lines[0])}' > /etc/motd.d/banner.motd`
  }
  const echoLines = lines.map((line, i) => {
    const op = i === 0 ? '>' : '>>'
    return `    echo '${escapeShell(line)}' ${op} /etc/motd.d/banner.motd`
  })
  return `RUN ${echoLines.join(' && \\\n')}`
}

function generateLogoText(config) {
  if (config.logoMode !== 'text' || !config.logoText?.trim()) return null
  const lines = config.logoText.split('\n')
  if (lines.length === 1) {
    return `RUN mkdir -p /etc/issue.d && \\\n    echo '${escapeShell(lines[0])}' > /etc/issue.d/logo.issue`
  }
  const echoLines = lines.map((line, i) => {
    const op = i === 0 ? '>' : '>>'
    return `    echo '${escapeShell(line)}' ${op} /etc/issue.d/logo.issue`
  })
  return `RUN mkdir -p /etc/issue.d && \\\n${echoLines.join(' && \\\n')}`
}

function generateLogoImage(config) {
  if (!hasLogoImage(config)) return null
  const logo = '/usr/share/pixmaps/custom-logo.png'
  const schemas = '/usr/share/glib-2.0/schemas'
  return [
    `COPY --chmod=644 logo.png ${logo}`,
    `# GNOME login screen, if it is installed
RUN if [ -e ${schemas}/org.gnome.login-screen.gschema.xml ]; then \\
    printf "[org.gnome.login-screen]\\nlogo='${logo}'\\n" > ${schemas}/zz-custom-logo.gschema.override && \\
    glib-compile-schemas ${schemas}; fi`,
    // Plymouth steps aside for a serial console unless it is told not to, and build.sh adds one.
    copyFile('/usr/lib/bootc/kargs.d/60-boot-screen.toml', 'kargs = ["rhgb", "quiet", "plymouth.ignore-serial-consoles"]\n'),
    // The graphics drivers would add about 150 MB; the firmware's own screen is enough here.
    `# Boot screen. It starts from the initramfs, so that has to be rebuilt.
RUN cp ${logo} /usr/share/plymouth/themes/spinner/watermark.png && \\
    kver=$(ls /usr/lib/modules) && \\
    dracut --force --omit-drivers "amdgpu radeon nouveau nova_core i915 xe" \\
    "/usr/lib/modules/$kver/initramfs.img" "$kver"`,
  ].join('\n\n')
}

function escapeShell(s) {
  return s.replace(/'/g, "'\\''")
}

import { withNewline } from './units.js'

export const DEFAULT_ROOT_FS = 'xfs'

// Drop-ins for /usr/lib/bootc/install, see bootc-install-config(5).
// Empty when the wizard's defaults are untouched; build.sh then passes the filesystem itself.
export function installConfigFiles(config) {
  const custom = config.installToml?.trim()
  const rootFs = config.rootFs || DEFAULT_ROOT_FS
  if (!custom && rootFs === DEFAULT_ROOT_FS) return []

  const files = [{
    name: '50-daedalus.toml',
    contents: `[install.filesystem.root]\ntype = "${rootFs}"\n`,
  }]
  // Read after the first file, so it wins where both set the same value.
  if (custom) files.push({ name: '60-custom.toml', contents: withNewline(custom) })
  return files
}

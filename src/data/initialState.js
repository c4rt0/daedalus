import { baseImages } from './baseImages.js'

export const initialState = {
  currentStep: 0,
  baseImage: baseImages[0].url,
  customBaseImage: '',
  osName: '',
  hostname: '',
  purpose: '',
  motd: '',
  logoMode: 'none',
  logoText: '',
  logo: null,
  packages: [],
  customPackages: '',
  customRepos: [],
  timezone: 'UTC',
  locale: 'en_US.UTF-8',
  enabledServices: [],
  firewall: { services: [], ports: [] },
  // Butane/Ignition — FCOS first-boot provisioning
  users: [{ name: 'core', sshKeys: '', passwordHash: '', groups: ['wheel'], shell: '/bin/bash', homeDir: '' }],
  storageFiles: [],
  storageDirectories: [],
  storageDisks: [],
  storageFilesystems: [],
  storageLuks: [],
  storageRaid: [],
  systemdUnits: [],
  // bootc auto-updates
  updateStrategy: 'enabled',
  updateOnBootSec: '1h',
  updateInterval: '8h',
  updateApply: 'restart',
  imageAddress: '',
  // Networking
  networkConfig: [],
  // Kernel arguments and bootc install config
  kernelArgs: '',
  rootFs: '',
  installToml: '',
  // Build options
  imageBuilder: 'image-builder',
  // System extensions (sysexts)
  extensions: [],
  customExtensions: '',
}

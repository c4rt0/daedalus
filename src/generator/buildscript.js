import { DEFAULT_ROOT_FS, installConfigFiles } from './install.js'
import { imageAddress } from '../utils/imageAddress.js'
import { parseSshKeys } from '../utils/sshKeys.js'

export function generateBuildScript(config) {
  // An installed system looks for updates at the name it was installed from.
  const image = imageAddress(config) || `localhost/${(config.hostname || 'my-os').toLowerCase()}:latest`
  const login = loginUser(config)

  const imageBuilder = config.imageBuilder || 'image-builder'
  // These flags win over the install config in the image, so leave them out when there is one.
  const rootFs = installConfigFiles(config).length ? null : DEFAULT_ROOT_FS

  const sections = [
    header(image),
    colorHelpers(),
    prerequisites(),
    buildImage(),
    formatSelection(imageBuilder),
    diskImageQcow2(rootFs),
    diskImageOther(imageBuilder, rootFs),
    doneSection(login),
  ]

  return sections.filter(Boolean).join('\n\n') + '\n'
}

function loginUser(config) {
  const users = (config.users || []).filter(u => u.name && u.shell !== '/sbin/nologin')
  const user = users.find(u => parseSshKeys(u.sshKeys).length) || users.find(u => u.passwordHash)
  return user?.name
}

function header(image) {
  return `#!/bin/bash
set -euo pipefail

IMAGE="${image}"
REAL_UID=\${SUDO_UID:-$(id -u)}
REAL_GID=\${SUDO_GID:-$(id -g)}`
}

function colorHelpers() {
  return `info()    { printf '\\033[0;36m>> %s\\033[0m\\n' "$*"; }
success() { printf '\\033[0;32m>> %s\\033[0m\\n' "$*"; }
error()   { printf '\\033[0;31m>> %s\\033[0m\\n' "$*" >&2; }`
}

function prerequisites() {
  return `info "Checking prerequisites..."

if ! command -v podman &>/dev/null; then
  error "podman is not installed. Install it with: sudo dnf install podman"
  exit 1
fi`
}

function buildImage() {
  return `info "Building container image '$IMAGE'..."
sudo podman build --net=host -t "$IMAGE" .
success "Image '$IMAGE' built successfully"`
}

function formatSelection(imageBuilder) {
  if (imageBuilder === 'bootc-image-builder') {
    return `echo ""
info "What disk format do you want to generate?"
echo ""
PS3="Pick a number: "
select FORMAT in \\
  "qcow2    — VM image (QEMU, libvirt, Proxmox)" \\
  "iso      — Installable ISO (bare metal, USB)" \\
  "ami      — AWS AMI" \\
  "vmdk     — VMware" \\
  "vhd      — Azure / Hyper-V" \\
  "gce      — Google Cloud" \\
  "Skip     — I'll deploy differently"
do
  case "$REPLY" in
    1) DISK_TYPE="qcow2"; break;;
    2) DISK_TYPE="anaconda-iso"; break;;
    3) DISK_TYPE="ami"; break;;
    4) DISK_TYPE="vmdk"; break;;
    5) DISK_TYPE="vhd"; break;;
    6) DISK_TYPE="gce"; break;;
    7) success "Skipping disk image generation. Your container image is ready as '$IMAGE'."
       exit 0;;
    *) echo "Invalid choice, try again.";;
  esac
done`
  }

  return `echo ""
info "What disk format do you want to generate?"
info "(ISO is not supported with image-builder — select bootc-image-builder in the wizard for ISO builds)"
echo ""
PS3="Pick a number: "
select FORMAT in \\
  "qcow2    — VM image (QEMU, libvirt, Proxmox)" \\
  "ami      — AWS AMI" \\
  "vmdk     — VMware" \\
  "vhd      — Azure / Hyper-V" \\
  "gce      — Google Cloud" \\
  "Skip     — I'll deploy differently"
do
  case "$REPLY" in
    1) DISK_TYPE="qcow2"; break;;
    2) DISK_TYPE="ami"; break;;
    3) DISK_TYPE="vmdk"; break;;
    4) DISK_TYPE="vhd"; break;;
    5) DISK_TYPE="gce"; break;;
    6) success "Skipping disk image generation. Your container image is ready as '$IMAGE'."
       exit 0;;
    *) echo "Invalid choice, try again.";;
  esac
done`
}

function diskImageQcow2(rootFs) {
  return `if [ "$DISK_TYPE" = "qcow2" ]; then
  if ! command -v qemu-img &>/dev/null; then
    error "qemu-img is not installed. Install it with: sudo dnf install qemu-img"
    exit 1
  fi

  info "Generating qcow2 disk image..."
  mkdir -p ./output/qcow2
  DISK_RAW="./output/qcow2/disk.raw"
  truncate -s 10G "$DISK_RAW"

  sudo podman run --rm --privileged --pid=host \\
    --security-opt label=type:unconfined_t \\
    -v /var/lib/containers/storage:/var/lib/containers/storage \\
    -v ./output:/output \\
    "$IMAGE" \\
    bootc install to-disk --via-loopback \\
      --wipe \\
${rootFs ? `      --filesystem ${rootFs} \\\n` : ''}      --generic-image \\
      --skip-fetch-check \\
      --karg console=ttyS0,115200n8 \\
      /output/qcow2/disk.raw

  info "Converting to qcow2..."
  qemu-img convert -f raw -O qcow2 "$DISK_RAW" ./output/qcow2/disk.qcow2
  rm -f "$DISK_RAW"
  sudo chown -R "$REAL_UID:$REAL_GID" ./output
fi`
}

function diskImageOther(imageBuilder, rootFs) {
  if (imageBuilder === 'bootc-image-builder') {
    return `if [ "$DISK_TYPE" != "qcow2" ]; then
  info "Generating $DISK_TYPE disk image..."
  mkdir -p ./output

  sudo podman run --rm -it --privileged --net=host \\
    -v /var/lib/containers/storage:/var/lib/containers/storage \\
    -v ./output:/output \\
    quay.io/centos-bootc/bootc-image-builder:latest \\
    ${rootFs ? `--rootfs ${rootFs} ` : ''}--type "$DISK_TYPE" \\
    "$IMAGE"

  sudo chown -R "$REAL_UID:$REAL_GID" ./output
fi`
  }

  return `if [ "$DISK_TYPE" != "qcow2" ]; then
  info "Generating $DISK_TYPE disk image..."
  mkdir -p ./output

  BOOTC_ARGS="--bootc-ref $IMAGE --bootc-default-fs xfs"
  if [ "$DISK_TYPE" = "bootc-installer" ]; then
    BOOTC_ARGS="--bootc-ref $IMAGE --bootc-installer-payload-ref $IMAGE --bootc-default-fs xfs"
  fi

  sudo podman run --rm -it --privileged --net=host \\
    -v /var/lib/containers/storage:/var/lib/containers/storage \\
    -v ./output:/output \\
    ghcr.io/osbuild/image-builder-cli:latest \\
    build $BOOTC_ARGS "$DISK_TYPE"

  sudo chown -R "$REAL_UID:$REAL_GID" ./output
fi`
}

function doneSection(login) {
  // The wizard names a generated private key after its user.
  const connect = login
    ? `SSH_KEY=""
    if [ -f "id_ed25519_${login}" ]; then
      SSH_KEY="-i ./id_ed25519_${login} "
    fi
    echo "  ssh -p 2222 \${SSH_KEY}${login}@localhost"`
    : `info "No user has an SSH key or password, so you cannot log in to this image."`

  return `echo ""
case "$DISK_TYPE" in
  qcow2)
    success "Done! Image at ./output/qcow2/disk.qcow2"
    echo ""
    info "To boot and connect:"
    echo ""
    echo "  qemu-system-x86_64 -m 2048 -cpu host -enable-kvm -nographic \\\\"
    echo "    -drive if=virtio,file=./output/qcow2/disk.qcow2 \\\\"
    echo "    -nic user,model=virtio,hostfwd=tcp::2222-:22"
    echo ""
    ${connect}
    ;;
  anaconda-iso|bootc-installer)
    success "Done! ISO at ./output/bootiso/install.iso"
    echo ""
    info "Write to USB:"
    echo "  sudo dd if=./output/bootiso/install.iso of=/dev/sdX bs=4M status=progress"
    echo "  (replace /dev/sdX with your USB device — check with lsblk)"
    ;;
  ami)
    success "Done! AMI at ./output/image/disk.raw"
    echo ""
    info "Upload to AWS with the EC2 import-image API or console."
    ;;
  vmdk)
    success "Done! VMDK at ./output/vmdk/disk.vmdk"
    echo ""
    info "Import into VMware vSphere or Workstation."
    ;;
  vhd)
    success "Done! VHD at ./output/vpc/disk.vhd"
    echo ""
    info "Upload to Azure or import into Hyper-V."
    ;;
  gce)
    success "Done! GCE image at ./output/gce/disk.tar.gz"
    echo ""
    info "Upload to Google Cloud with: gcloud compute images import"
    ;;
esac`
}

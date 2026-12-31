# Daedalus

**Use it now: [adamcoding.com/daedalus](https://adamcoding.com/daedalus/)** - nothing to install, and everything you type stays in your browser.

> I work on CoreOS at Red Hat, but Daedalus is a hobby project that I build in my free time. It is not an official Red Hat or Fedora project, and neither of them endorses or supports it.

Daedalus is a tool, not an operating system. It writes the Containerfile, build script and Butane YAML that you would otherwise write by hand. The system itself is the work of the Fedora, CentOS and bootc projects.

A web wizard for building your own Linux image with bootc: the whole system is one image, updates replace it in one step, and you can roll back. It starts from the Fedora and CentOS bootc images, and also writes a Butane config for Fedora CoreOS. Configure packages, users, extensions, firewall rules, and branding through a visual interface - download a Containerfile and build script that produce a ready-to-boot qcow2 disk image.

![Daedalus - Extensions step with Containerfile preview](docs/screenshot.png)

## What it does

1. Walk through 12 steps: Base Image, Identity, Users, Packages, Config, Networking, Branding, Systemd, Kernel & Install, Updates, Extensions, Review
2. Download the generated files as a zip (Containerfile + build.sh, plus config.bu for Fedora CoreOS installs and a GitHub workflow for updates)
3. Run `./build.sh` - it builds the container and creates a bootable disk image
4. Boot in QEMU, import into Proxmox, or write to USB

You need Linux with `podman` and `qemu-img` for step 3: `sudo dnf install podman qemu-img`

## Saving and sharing a setup

Your setup is kept in your browser, so a refresh loses nothing. The Setup menu can also save it to a file, open a file, or copy a link that holds the whole setup. The link is never sent to the server: the setup sits after the `#`, which browsers keep to themselves.

| | Browser and file | Link |
|---|---|---|
| Password hashes and Wi-Fi passwords | never saved | never saved |
| SSH keys, image address, logo | saved | left out |

Links leave out SSH keys and the image address because whoever controls those can control the machine. Before you build a setup from someone else, check its base image, package repos and systemd units.

## Run it locally

```bash
git clone https://github.com/c4rt0/daedalus.git
cd daedalus
npm install
npm run dev
```

Open http://localhost:5173 and configure your OS.

## How the build pipeline works

The generated `build.sh` does everything:

```
Containerfile → podman build → bootc install to-disk → qcow2
```

- **Container build**: `sudo podman build --net=host` — layers your packages onto `fedora-bootc:45`
- **Disk image**: `bootc install to-disk --via-loopback` — creates a raw disk, converts to qcow2
- **Boot**: `qemu-system-x86_64 -nographic -drive if=virtio,file=disk.qcow2` — serial console, SSH ready

Users and SSH keys are baked into the container image via `useradd` + `~/.ssh/authorized_keys`. No Ignition needed.

## Networking, kernel arguments and install config

| Setting | Containerfile | Butane (Fedora CoreOS) |
|---------|---------------|------------------------|
| Network connections | `/usr/lib/NetworkManager/system-connections/*.nmconnection` | `/etc/NetworkManager/system-connections/` |
| Kernel arguments, including `ip=` | `/usr/lib/bootc/kargs.d/50-daedalus.toml` | `kernel_arguments` |
| Root filesystem and other install options | `/usr/lib/bootc/install/*.toml` | not used |

Wi-Fi passwords are stored as readable text in the image, so keep such an image private.

## Updates

Enter an image address with your own GitHub name, such as `ghcr.io/your-github-name/my-os`, in the Updates step. Daedalus never publishes anything itself: that happens from your GitHub account. The image is built and installed under that name, so installed machines know where to look for updates.

With a `ghcr.io` address, the download also includes a GitHub workflow that builds and publishes the image on every push and every Monday. The Review step shows how to set it up. For any other registry, run `sudo podman push` yourself after a build.

- The Automatic setting restarts the machine as soon as an update is ready. Use Custom schedule to wait for the next restart instead.
- Without an address, or with Manual, the update timer is turned off.
- To go back to the previous version: `sudo bootc rollback`, then restart.
- If your files contain a password hash or a Wi-Fi password, keep both the repository and the image private.

## Supported base images

| Image | Description |
|-------|-------------|
| Fedora 45 | Latest stable (default) |
| Fedora 44 | Previous release |
| Fedora Rawhide | Bleeding edge |
| CentOS Stream 10 | Enterprise-adjacent |
| CentOS Stream 9 | Older enterprise |
| Custom | Any bootc-compatible image |

## Supported output formats

| Format | Use case | Status |
|--------|----------|--------|
| qcow2 | QEMU, libvirt, Proxmox | Verified |
| AMI | AWS | Verified |
| VMDK | VMware | Verified |
| VHD | Azure, Hyper-V | Verified |
| GCE | Google Cloud | Verified |
| ISO | Bare metal, USB install | Requires legacy builder |

## Package presets

Web Server, Dev Workstation, Desktop (GNOME/KDE), Kiosk, Monitoring, Minimal Server — or add any package manually.

## Deploy

### Proxmox LXC

Create a Debian 12 container (256MB RAM, 2GB disk is enough):

```bash
# On the Proxmox host
pct create <VMID> local:vztmpl/debian-12-standard_12.12-1_amd64.tar.zst \
  --hostname daedalus --memory 256 --cores 1 \
  --rootfs local-lvm:2 --net0 name=eth0,bridge=vmbr0,ip=dhcp \
  --unprivileged 1 --start 1
```

Then install inside the container:

```bash
# Install Node 22 (Debian 12 ships 18, Vite needs 20+)
apt update && apt install -y nginx curl git
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

# Build and serve
git clone https://github.com/c4rt0/daedalus.git /opt/daedalus
cd /opt/daedalus && npm install && npm run build
cp -r dist/* /var/www/html/
systemctl restart nginx
```

Access at `http://<LXC-IP>`.

### Docker

```bash
docker build -t daedalus .
docker run -p 8080:80 daedalus
```

### Static build

```bash
npm run build
# Serve dist/ with any web server
```

## Checks

```bash
npm run lint
npm test   # the Butane tests need the butane tool and are skipped without it
```

## Tech stack

React + Vite, plain CSS, no backend. Everything runs client-side.

## Further reading

- [bootc documentation](https://bootc.dev/bootc/) — bootable containers reference
- [image-builder](https://github.com/osbuild/image-builder) — generates disk images from container images
- [Butane specification](https://coreos.github.io/ignition/butane/) — config format for Ignition first-boot provisioning
- [Fedora CoreOS docs](https://docs.fedoraproject.org/en-US/fedora-coreos/) — getting started, provisioning, updates
- [Fedora bootc images](https://quay.io/organization/fedora) — official base images on Quay.io

## Logo

By default, your system keeps the branding of the base image and its packages. Daedalus never adds its own.

A logo uploaded in the Branding step is shown on the boot screen and on the GNOME login screen. It is saved as `logo.png` in the download, and has to stay next to the Containerfile. For the boot screen, the build installs Plymouth and rebuilds the initramfs.

## Trademarks

Fedora, CentOS, CoreOS and Red Hat are trademarks of Red Hat, LLC or its subsidiaries. They are used here only to say what Daedalus works with.

## License

MIT

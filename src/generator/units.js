const QUADLET = /\.(container|volume|network|kube|image|build|pod)$/

// Quadlet files are read by podman's generator, not by systemd itself:
// they live in their own directory and cannot be enabled with systemctl.
export function isQuadlet(name) {
  return QUADLET.test(name)
}

// "foo@.service" has no instance, so `systemctl enable` rejects it.
export function canEnable(unit) {
  return !!unit.enabled && !isQuadlet(unit.name) && !/@\.[a-z]+$/.test(unit.name)
}

export function withNewline(text) {
  return text.endsWith('\n') ? text : `${text}\n`
}

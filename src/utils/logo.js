const PNG = 'data:image/png;base64,'

export function isPng(dataUrl) {
  return typeof dataUrl === 'string' && dataUrl.startsWith(PNG)
}

export function hasLogoImage(config) {
  return config.logoMode === 'image' && isPng(config.logo)
}

// The bytes of logo.png, which the Containerfile copies into the image.
export function logoFile(config) {
  return Uint8Array.from(atob(config.logo.slice(PNG.length)), c => c.charCodeAt(0))
}

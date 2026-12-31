import { useState } from 'react'
import { useWizard } from '../../hooks/useWizardState'

const LOGO_MAX_WIDTH = 256
// A taller logo would cover the spinner on small boot screens
const LOGO_MAX_HEIGHT = 128

export default function BrandingStep() {
  const { state, dispatch } = useWizard()
  const [originalSize, setOriginalSize] = useState(null)

  function update(field, value) {
    dispatch({ type: 'UPDATE_FIELD', field, value })
  }

  function handleLogoUpload(e) {
    const file = e.target.files[0]
    if (!file) return

    const img = new Image()
    img.onload = () => {
      // An SVG can come without a size
      const w = img.width || LOGO_MAX_WIDTH
      const h = img.height || LOGO_MAX_HEIGHT
      setOriginalSize({ w, h })
      // Always redrawn, because the boot screen only reads PNG
      const scale = Math.min(1, LOGO_MAX_WIDTH / w, LOGO_MAX_HEIGHT / h)
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(w * scale)
      canvas.height = Math.round(h * scale)
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      update('logo', canvas.toDataURL('image/png'))
      URL.revokeObjectURL(img.src)
    }
    img.src = URL.createObjectURL(file)
  }

  const logoMode = state.logoMode || 'none'

  function setLogoMode(mode) {
    update('logoMode', mode)
    if (mode !== 'image') {
      update('logo', null)
      setOriginalSize(null)
    }
    if (mode !== 'text') {
      update('logoText', '')
    }
  }

  return (
    <div className="step">
      <h2>Branding</h2>
      <p className="step-description">
        Customize the login experience. The MOTD banner is shown
        when users log in via SSH or console.
      </p>

      <div className="form-group">
        <label htmlFor="motd">MOTD Banner</label>
        <textarea
          id="motd"
          rows={8}
          placeholder={`  Welcome to My OS\n  ─────────────────`}
          value={state.motd}
          onChange={e => update('motd', e.target.value)}
          className="mono"
        />
        <span className="form-hint">
          Text or ASCII art written to /etc/motd.d/banner.motd
        </span>
      </div>

      <div className="form-group">
        <label>System Logo (optional)</label>
        <div className="purpose-chips">
          <button
            className={`chip ${logoMode === 'none' ? 'selected' : ''}`}
            onClick={() => setLogoMode('none')}
          >
            Original
          </button>
          <button
            className={`chip ${logoMode === 'text' ? 'selected' : ''}`}
            onClick={() => setLogoMode('text')}
          >
            ASCII / Text
          </button>
          <button
            className={`chip ${logoMode === 'image' ? 'selected' : ''}`}
            onClick={() => setLogoMode('image')}
          >
            Image
          </button>
        </div>
        {logoMode === 'none' && (
          <span className="form-hint">
            Your system keeps the branding of the base image and its packages.
            Choose text or an image to use your own.
          </span>
        )}
      </div>

      {logoMode === 'text' && (
        <div className="form-group">
          <label htmlFor="logo-text">ASCII Logo</label>
          <textarea
            id="logo-text"
            rows={8}
            className="mono"
            placeholder={` __  __         ___  ____  \n|  \\/  |_   _  / _ \\/ ___| \n| |\\/| | | | || | | \\___ \\ \n| |  | | |_| || |_| |___) |\n|_|  |_|\\__, | \\___/|____/ \n        |___/              `}
            value={state.logoText || ''}
            onChange={e => update('logoText', e.target.value)}
          />
          <span className="form-hint">
            Written to /etc/issue.d/logo.issue (shown on console login screen).
            Use a{' '}
            <a href="https://patorjk.com/software/taag/" target="_blank" rel="noopener">
              text art generator
            </a>
            {' '}to create one from your OS name.
          </span>
        </div>
      )}

      {logoMode === 'image' && (
        <div className="form-group">
          <input
            id="logo"
            type="file"
            accept="image/png,image/svg+xml"
            onChange={handleLogoUpload}
          />
          <span className="form-hint">
            PNG or SVG, max 256x128px (larger images are resized automatically).
            Shown at the bottom of the boot screen and on the GNOME login
            screen. Both are dark, so a light logo works best. The download
            includes it as <code>logo.png</code>: keep it next to the Containerfile.
          </span>
          {state.logo && (
            <div className="logo-preview">
              <img src={state.logo} alt="System logo preview" />
              <div className="logo-info">
                {originalSize && (originalSize.w > LOGO_MAX_WIDTH || originalSize.h > LOGO_MAX_HEIGHT) ? (
                  <span className="form-hint">
                    Resized from {originalSize.w}x{originalSize.h} to fit {LOGO_MAX_WIDTH}x{LOGO_MAX_HEIGHT}
                  </span>
                ) : originalSize ? (
                  <span className="form-hint">
                    {originalSize.w}x{originalSize.h}px
                  </span>
                ) : null}
                <button
                  className="btn-small"
                  onClick={() => { update('logo', null); setOriginalSize(null) }}
                >
                  Remove
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

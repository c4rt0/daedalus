import { useWizard } from '../hooks/useWizardState'

const QUESTIONS = {
  link: 'This link contains a setup. Opening it replaces what you have now.',
  file: 'Opening this file replaces what you have now.',
  reset: 'This clears everything you entered.',
}

const ADVICE = {
  link: 'Setup opened from a link. Add your own SSH key in Users. If someone else made it, check the base image, package repos and systemd units before you build it.',
  file: 'Setup opened. If someone else made this file, check its SSH keys, image address, package repos and systemd units before you build it.',
}

export default function SetupNotice() {
  const { state, notice, setNotice, load } = useWizard()
  if (!notice) return null

  const close = () => setNotice(null)

  if (notice.kind === 'ask') {
    const reset = notice.source === 'reset'
    return (
      <div className="warning-banner setup-notice" role="alert">
        <p>{QUESTIONS[notice.source]}</p>
        <div className="button-row">
          <button className="btn btn-primary" onClick={() => load(notice.setup, notice.source)}>
            {reset ? 'Start over' : 'Replace my setup'}
          </button>
          <button className="btn btn-secondary" onClick={close}>Keep mine</button>
        </div>
      </div>
    )
  }

  const missing = [
    ...state.users.filter(u => u.passwordMissing).map(u => `the password of ${u.name || 'a user'} (Users)`),
    ...state.networkConfig.filter(c => c.passwordMissing).map(c => `the Wi-Fi password of ${c.ssid || c.name} (Networking)`),
  ]

  return (
    <div className="warning-banner setup-notice" role="status">
      <p>{notice.kind === 'error' ? notice.text : ADVICE[notice.source]}</p>
      {notice.kind === 'opened' && missing.length > 0 && <p>Enter again: {missing.join(', ')}.</p>}
      <button className="btn btn-secondary" onClick={close}>Close</button>
    </div>
  )
}

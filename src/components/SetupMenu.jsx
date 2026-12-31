import { useRef, useState } from 'react'
import { initialState } from '../data/initialState'
import { useWizard } from '../hooks/useWizardState'
import { isChanged, readSetup, toLink, toSetup } from '../utils/setup'

export default function SetupMenu() {
  const { state, offer, setNotice } = useWizard()
  const [status, setStatus] = useState('')
  const [link, setLink] = useState('')
  const panel = useRef(null)
  const fileInput = useRef(null)

  function saveFile() {
    const name = (state.osName || state.hostname || 'my-os').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'my-os'
    const url = URL.createObjectURL(new Blob([JSON.stringify(toSetup(state), null, 2) + '\n'], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${name}.daedalus.json`
    a.click()
    URL.revokeObjectURL(url)
    setStatus(`Saved ${name}.daedalus.json`)
  }

  async function openFile(e) {
    const file = e.target.files[0]
    // Lets the same file be picked again
    e.target.value = ''
    if (!file) return
    panel.current.hidePopover()
    try {
      let data
      try {
        data = JSON.parse(await file.text())
      } catch {
        throw new Error(`${file.name} is not a Daedalus setup.`)
      }
      offer(readSetup(data), 'file')
    } catch (err) {
      setNotice({ kind: 'error', text: err.message })
    }
  }

  async function copyLink() {
    try {
      const url = await toLink(state, window.location.origin + window.location.pathname)
      setLink(url)
      await navigator.clipboard.writeText(url)
      setStatus('Link copied')
    } catch {
      setStatus('The browser did not allow copying. Copy the link below.')
    }
  }

  function startOver() {
    panel.current.hidePopover()
    offer(initialState, 'reset')
  }

  return (
    <>
      <button className="theme-toggle" popoverTarget="setup-menu">Setup</button>
      <div
        id="setup-menu"
        ref={panel}
        popover="auto"
        className="setup-menu"
        onToggle={() => { setStatus(''); setLink('') }}
      >
        <p className="form-hint">
          Your setup stays in this browser. Passwords and edits made in the
          file preview are never saved.
        </p>
        <button className="btn btn-secondary" onClick={saveFile}>Save to a file</button>
        <button className="btn btn-secondary" onClick={() => fileInput.current.click()}>Open a file</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={openFile} />
        <button className="btn btn-secondary" onClick={copyLink}>Copy a share link</button>
        <span className="form-hint">
          The link leaves out SSH keys, the image address and the logo.
          Everything else is readable by anyone who has it.
        </span>
        {link && (
          <input type="text" readOnly aria-label="Share link" value={link} onFocus={e => e.target.select()} />
        )}
        <button className="btn btn-secondary" onClick={startOver} disabled={!isChanged(state)}>Start over</button>
        <span className="setup-status" role="status">{status}</span>
      </div>
    </>
  )
}

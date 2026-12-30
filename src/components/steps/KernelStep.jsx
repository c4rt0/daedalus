import { useWizard } from '../../hooks/useWizardState'
import { DEFAULT_ROOT_FS } from '../../generator/install'
import { kernelArgs } from '../../generator/network'

const FILESYSTEMS = [
  { id: 'xfs', name: 'XFS', description: 'The default for this wizard. Fast and reliable, but cannot be shrunk.' },
  { id: 'ext4', name: 'ext4', description: 'The long-standing Linux standard. Can be grown and shrunk.' },
  { id: 'btrfs', name: 'Btrfs', description: 'Snapshots, compression and checksums. CentOS Stream does not support it.' },
]

export default function KernelStep() {
  const { state, dispatch } = useWizard()
  const args = kernelArgs(state)

  function update(field, value) {
    dispatch({ type: 'UPDATE_FIELD', field, value })
  }

  return (
    <div className="step">
      <h2>Kernel & Install</h2>
      <p className="step-description">
        Kernel arguments, and how <code>bootc install</code> sets up the disk.
        The defaults are fine for most systems.
      </p>

      <div className="form-group">
        <label htmlFor="kernel-args">Kernel arguments</label>
        <textarea
          id="kernel-args"
          rows={3}
          className="mono"
          spellCheck={false}
          placeholder={'mitigations=auto,nosmt\nconsole=tty0'}
          value={state.kernelArgs}
          onChange={e => update('kernelArgs', e.target.value)}
        />
        <span className="form-hint">
          Separate them with spaces or new lines. If you change them in a later
          image, installed machines get the change with the update.
        </span>
        {args.length > 0 && (
          <div className="package-tags">
            {args.map(a => <span key={a} className="tag">{a}</span>)}
          </div>
        )}
      </div>

      <div className="form-group">
        <label>Root filesystem</label>
        <div className="strategy-cards">
          {FILESYSTEMS.map(fs => (
            <button
              key={fs.id}
              className={`image-card ${(state.rootFs || DEFAULT_ROOT_FS) === fs.id ? 'selected' : ''}`}
              onClick={() => update('rootFs', fs.id)}
            >
              <strong>{fs.name}</strong>
              <span className="image-description">{fs.description}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="form-group">
        <label htmlFor="install-toml">More install options (TOML)</label>
        <textarea
          id="install-toml"
          rows={5}
          className="mono"
          spellCheck={false}
          placeholder={'[install]\nstateroot = "myos"\nkarg-deletes = ["quiet"]'}
          value={state.installToml}
          onChange={e => update('installToml', e.target.value)}
        />
        <span className="form-hint">
          Only used when the system is first installed. See the{' '}
          <a href="https://www.mankier.com/5/bootc-install-config" target="_blank" rel="noreferrer">
            list of options
          </a>. The image build stops if bootc cannot read them.
        </span>
      </div>
    </div>
  )
}

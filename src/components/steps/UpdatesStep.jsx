import { useWizard } from '../../hooks/useWizardState'
import { imageAddress, imageAddressProblem, isOnGitHub } from '../../utils/imageAddress'

export default function UpdatesStep() {
  const { state, dispatch } = useWizard()

  function update(field, value) {
    dispatch({ type: 'UPDATE_FIELD', field, value })
  }

  const problem = imageAddressProblem(state.imageAddress)
  const address = imageAddress(state)

  return (
    <div className="step">
      <h2>Auto-Updates</h2>
      <p className="step-description">
        Your machines get updates from a container registry: publish a new
        image there, and they download it and restart into it.
      </p>

      <div className="form-group">
        <label htmlFor="image-address">Image address</label>
        <input
          id="image-address"
          type="text"
          spellCheck={false}
          autoCapitalize="off"
          placeholder="ghcr.io/your-github-name/my-os"
          value={state.imageAddress}
          onChange={e => update('imageAddress', e.target.value)}
        />
        {problem ? (
          <span className="form-hint text-warn">{problem}</span>
        ) : (
          <span className="form-hint">
            {!address && 'Without an address, the system cannot update itself. Use your own GitHub name: the image is published from your account, and you also get a GitHub workflow that rebuilds it every week.'}
            {address && isOnGitHub(state) && 'The download now includes a GitHub workflow that builds and publishes this image every week. The Review step shows how to set it up.'}
            {address && !isOnGitHub(state) && <>Publish the image yourself after each build: <code>sudo podman push {address}</code></>}
          </span>
        )}
      </div>

      <div className="form-group">
        <label>Update strategy</label>
        <div className="strategy-cards">
          <button
            className={`image-card ${state.updateStrategy === 'enabled' ? 'selected' : ''}`}
            onClick={() => update('updateStrategy', 'enabled')}
          >
            <strong>Automatic</strong>
            <span className="image-description">
              Checks 1 hour after boot, then every 8 hours. Restarts the
              machine as soon as an update is ready.
            </span>
          </button>

          <button
            className={`image-card ${state.updateStrategy === 'custom' ? 'selected' : ''}`}
            onClick={() => update('updateStrategy', 'custom')}
          >
            <strong>Custom schedule</strong>
            <span className="image-description">
              Choose how often to check, and whether the machine may restart
              by itself.
            </span>
          </button>

          <button
            className={`image-card ${state.updateStrategy === 'disabled' ? 'selected' : ''}`}
            onClick={() => update('updateStrategy', 'disabled')}
          >
            <strong>Manual</strong>
            <span className="image-description">
              Nothing happens by itself. Run <code>sudo bootc upgrade --apply</code> when
              you're ready.
            </span>
          </button>
        </div>
      </div>

      {state.updateStrategy === 'custom' && (
        <div className="form-row">
          <div className="form-group">
            <label>First check after boot</label>
            <select
              value={state.updateOnBootSec || '1h'}
              onChange={e => update('updateOnBootSec', e.target.value)}
            >
              <option value="15min">15 minutes</option>
              <option value="30min">30 minutes</option>
              <option value="1h">1 hour</option>
              <option value="2h">2 hours</option>
            </select>
          </div>
          <div className="form-group">
            <label>Check interval</label>
            <select
              value={state.updateInterval || '8h'}
              onChange={e => update('updateInterval', e.target.value)}
            >
              <option value="1h">Every hour</option>
              <option value="4h">Every 4 hours</option>
              <option value="8h">Every 8 hours</option>
              <option value="12h">Every 12 hours</option>
              <option value="24h">Every 24 hours</option>
            </select>
          </div>
        </div>
      )}

      {state.updateStrategy === 'custom' && (
        <div className="form-group">
          <label htmlFor="update-apply">When an update is ready</label>
          <select
            id="update-apply"
            value={state.updateApply}
            onChange={e => update('updateApply', e.target.value)}
          >
            <option value="restart">Restart right away</option>
            <option value="wait">Wait for the next restart</option>
          </select>
        </div>
      )}

      <div className="form-group" style={{ marginTop: '2rem' }}>
        <label>Image builder (for non-qcow2 formats)</label>
        <div className="strategy-cards">
          <button
            className={`image-card ${state.imageBuilder === 'image-builder' ? 'selected' : ''}`}
            onClick={() => update('imageBuilder', 'image-builder')}
          >
            <strong>image-builder</strong>
            <span className="image-description">
              The new unified osbuild tool. Supports AMI, VMDK, VHD, GCE.
              ISO builds are not supported - use bootc-image-builder for ISO.
            </span>
          </button>

          <button
            className={`image-card ${state.imageBuilder === 'bootc-image-builder' ? 'selected' : ''}`}
            onClick={() => update('imageBuilder', 'bootc-image-builder')}
          >
            <strong>bootc-image-builder (legacy)</strong>
            <span className="image-description">
              Supports all formats including ISO. Deprecated in RHEL 11 but
              still the only option for installable ISOs.
            </span>
          </button>
        </div>
        <span className="form-hint">
          Only affects non-qcow2 builds. qcow2 always uses <code>bootc install to-disk</code>.
        </span>
        {state.imageBuilder === 'image-builder' && (
          <div className="warning-banner" style={{ marginTop: '0.5rem' }}>
            ISO builds are not supported with image-builder. Select
            bootc-image-builder if you need installable ISOs.
          </div>
        )}
      </div>
    </div>
  )
}

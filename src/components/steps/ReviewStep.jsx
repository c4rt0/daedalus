import { useWizard } from '../../hooks/useWizardState'
import { installConfigFiles } from '../../generator/install'
import { kernelArgs } from '../../generator/network'
import { imageAddress, isOnGitHub, updatesAutomatically } from '../../utils/imageAddress'
import { isKarg, validConnections } from '../../utils/network'
import { parseSshKeys } from '../../utils/sshKeys'

export default function ReviewStep() {
  const { state } = useWizard()

  const image = state.customBaseImage || state.baseImage

  const hasNoLogin = !state.users.some(u => u.name && u.shell !== '/sbin/nologin' && (parseSshKeys(u.sshKeys).length || u.passwordHash))

  const connections = validConnections(state)
  const leftOut = state.networkConfig.length - connections.length
  const args = kernelArgs(state)
  const address = imageAddress(state)

  return (
    <div className="step">
      <h2>Review</h2>
      <p className="step-description">
        Here is a summary of your configuration.
      </p>

      {hasNoLogin && (
        <div className="warning-banner">
          <strong>No login configured!</strong> You haven't set up any user
          with an SSH key or password hash. You won't be able to log into
          the system after deployment. Go back to the <strong>Users</strong> step
          to add credentials.
        </div>
      )}

      {leftOut > 0 && (
        <div className="warning-banner">
          {leftOut} network connection{leftOut > 1 ? 's are' : ' is'} incomplete
          and left out. Go back to the <strong>Networking</strong> step to fix it.
        </div>
      )}

      <div className="review-grid">
        <ReviewSection title="Base Image">
          <code>{image}</code>
        </ReviewSection>

        {(state.osName || state.hostname) && (
          <ReviewSection title="Identity">
            {state.osName && <div><strong>Name:</strong> {state.osName}</div>}
            {state.hostname && <div><strong>Hostname:</strong> {state.hostname}</div>}
            {state.purpose && <div><strong>Purpose:</strong> {state.purpose}</div>}
          </ReviewSection>
        )}

        {state.packages.length > 0 && (
          <ReviewSection title="Packages">
            <div className="package-tags">
              {state.packages.map(p => (
                <span key={p} className="tag">{p}</span>
              ))}
            </div>
            {state.customPackages && (
              <div style={{ marginTop: '0.5rem' }}>
                <strong>Additional:</strong> {state.customPackages}
              </div>
            )}
          </ReviewSection>
        )}

        {(state.timezone !== 'UTC' || state.locale !== 'en_US.UTF-8') && (
          <ReviewSection title="Configuration">
            <div><strong>Timezone:</strong> {state.timezone}</div>
            <div><strong>Locale:</strong> {state.locale}</div>
          </ReviewSection>
        )}

        {state.enabledServices.length > 0 && (
          <ReviewSection title="Services">
            {state.enabledServices.join(', ')}
          </ReviewSection>
        )}

        {(state.firewall.services.length > 0 || state.firewall.ports.length > 0) && (
          <ReviewSection title="Firewall">
            {[...state.firewall.services, ...state.firewall.ports].join(', ')}
          </ReviewSection>
        )}

        {connections.length > 0 && (
          <ReviewSection title="Networking">
            {connections.map((c, i) => (
              <div key={i}>
                <strong>{isKarg(c) ? c.iface : c.name}</strong>
                {' '}({c.type === 'wifi' ? `Wi-Fi ${c.ssid}` : 'wired'}, {c.method === 'manual' ? c.address : 'DHCP'})
              </div>
            ))}
          </ReviewSection>
        )}

        {args.length > 0 && (
          <ReviewSection title="Kernel arguments">
            <div className="package-tags">
              {args.map(a => <span key={a} className="tag">{a}</span>)}
            </div>
          </ReviewSection>
        )}

        {installConfigFiles(state).length > 0 && (
          <ReviewSection title="Install config">
            {installConfigFiles(state).map(f => (
              <pre key={f.name} className="review-motd">{f.contents}</pre>
            ))}
          </ReviewSection>
        )}

        {state.users.filter(u => u.name).length > 0 && (
          <ReviewSection title="Users">
            {state.users.filter(u => u.name).map(u => (
              <div key={u.name}>
                <strong>{u.name}</strong>
                {u.groups.length > 0 && <span> ({u.groups.join(', ')})</span>}
                {parseSshKeys(u.sshKeys).length > 0 && <span> — {parseSshKeys(u.sshKeys).length} SSH key(s)</span>}
                {u.passwordHash && <span> — password set</span>}
                {u.passwordMissing && <span className="text-warn"> (enter the password again)</span>}
                {u.shell === '/sbin/nologin' && <span> (no login)</span>}
                {u.shell !== '/sbin/nologin' && !parseSshKeys(u.sshKeys).length && !u.passwordHash && <span className="text-warn"> — no credentials!</span>}
              </div>
            ))}
          </ReviewSection>
        )}

        {state.systemdUnits.length > 0 && (
          <ReviewSection title="Systemd Units">
            {state.systemdUnits.map(u => (
              <div key={u.name}>
                <code>{u.name}</code>
                <span className={`unit-badge ${u.enabled ? 'enabled' : ''}`} style={{ marginLeft: '0.5rem' }}>
                  {u.enabled ? 'enabled' : 'disabled'}
                </span>
              </div>
            ))}
          </ReviewSection>
        )}

        {(state.extensions.length > 0 || state.customExtensions?.trim()) && (
          <ReviewSection title="Extensions">
            <div className="package-tags">
              {state.extensions.map(e => (
                <span key={e} className="tag">{e}</span>
              ))}
            </div>
            {state.customExtensions?.trim() && (
              <div style={{ marginTop: '0.5rem' }}>
                <strong>Custom:</strong> {state.customExtensions}
              </div>
            )}
            <div className="form-hint" style={{ marginTop: '0.5rem' }}>
              Downloaded on first boot via systemd-sysupdate
            </div>
          </ReviewSection>
        )}

        <ReviewSection title="Updates">
          {address
            ? <div>{updatesAutomatically(state) ? 'Automatic' : 'Manual'}, from <code>{address}</code></div>
            : <div>Off: there is no image address in the Updates step.</div>}
        </ReviewSection>

        {state.motd && (
          <ReviewSection title="MOTD">
            <pre className="review-motd">{state.motd}</pre>
          </ReviewSection>
        )}
      </div>

      <div className="next-steps">
        <h3>What's next</h3>

        <ol>
          <li>
            <strong>Download all files</strong> using the button
            in the preview panel. Save them in a new empty directory
            (e.g. <code>~/my-os/</code>).
          </li>
          <li>
            <strong>Install Podman and qemu-img</strong> if you don't have them:
            <pre>sudo dnf install podman qemu-img</pre>
          </li>
          <li>
            <strong>Run the build script:</strong>
            <pre>{'chmod +x build.sh && ./build.sh'}</pre>
            <span className="form-hint">
              The script builds your container image, then lets you pick an
              output format (qcow2 VM, ISO, cloud image). It prints the exact
              QEMU and SSH commands at the end.
            </span>
          </li>
        </ol>

        {isOnGitHub(state) && <PublishSteps state={state} address={address} />}

        <div className="troubleshoot-section">
          <h4>Troubleshooting</h4>
          <dl className="troubleshoot-list">
            <dt>DNS errors during build (<code>Could not resolve hostname</code>)</dt>
            <dd>
              The build script uses <code>--net=host</code> so the container
              shares your machine's DNS. If it still fails, check your network.
            </dd>
            <dt>SSH asks for password instead of using the key</dt>
            <dd>
              Browser downloads set open file permissions. Fix
              with <code>chmod 600 ./id_ed25519_*</code>. Also
              use <code>-o IdentitiesOnly=yes -i ./id_ed25519_USERNAME</code> to
              prevent SSH from trying other keys first.
            </dd>
            <dt><code>WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED</code></dt>
            <dd>
              Each rebuild generates new host keys.
              Clear the old one: <code>ssh-keygen -R '[localhost]:2222'</code>
            </dd>
          </dl>
        </div>

        <div className="docs-links">
          <h4>Learn more</h4>
          <ul>
            <li><a href="https://bootc.dev/bootc/" target="_blank" rel="noopener">bootc documentation</a> — bootable containers reference</li>
            <li><a href="https://github.com/osbuild/image-builder" target="_blank" rel="noopener">image-builder</a> — generates disk images from container images</li>
            <li><a href="https://docs.fedoraproject.org/en-US/fedora-coreos/" target="_blank" rel="noopener">Fedora CoreOS documentation</a> — getting started, provisioning, updates</li>
          </ul>
        </div>
      </div>
    </div>
  )
}

function ReviewSection({ title, children }) {
  return (
    <div className="review-section">
      <h4>{title}</h4>
      {children}
    </div>
  )
}

function PublishSteps({ state, address }) {
  const [, owner, ...rest] = address.replace(/:[^:/]*$/, '').split('/')
  const repo = rest.join('-')
  const hasPassword = state.users.some(u => u.name && u.passwordHash) ||
    validConnections(state).some(c => c.password)

  return (
    <>
      <h3>Turn on updates</h3>
      {hasPassword && (
        <div className="warning-banner">
          <strong>Keep the repository and the image private.</strong> Your
          files contain a password hash or a Wi-Fi password.
        </div>
      )}
      <ol>
        <li>
          <strong>Create an empty {hasPassword ? 'private ' : ''}repository</strong> named <code>{repo}</code> on{' '}
          <a href="https://github.com/new" target="_blank" rel="noopener">GitHub</a>, then
          run this in the folder with your files:
          <pre>{`git init -b main
git add .
git commit -m "My OS"
git remote add origin https://github.com/${owner}/${repo}.git
git push -u origin main`}</pre>
          <span className="form-hint">
            GitHub builds and publishes the image now, after every change you
            push, and every Monday.
          </span>
        </li>
        <li>
          <strong>Let your machines download it.</strong> GitHub keeps a new image private.
          {!hasPassword && (
            <> Either make it public under Packages, Package settings, Change visibility. Or keep
              it private and give the machine access:</>
          )}
          {hasPassword && <> Give each machine access:</>}
          <pre>sudo podman login --authfile /etc/ostree/auth.json ghcr.io</pre>
          <span className="form-hint">
            Run this on the machine. Use your GitHub name, and as the password a{' '}
            <a href="https://github.com/settings/tokens" target="_blank" rel="noopener">classic token</a> that
            only has <code>read:packages</code>.
          </span>
        </li>
        <li>
          <strong>Check it</strong> on the machine:
          <pre>sudo bootc upgrade --check</pre>
        </li>
      </ol>
    </>
  )
}

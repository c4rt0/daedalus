import { useWizard } from '../../hooks/useWizardState'
import { connectionProblems, emptyConnection, isKarg } from '../../utils/network'

export default function NetworkingStep() {
  const { state, dispatch } = useWizard()
  const connections = state.networkConfig

  function add(type) {
    const used = connections.map(c => c.name)
    const base = type === 'wifi' ? 'wifi' : 'wired'
    let name = base
    for (let n = 2; used.includes(name); n++) name = `${base}-${n}`
    dispatch({ type: 'ADD_LIST_ITEM', field: 'networkConfig', payload: { ...emptyConnection(type), name } })
  }

  return (
    <div className="step">
      <h2>Networking</h2>
      <p className="step-description">
        Wired connections already get an address automatically (DHCP), so
        you can skip this step. Add a connection for a fixed address, your
        own DNS servers, or Wi-Fi.
      </p>

      {connections.map((conn, i) => (
        <ConnectionCard
          key={i}
          id={`conn-${i}`}
          conn={conn}
          problems={connectionProblems(conn, connections.slice(0, i))}
          onChange={(key, value) => dispatch({ type: 'UPDATE_LIST_ITEM', field: 'networkConfig', index: i, key, value })}
          onRemove={() => dispatch({ type: 'REMOVE_LIST_ITEM', field: 'networkConfig', index: i })}
        />
      ))}

      <div className="button-row">
        <button className="btn btn-secondary" onClick={() => add('ethernet')}>+ Add wired</button>
        <button className="btn btn-secondary" onClick={() => add('wifi')}>+ Add Wi-Fi</button>
      </div>
    </div>
  )
}

function ConnectionCard({ id, conn, problems, onChange, onRemove }) {
  const karg = isKarg(conn)
  const wifi = conn.type === 'wifi'

  function field(key, label, placeholder, hint) {
    return (
      <div className="form-group">
        <label htmlFor={`${id}-${key}`}>{label}</label>
        <input
          id={`${id}-${key}`}
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={conn[key]}
          onChange={e => onChange(key, e.target.value)}
        />
        {hint && <span className="form-hint">{hint}</span>}
      </div>
    )
  }

  return (
    <div className="user-card">
      <div className="user-card-header">
        <h3>{wifi ? 'Wi-Fi' : 'Wired'}{!karg && conn.name && `: ${conn.name}`}</h3>
        <button className="btn-small" onClick={onRemove}>Remove</button>
      </div>

      {!wifi && (
        <div className="form-group">
          <label htmlFor={`${id}-writeAs`}>Write it as</label>
          <select id={`${id}-writeAs`} value={conn.writeAs} onChange={e => onChange('writeAs', e.target.value)}>
            <option value="keyfile">NetworkManager file (recommended)</option>
            <option value="karg">Kernel argument (ip=)</option>
          </select>
          <span className="form-hint">
            {karg
              ? 'For machines that need the network before the disk is mounted, such as network boot or remote disk unlock.'
              : 'Right for almost every machine.'}
          </span>
        </div>
      )}

      <div className="form-row">
        {!karg && field('name', 'Connection name', wifi ? 'wifi' : 'wired')}
        {field('iface', karg ? 'Interface' : 'Interface (optional)', wifi ? 'wlp2s0' : 'enp1s0',
          karg ? null : `Leave empty to use any ${wifi ? 'Wi-Fi' : 'wired'} interface`)}
      </div>

      {wifi && (
        <>
          <div className="form-row">
            {field('ssid', 'Network name (SSID)', 'My network')}
            {field('password', 'Password', 'Leave empty for an open network')}
          </div>
          {conn.password && (
            <div className="warning-banner">
              The password is stored as readable text in the Containerfile and
              in the image. Don't push the image to a public registry.
            </div>
          )}
          <span className="form-hint">Adds about 100 MB for Wi-Fi support and Intel firmware.</span>
        </>
      )}

      <div className="form-group">
        <label htmlFor={`${id}-method`}>IPv4 address</label>
        <select id={`${id}-method`} value={conn.method} onChange={e => onChange('method', e.target.value)}>
          <option value="auto">Automatic (DHCP)</option>
          <option value="manual">Fixed</option>
        </select>
      </div>

      {conn.method === 'manual' && (
        <div className="form-row">
          {field('address', 'Address and prefix', '192.168.1.10/24')}
          {field('gateway', 'Gateway', '192.168.1.1')}
        </div>
      )}
      {field('dns', 'DNS servers (optional)', '1.1.1.1, 9.9.9.9')}

      {problems.length > 0 && (
        <div className="form-hint text-warn">
          Left out of the files until this is fixed:
          <ul className="problem-list">
            {problems.map(p => <li key={p}>{p}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}

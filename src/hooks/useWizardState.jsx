import { createContext, useCallback, useContext, useEffect, useReducer, useState } from 'react'
import { initialState } from '../data/initialState'
import { isChanged, readLink, readSetup, toSetup } from '../utils/setup'

const WizardContext = createContext()

function reducer(state, action) {
  switch (action.type) {
    case 'LOAD_SETUP':
      return action.payload
    case 'SET_STEP':
      return { ...state, currentStep: action.payload }
    case 'UPDATE_FIELD':
      return { ...state, [action.field]: action.value }
    case 'ADD_PACKAGE':
      if (state.packages.includes(action.payload)) return state
      return { ...state, packages: [...state.packages, action.payload] }
    case 'REMOVE_PACKAGE':
      return { ...state, packages: state.packages.filter(p => p !== action.payload) }
    case 'ADD_PACKAGES': {
      const newPkgs = action.payload.filter(p => !state.packages.includes(p))
      return { ...state, packages: [...state.packages, ...newPkgs] }
    }
    case 'REMOVE_PACKAGES':
      return { ...state, packages: state.packages.filter(p => !action.payload.includes(p)) }
    case 'ADD_REPO':
      return { ...state, customRepos: [...state.customRepos, action.payload] }
    case 'REMOVE_REPO':
      return { ...state, customRepos: state.customRepos.filter((_, i) => i !== action.payload) }
    case 'TOGGLE_SERVICE': {
      const services = state.enabledServices.includes(action.payload)
        ? state.enabledServices.filter(s => s !== action.payload)
        : [...state.enabledServices, action.payload]
      return { ...state, enabledServices: services }
    }
    case 'ADD_FIREWALL_SERVICE':
      if (state.firewall.services.includes(action.payload)) return state
      return { ...state, firewall: { ...state.firewall, services: [...state.firewall.services, action.payload] } }
    case 'REMOVE_FIREWALL_SERVICE':
      return { ...state, firewall: { ...state.firewall, services: state.firewall.services.filter(s => s !== action.payload) } }
    case 'ADD_FIREWALL_PORT':
      if (state.firewall.ports.includes(action.payload)) return state
      return { ...state, firewall: { ...state.firewall, ports: [...state.firewall.ports, action.payload] } }
    case 'REMOVE_FIREWALL_PORT':
      return { ...state, firewall: { ...state.firewall, ports: state.firewall.ports.filter(p => p !== action.payload) } }
    case 'ADD_USER':
      return { ...state, users: [...state.users, { name: '', sshKeys: '', passwordHash: '', groups: [], shell: '/bin/bash', homeDir: '', ...action.payload }] }
    case 'UPDATE_USER': {
      const users = state.users.map((u, i) => i === action.index
        ? { ...u, [action.field]: action.value, ...(action.field === 'passwordHash' && { passwordMissing: false }) }
        : u)
      return { ...state, users }
    }
    case 'REMOVE_USER':
      return { ...state, users: state.users.filter((_, i) => i !== action.index) }
    case 'ADD_SYSTEMD_UNIT':
      return { ...state, systemdUnits: [...state.systemdUnits, action.payload] }
    case 'REMOVE_SYSTEMD_UNIT':
      return { ...state, systemdUnits: state.systemdUnits.filter((_, i) => i !== action.index) }
    case 'ADD_STORAGE_FILE':
      return { ...state, storageFiles: [...state.storageFiles, action.payload] }
    case 'REMOVE_STORAGE_FILE':
      return { ...state, storageFiles: state.storageFiles.filter((_, i) => i !== action.index) }
    case 'ADD_EXTENSION':
      if (state.extensions.includes(action.payload)) return state
      return { ...state, extensions: [...state.extensions, action.payload] }
    case 'REMOVE_EXTENSION':
      return { ...state, extensions: state.extensions.filter(e => e !== action.payload) }
    case 'ADD_LIST_ITEM':
      return { ...state, [action.field]: [...state[action.field], action.payload] }
    case 'UPDATE_LIST_ITEM':
      return {
        ...state,
        [action.field]: state[action.field].map((item, i) =>
          i === action.index
            ? { ...item, [action.key]: action.value, ...(action.key === 'password' && { passwordMissing: false }) }
            : item),
      }
    case 'REMOVE_LIST_ITEM':
      return { ...state, [action.field]: state[action.field].filter((_, i) => i !== action.index) }
    default:
      return state
  }
}

const STORAGE_KEY = 'daedalus-setup'

// The browser can refuse storage (private windows, full disk). The wizard works without it.
function restore() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? readSetup(JSON.parse(saved)) : initialState
  } catch {
    return initialState
  }
}

function autosave(state) {
  try {
    if (isChanged(state)) localStorage.setItem(STORAGE_KEY, JSON.stringify(toSetup(state, { step: true })))
    else localStorage.removeItem(STORAGE_KEY)
  } catch { /* see restore() */ }
}

export function WizardProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, restore)
  // { kind: 'ask' | 'opened' | 'error', source, setup, text }, shown by SetupNotice
  const [notice, setNotice] = useState(null)
  const [loadCount, setLoadCount] = useState(0)

  useEffect(() => autosave(state), [state])

  const load = useCallback((setup, source) => {
    dispatch({ type: 'LOAD_SETUP', payload: setup })
    setLoadCount(n => n + 1)
    setNotice(source === 'reset' ? null : { kind: 'opened', source })
  }, [])

  // Never replace someone's work without asking.
  const offer = useCallback((setup, source) => {
    if (isChanged(state)) setNotice({ kind: 'ask', source, setup })
    else load(setup, source)
  }, [state, load])

  useEffect(() => {
    async function openLink() {
      const hash = window.location.hash
      if (!hash.startsWith('#setup=')) return
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      try {
        offer(await readLink(hash), 'link')
      } catch (err) {
        setNotice({ kind: 'error', text: err.message })
      }
    }
    openLink()
    window.addEventListener('hashchange', openLink)
    return () => window.removeEventListener('hashchange', openLink)
  }, [offer])

  return (
    <WizardContext.Provider value={{ state, dispatch, notice, setNotice, load, offer, loadCount }}>
      {children}
    </WizardContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its provider
export function useWizard() {
  const context = useContext(WizardContext)
  if (!context) throw new Error('useWizard must be used within WizardProvider')
  return context
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ExtensionCatalog } from '../shared/extensions'
import { invoke } from './editor'
import { cloud } from './cloud-mode'

const empty = { skills: [], servers: [] }
const useEmptyCatalog = () => ({ catalog: empty, status: 'loaded' as const, reload: () => {} })

export const useCatalog = cloud ? useEmptyCatalog : useExtensionCatalog

function useExtensionCatalog() {
  const [catalog, setCatalog] = useState<ExtensionCatalog>({ skills: [], servers: [] })
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading')
  const latest = useRef(0)
  const reload = useCallback(async () => {
    const request = ++latest.current
    try {
      const result = await invoke('extensions')
      if (request !== latest.current) return
      if (!Array.isArray(result?.skills) || !Array.isArray(result?.servers)) {
        setStatus('failed')
        return
      }
      setCatalog(result)
      setStatus('loaded')
    } catch {
      if (request === latest.current) setStatus('failed')
    }
  }, [])
  useEffect(() => {
    void reload()
    window.addEventListener('extensions-changed', reload)
    return () => {
      latest.current++
      window.removeEventListener('extensions-changed', reload)
    }
  }, [reload])
  return { catalog, status, reload }
}

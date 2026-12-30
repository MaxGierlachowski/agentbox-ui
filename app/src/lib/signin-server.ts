// The server the sign-in page uses: the one somebody chose last, else the build's own (PRESET), else none.
import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { PRESET, type Server } from './signin'

const KEY = 'hk_signin_server'

export async function savedServer(): Promise<Server | null> {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) || 'null') ?? PRESET } catch { return PRESET }
}
export const saveServer = (server: Server) => (server.host === PRESET?.host ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, JSON.stringify(server))).catch(() => {})

/** undefined while it is read. */
export function useServer() {
  const [server, setServer] = useState<Server | null>()
  useEffect(() => { savedServer().then(setServer) }, [])
  return [server, (next: Server) => { setServer(next); void saveServer(next) }] as const
}

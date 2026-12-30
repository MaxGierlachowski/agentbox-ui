// What this device says about itself when it signs in or joins.
import { Platform } from 'react-native'
import { deviceId, deviceName } from './connection'
import type { Device } from './signin'

export async function thisDevice(): Promise<Device> {
  const name = deviceName()
  const phone = Platform.OS !== 'web' || /iPhone|iPad|Android/.test(name)
  return { irohId: await deviceId(), name, kind: phone ? 'phone' : 'laptop' }
}

import type { ComponentProps } from 'react'
import { Modal } from 'react-native'
import { Panel, useWide } from '@/components/library/parts'

/** The panel over the whole window: Settings scroll, and a panel inside them would scroll along. On a phone it is a screen anyway. */
export function ProgramDialog(props: Omit<ComponentProps<typeof Panel>, 'open'>) {
  const panel = <Panel open width={480} {...props} />
  return useWide() ? <Modal visible transparent animationType="none" onRequestClose={props.onBack ?? props.onClose}>{panel}</Modal> : panel
}

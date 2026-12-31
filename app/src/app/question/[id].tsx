import { useLocalSearchParams } from 'expo-router'
import { BoxThread } from '@/components/boxes/BoxThread'

/** A question of a connected box as a screen (phone, narrow window). The wide layout shows the same view next to the chat. */
export default function QuestionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <BoxThread id={String(id)} />
}

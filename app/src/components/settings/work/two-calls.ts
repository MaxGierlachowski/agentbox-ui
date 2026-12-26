// Routes that delete something on the box: the first call changes nothing and says what is at stake, its `confirm`
// goes back with the second. If the state changed in between, the box asks again with the new one.
import { boxPost } from '@/lib/box-api'

type Answer = { done: boolean; confirm: string | null }

/** The box's last answer, or null when the owner said no. */
export async function twoCalls<T extends Answer>(route: string, input: Record<string, unknown>, ask: (atStake: T) => Promise<boolean>): Promise<T | null> {
  let answer = await boxPost<T>(route, input)
  while (!answer.done) {
    if (!(await ask(answer))) return null
    answer = await boxPost<T>(route, { ...input, confirm: answer.confirm }, 120_000)
  }
  return answer
}

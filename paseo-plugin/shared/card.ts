import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

export const createCard = defineRpc({
  name: 'card.create',
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ id: z.string() }),
})

// Each part of the setup as its own widget: Ace shows them in the chat, a card and the settings show the same.
import type { ComponentType } from 'react'
import type { SetupId } from '@/lib/box-api'
import type { StepProps } from './kit'
import { StepAi } from './StepAi'
import { StepApps } from './StepApps'
import { StepCode } from './StepCode'
import { StepPhone } from './StepPhone'
import { StepRoutines } from './StepRoutines'
import { StepSkills } from './StepSkills'
import { StepYou } from './StepYou'

export const SETUP_WIDGETS: Partial<Record<SetupId, ComponentType<StepProps>>> = {
  ai: StepAi, you: StepYou, repos: StepCode, accounts: StepApps, toolkit: StepSkills, routines: StepRoutines, devices: StepPhone,
}

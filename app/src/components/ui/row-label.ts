import { createContext } from 'react'

/** What a switch or field without its own label is for: the label of the row around it (SettingRow). */
export const RowLabel = createContext<string | undefined>(undefined)

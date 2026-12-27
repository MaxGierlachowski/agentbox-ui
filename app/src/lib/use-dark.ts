import { useLayoutEffect } from 'react'
import { keepDark } from './theme-mode'

/** The way from the first start to the board is dark on every device; the owner's own setting counts from the board on. */
export const useDark = () => useLayoutEffect(keepDark, [])

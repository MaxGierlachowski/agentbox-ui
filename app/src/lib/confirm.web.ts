// Web / desktop variant of confirm.ts. The prototype runs in a frame that shows no browser dialogs: it asks in the page.
import { ask } from '@/proto/ask'

export const confirm = (title: string, message: string, action: string) => ask({ title, message, action, cancel: true })
export const notice = (title: string, message: string) => { void ask({ title, message, action: 'OK', cancel: false }) }

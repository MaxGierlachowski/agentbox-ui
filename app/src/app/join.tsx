// Joining a team with an invitation (link or QR code), or choosing a new password with a link from an admin
// (lib/join.ts). The link itself stays in memory: this page has no parameters, and a reload needs the link again.
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, View, TextInput } from 'react-native'
import { Redirect, router } from 'expo-router'
import { AceWaiting } from '@/components/ace/AceWaiting'
import { Field, LoginField, Page, PasswordField, Problem } from '@/components/signin/parts'
import { joinProblem } from '@/components/signin/reasons'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { dropInvitation, heldInvitation, invitingBox, JoinError, lookAtInvitation, redeemInvitation, setNewPassword, type Offer } from '@/lib/join'
import { afterConnect } from '@/lib/onboarding'
import type { Connection } from '@/lib/signin'
import { bootstrap, connectBox, pauseAccount, toast } from '@/lib/store'
import { thisDevice } from '@/lib/this-device'

const MIN_PASSWORD = 12
const isLogin = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) || /^[a-z0-9][a-z0-9._-]{1,31}$/.test(text)

type Step =
  | { at: 'look' } | { at: 'form'; offer: Offer } | { at: 'connecting' }
  | { at: 'gone'; text: string }
  /** Joined; where to sign in from now on is worth knowing once. */
  | { at: 'joined'; server: string; team: string }
  | { at: 'unreachable'; box: Connection; server?: string }

export default function JoinScreen() {
  const [held] = useState(heldInvitation)
  const [step, setStep] = useState<Step>({ at: 'look' })
  const opened = useRef(false) // the account of the invitation is open: nothing to go back to

  useEffect(() => {
    if (!held) return
    const look = async () => {
      await pauseAccount()
      setStep({ at: 'form', offer: await lookAtInvitation() })
    }
    look().catch((e) => setStep({ at: 'gone', text: joinProblem(e) }))
    // Left without joining: the account from before opens again.
    return () => { dropInvitation(); if (!opened.current) bootstrap() }
  }, [held])

  if (!held) return <Redirect href="/signin" />

  const leave = () => router.replace('/')
  const connectTo = async (box: Connection, server?: string) => {
    setStep({ at: 'connecting' })
    try {
      await connectBox(box, server)
      opened.current = true
      haptic('success')
      if (server) setStep({ at: 'joined', server, team: box.name })
      else await afterConnect()
    } catch { haptic('warning'); setStep({ at: 'unreachable', box, server }) }
  }

  switch (step.at) {
    case 'look': return <View className="flex-1 bg-background"><AceWaiting now label={t('Einladung wird geöffnet …')} /></View>
    case 'connecting': return <View className="flex-1 bg-background"><AceWaiting now label={t('Agentbox wird geöffnet …')} /></View>
    case 'gone':
      return <Page title={t('Das geht so nicht mehr')} text={step.text} testID="join-gone"><Button size="lg" onPress={leave} testID="join-leave"><Text>{t('Weiter@@tour')}</Text></Button></Page>
    case 'unreachable':
      return (
        <Page title={t('Fast geschafft')} text={t('Du gehörst jetzt zum Team, aber {name} antwortet gerade nicht.', { name: step.box.name })} testID="join-unreachable">
          <Button size="lg" onPress={() => connectTo(step.box, step.server)}><Text>{t('Noch einmal versuchen')}</Text></Button>
        </Page>
      )
    case 'joined':
      return (
        <Page title={t('Du bist dabei')} text={t('Auf anderen Geräten meldest du dich mit deinem Passwort an. Trage dort bei Server diese Adresse ein:')} testID="join-done">
          <View className="rounded-xl border border-border bg-muted/50 px-4 py-3"><Text className="text-lg font-semibold" selectable testID="join-server">{step.server}</Text></View>
          <Button size="lg" onPress={afterConnect} testID="join-open"><Text>{t('{name} öffnen', { name: step.team })}</Text></Button>
        </Page>
      )
    case 'form':
      return step.offer.kind === 'invite'
        ? <JoinForm offer={step.offer} onLeave={leave} onGone={(text) => setStep({ at: 'gone', text })} onJoined={(server) => connectTo(invitingBox(step.offer.team), server)} />
        : <NewPassword offer={step.offer} onLeave={leave} onGone={(text) => setStep({ at: 'gone', text })} />
  }
}

/** Sends the form once; a link that no longer works ends the page, everything else shows above the button. */
function useSubmit(send: () => Promise<void>, onGone: (text: string) => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    if (busy) return
    setBusy(true); setError('')
    try { await send() } catch (e) {
      haptic('warning')
      if (e instanceof JoinError && ['expired', 'used', 'revoked', 'renewed', 'unknown'].includes(e.reason)) onGone(joinProblem(e))
      else setError(joinProblem(e))
    }
    setBusy(false)
  }
  return { busy, error, submit }
}

function JoinForm({ offer, onLeave, onGone, onJoined }: { offer: Offer; onLeave: () => void; onGone: (text: string) => void; onJoined: (server?: string) => void }) {
  const [name, setName] = useState(offer.name)
  const [login, setLogin] = useState(offer.email ?? '')
  const [password, setPassword] = useState('')
  const loginField = useRef<ComponentRef<typeof TextInput>>(null)
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null)
  const [left, setLeft] = useState(false)
  const loginOk = isLogin(login.trim().toLowerCase())
  const ready = !!name.trim() && loginOk && password.length >= MIN_PASSWORD
  const { busy, error, submit } = useSubmit(async () => {
    const { server } = await redeemInvitation({ name: name.trim(), login: login.trim().toLowerCase(), password, device: await thisDevice() })
    onJoined(server ?? undefined)
  }, onGone)
  return (
    <Page
      title={t('Willkommen bei {team}', { team: offer.team })}
      text={offer.invitedBy ? t('{name} hat dich eingeladen. Wähle, womit du dich künftig anmeldest.', { name: offer.invitedBy }) : t('Wähle, womit du dich künftig anmeldest.')}
      onBack={onLeave}
      testID="join-screen"
    >
      <View className="gap-5" accessibilityRole={'form' as 'none'}>
        <Field label={t('Dein Name')} value={name} onChangeText={setName} editable={!busy} maxLength={80} autoComplete="name" textContentType="name" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => loginField.current?.focus()} testID="join-name" />
        <LoginField ref={loginField} value={login} onChangeText={setLogin} onBlur={() => setLeft(true)} note={left && login.trim() && !loginOk ? t('Eine Mailadresse, oder ein Benutzername aus mindestens zwei Buchstaben oder Ziffern ohne Leerzeichen.') : undefined} editable={!busy} onSubmitEditing={() => passwordField.current?.focus()} testID="join-login" />
        <PasswordField fresh ref={passwordField} value={password} onChangeText={setPassword} editable={!busy} onSubmitEditing={() => ready && submit()} note={t('Mindestens {n} Zeichen.', { n: MIN_PASSWORD })} testID="join-password" />
        {!!error && <Problem>{error}</Problem>}
        <Button size="lg" className="h-12" onPress={submit} disabled={busy || !ready} testID="join-submit">{busy ? <ActivityIndicator color="#fff" /> : <Text>{t('Beitreten')}</Text>}</Button>
      </View>
    </Page>
  )
}

function NewPassword({ offer, onLeave, onGone }: { offer: Offer; onLeave: () => void; onGone: (text: string) => void }) {
  const [password, setPassword] = useState('')
  const ready = password.length >= MIN_PASSWORD
  const { busy, error, submit } = useSubmit(async () => {
    await setNewPassword(password)
    toast(t('Neues Passwort gespeichert. Melde dich damit an.'), 'success')
    router.replace('/signin?add=1')
  }, onGone)
  return (
    <Page title={t('Neues Passwort')} text={t('Für {name} bei {team}.', { name: offer.name, team: offer.team })} onBack={onLeave} testID="join-new-password">
      <View className="gap-5" accessibilityRole={'form' as 'none'}>
        <PasswordField fresh label={t('Neues Passwort')} value={password} onChangeText={setPassword} editable={!busy} onSubmitEditing={() => ready && submit()} note={t('Mindestens {n} Zeichen.', { n: MIN_PASSWORD })} testID="join-password" />
        {!!error && <Problem>{error}</Problem>}
        <Button size="lg" className="h-12" onPress={submit} disabled={busy || !ready} testID="join-submit">{busy ? <ActivityIndicator color="#fff" /> : <Text>{t('Passwort speichern')}</Text>}</Button>
      </View>
    </Page>
  )
}

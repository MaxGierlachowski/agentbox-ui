// What the pages without an open account share: signing in (app/signin.tsx), joining (app/join.tsx) and pairing by link.
import { useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions, TextInput } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ArrowLeft, CircleAlert, Eye, EyeOff } from 'lucide-react-native'
import { BrandTile } from '@/components/BrandTile'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { layoutFor } from '@/lib/nav'
import { shadow } from '@/lib/shadow'
import { cn } from '@/lib/utils'

/** The app's mark, a title and the form: a card on wide screens, the whole page on a phone. `below` stands under it. */
export function Page({ title, text, onBack, below, children, testID }: { title: string; text?: ReactNode; onBack?: () => void; below?: ReactNode; children: ReactNode; testID?: string }) {
  const wide = layoutFor(useWindowDimensions().width) !== 'phone'
  return (
    <SafeAreaView className={cn('flex-1', wide ? 'bg-muted/40' : 'bg-background')} testID={testID}>
      <KeyboardAvoider className="flex-1">
        <ScrollView contentContainerClassName={cn('flex-grow items-center p-6', wide && 'justify-center')} keyboardShouldPersistTaps="handled">
          <View className={cn('w-full max-w-[420px] gap-7', wide ? 'rounded-2xl border border-border bg-card p-8' : 'pt-10')} style={wide ? shadow('sm') : undefined}>
            <View className="gap-5">
              <BrandTile size={wide ? 48 : 56} />
              <View className="gap-1.5">
                <Text className="text-2xl font-semibold tracking-tight" accessibilityRole="header">{title}</Text>
                {!!text && <Text className="text-touch leading-6 text-muted-foreground">{text}</Text>}
              </View>
            </View>
            {children}
          </View>
          {!!below && <View className="w-full max-w-[420px] pt-5">{below}</View>}
        </ScrollView>
      </KeyboardAvoider>
      {onBack && <Button variant="ghost" size="icon" className="absolute left-2 top-2 z-10" onPress={onBack} accessibilityLabel={t('Zurück')} testID="signin-back"><Icon as={ArrowLeft} /></Button>}
    </SafeAreaView>
  )
}

type FieldProps = Omit<ComponentProps<typeof Input>, 'ref'> & { label: string; note?: string; ref?: Ref<ComponentRef<typeof TextInput>> }
export function Field({ label, note, ...props }: FieldProps) {
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium">{label}</Text>
      <Input className="min-h-12 px-3 text-base" accessibilityLabel={label} {...props} />
      {!!note && <Text className="text-xs leading-5 text-muted-foreground">{note}</Text>}
    </View>
  )
}

/** Mail address or username. */
export const LoginField = (props: Omit<FieldProps, 'label'>) => (
  <Field label={t('Mail oder Benutzername')} autoCapitalize="none" autoCorrect={false} spellCheck={false} keyboardType="email-address" autoComplete="username" textContentType="username" returnKeyType="next" submitBehavior="submit" testID="signin-login" {...props} />
)

/** `fresh`: a new password is chosen here, so a password manager offers one instead of filling in the old. */
export function PasswordField({ fresh = false, label = t('Passwort'), note, ...props }: Partial<FieldProps> & { fresh?: boolean }) {
  const [shown, setShown] = useState(false)
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium">{label}</Text>
      <View>
        <Input className="min-h-12 px-3 pr-12 text-base" accessibilityLabel={label} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete={fresh ? 'new-password' : 'current-password'} textContentType={fresh ? 'newPassword' : 'password'} returnKeyType="go" testID="signin-password" {...props} />
        <Pressable className="absolute bottom-0 right-0 top-0 w-12 items-center justify-center" onPress={() => setShown(!shown)} accessibilityRole="button" accessibilityLabel={shown ? t('Passwort verbergen') : t('Passwort zeigen')} testID="signin-password-show">
          <Icon as={shown ? EyeOff : Eye} size={18} tone="muted-foreground" />
        </Pressable>
      </View>
      {!!note && <Text className="text-xs leading-5 text-muted-foreground">{note}</Text>}
    </View>
  )
}

export const Problem = ({ children }: { children: ReactNode }) => (
  <View className="flex-row gap-2.5 rounded-lg bg-destructive/10 px-3 py-2.5" role="alert" testID="signin-error">
    <View className="pt-0.5"><Icon as={CircleAlert} size={16} tone="destructive" /></View>
    <Text className="flex-1 text-sm leading-5 text-destructive">{children}</Text>
  </View>
)

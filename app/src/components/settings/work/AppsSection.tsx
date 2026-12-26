import { t } from '@/lib/i18n'
import { ToolsPage } from './ToolsPage'

export const AppsSection = () => <ToolsPage part="accounts" kinds={['mcp']} label={t('Empfohlene Apps verbinden')} title={t('Verbindungen')} search={t('App oder Dienst suchen')} />

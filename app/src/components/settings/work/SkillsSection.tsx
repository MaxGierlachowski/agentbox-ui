import { t } from '@/lib/i18n'
import { ToolsPage } from './ToolsPage'

export const SkillsSection = () => <ToolsPage part="toolkit" kinds={['skill', 'cli']} label={t('Empfohlene Fähigkeiten auswählen')} title={t('Fähigkeiten und Werkzeuge')} search={t('Fähigkeit oder Werkzeug suchen')} />

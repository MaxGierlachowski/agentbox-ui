import base from './playwright.config'
export default { ...base, workers: 4, projects: base.projects!.filter((p) => p.name === 'chromium').map((p) => ({ ...p, use: { ...p.use, launchOptions: { executablePath: '/opt/pw-browsers/chromium' } } })) }

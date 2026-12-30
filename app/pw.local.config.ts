import base from '/home/claude/agentbox-ui/app/playwright.config'
export default { ...base, testDir: '/home/claude/agentbox-ui/app/e2e', outputDir: '/tmp/pw-out', projects: [{ name:'chromium', use: { ...base.projects![1].use, launchOptions: { executablePath: '/opt/pw-browsers/chromium' } } }] }

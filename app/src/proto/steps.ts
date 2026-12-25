// What the setup is made of: the steps, and per kind of work what Ace offers.
import { AppWindow, AudioLines, Clock, FolderGit2, Globe, Plug, Smartphone, Sparkles, UserRound, type LucideIcon } from 'lucide-react-native'
import type { ProtoState, Role, StepId } from './state'

export const ROLES: { id: Role; label: string; words: RegExp }[] = [
  { id: 'software', label: 'Software', words: /develop|software|engineer|cod(e|ing)|program|web ?dev|devops|cto/i },
  { id: 'finance', label: 'Finance', words: /financ|cfo|account(ant|ing)|controll|invoice|tax|bookkeep/i },
  { id: 'founder', label: 'Founder', words: /found|ceo|startup|own(er)?|business|compan|manag/i },
  { id: 'support', label: 'Customer support', words: /support|customer|service|helpdesk|ticket/i },
  { id: 'marketing', label: 'Marketing', words: /market|content|social|seo|brand|copy|campaign/i },
  { id: 'personal', label: 'Personal life', words: /personal|private|home|family|house|student|travel/i },
]
export const roleLabel = (r: Role | null) => ROLES.find((x) => x.id === r)?.label ?? ''

export type AppInfo = { id: string; name: string; brand?: string; icon?: LucideIcon; gives: string }
const GOOGLE: AppInfo[] = [
  { id: 'gmail', name: 'Gmail', brand: 'gmail', gives: 'Reads your mails and drafts answers. Sends only after your yes.' },
  { id: 'calendar', name: 'Google Calendar', brand: 'googlecalendar', gives: 'Knows your day and finds free time.' },
]
const APP: Record<string, AppInfo> = {
  slack: { id: 'slack', name: 'Slack', icon: AudioLines, gives: 'Reads the channels you pick and answers when you ask.' },
  linear: { id: 'linear', name: 'Linear', brand: 'linear', gives: 'Turns issues into cards and keeps them up to date.' },
  notion: { id: 'notion', name: 'Notion', brand: 'notion', gives: 'Finds and writes your pages and notes.' },
  stripe: { id: 'stripe', name: 'Stripe', brand: 'stripe', gives: 'Looks up payments and invoices. Read only.' },
  drive: { id: 'drive', name: 'Google Drive', brand: 'googledrive', gives: 'Works with your files and sheets.' },
  todoist: { id: 'todoist', name: 'Todoist', brand: 'todoist', gives: 'Keeps your lists in order.' },
}
export type Skill = { id: string; name: string; why: string }
export type Routine = { id: string; name: string; what: string; time: string; when: string; cron: string }
type RoleInfo = { asks: string; apps: AppInfo[]; skills: Skill[]; routines: Routine[]; first: { title: string; prompt: string; note: string; reply: string; steps: string[] }[] }

export const ROLE: Record<Role, RoleInfo> = {
  software: {
    asks: 'Where does your team talk and plan? I can keep both in view.',
    apps: [APP.slack, APP.linear, APP.notion],
    skills: [
      { id: 'pr', name: 'Work with pull requests', why: 'webshop is on GitHub, so I open pull requests and never push to main.' },
      { id: 'browser', name: 'Check websites in the browser', why: 'webshop has browser tests. I can try every change myself and send a screenshot.' },
      { id: 'next', name: 'Next.js', why: 'webshop is built with it.' },
    ],
    routines: [
      { id: 'reviews', name: 'Open reviews', what: 'Which pull requests wait for you, and what I would do first.', time: '08:30', when: 'On weekdays', cron: '30 8 * * 1-5' },
      { id: 'deps', name: 'Updates and security', what: 'Checks your projects for risky packages and prepares the fix.', time: '09:00', when: 'Every Monday', cron: '0 9 * * 1' },
    ],
    first: [
      {
        title: 'Fix the wrong total in the cart', prompt: 'The cart of webshop shows a wrong total when a discount is used. Find out why and fix it.', note: 'Open issue in webshop',
        steps: ['Reading the issue …', 'Looking through the cart in webshop …', 'Writing a test that shows the error …', 'Fixing the total …', 'Trying it in the browser …'],
        reply: 'Fixed. The discount was taken off twice when a voucher and a sale price came together.\n\n- The total is now calculated in one place\n- I added a test for it, all 48 tests pass\n- I tried it in the browser with three carts\n\nThe change waits as a **pull request** in webshop. Shall I merge it, or do you want to look first?',
      },
      {
        title: 'Explain how webshop is built', prompt: 'Look at webshop and explain in simple words how it is built and what looks risky.', note: 'Good to see how I read a project',
        steps: ['Opening webshop …', 'Reading the most important files …', 'Writing the summary …'],
        reply: 'Here is webshop in short.\n\n- A **Next.js** shop with 34 pages, payments run through Stripe\n- The tests cover the cart and the checkout, not the search\n- Two things look risky: an old login package, and prices that are rounded in three places\n\nI would start with the login package. Shall I?',
      },
    ],
  },
  finance: {
    asks: 'Where do your numbers and mails live? Connect what you use, I only read until you say otherwise.',
    apps: [...GOOGLE, APP.drive, APP.stripe],
    skills: [
      { id: 'invoices', name: 'Read invoices', why: 'You work in finance. I check sums, tax and due dates.' },
      { id: 'sheets', name: 'Spreadsheets', why: 'So you get numbers as a sheet you can go on with.' },
      { id: 'reports', name: 'Monthly reports', why: 'Same shape every month, with the source of every number.' },
    ],
    routines: [
      { id: 'due', name: 'Invoices that are due', what: 'What has to be paid this week and what looks odd.', time: '08:00', when: 'Every Monday', cron: '0 8 * * 1' },
      { id: 'mail', name: 'Morning mail', what: 'The mails that need you, with a drafted answer.', time: '08:30', when: 'On weekdays', cron: '30 8 * * 1-5' },
    ],
    first: [
      {
        title: 'Overview of this month’s invoices', prompt: 'Collect the invoices of this month from my mails and make an overview with sums and due dates.', note: 'From your mails',
        steps: ['Looking through your mails …', 'Reading 14 invoices …', 'Checking sums and tax …', 'Building the overview …'],
        reply: 'The overview is ready: **14 invoices, €8,412.60** in total.\n\n- 3 are due this week, together €1,940.00\n- One looks wrong: the hosting invoice has the tax twice\n- Everything is in a sheet, with a link to each mail\n\nShall I write to the hosting company about the tax? You see the mail first.',
      },
      {
        title: 'Compare the last three months', prompt: 'Compare income and costs of the last three months and tell me what changed.', note: 'From Stripe and your sheets',
        steps: ['Reading the payments …', 'Sorting the costs …', 'Comparing the months …'],
        reply: 'Income went up by **12 %**, costs by **4 %**.\n\n- Most of the growth comes from yearly plans\n- Travel costs doubled in November\n- Software costs fell because two tools were canceled\n\nI put the table on the card. Do you want this every month?',
      },
    ],
  },
  founder: {
    asks: 'What do you run your company with? Connect what you like, the rest can wait.',
    apps: [...GOOGLE, APP.notion, APP.stripe, APP.slack],
    skills: [
      { id: 'research', name: 'Research', why: 'Markets, competitors and prices, always with sources.' },
      { id: 'docs', name: 'Documents and slides', why: 'Offers, plans and decks you can send right away.' },
      { id: 'mail', name: 'Mail in your tone', why: 'I learn from your sent mails how you write.' },
    ],
    routines: [
      { id: 'day', name: 'Your day', what: 'Meetings, open questions and the one thing that matters.', time: '07:30', when: 'On weekdays', cron: '30 7 * * 1-5' },
      { id: 'week', name: 'Week in numbers', what: 'Income, customers and what changed.', time: '16:00', when: 'Every Friday', cron: '0 16 * * 5' },
    ],
    first: [
      {
        title: 'Find out what three competitors charge', prompt: 'Find three competitors, compare their prices and tell me where we stand.', note: 'A table with sources',
        steps: ['Searching for competitors …', 'Reading 12 pages …', 'Comparing the prices …'],
        reply: 'Here are three that come closest to you.\n\n- **North** is the cheapest at €19, but charges for support\n- **Pine** sits at €35 and includes a call every month\n- **Orbit** hides its price, customers talk about €50\n\nYou could go up to €32 without being the most expensive. Shall I draft the price page?',
      },
      {
        title: 'Prepare my week', prompt: 'Look at my calendar and open mails and prepare my week.', note: 'From calendar and mail',
        steps: ['Reading your calendar …', 'Looking for open questions …', 'Preparing the meetings …'],
        reply: 'Your week is prepared.\n\n- 9 meetings, two of them overlap on Wednesday\n- 4 mails wait for a decision from you\n- For the investor call I collected the last numbers\n\nShall I move the call on Wednesday to Thursday morning?',
      },
    ],
  },
  support: {
    asks: 'Where do your customers write to you?',
    apps: [GOOGLE[0], APP.slack, APP.linear, APP.notion],
    skills: [
      { id: 'answers', name: 'Draft answers', why: 'In your tone, from what you answered before.' },
      { id: 'sort', name: 'Sort requests', why: 'Urgent first, the same question together.' },
      { id: 'help', name: 'Help articles', why: 'Turns questions that come often into an article.' },
    ],
    routines: [
      { id: 'inbox', name: 'New requests', what: 'What came in, with drafted answers for the easy ones.', time: '08:00', when: 'On weekdays', cron: '0 8 * * 1-5' },
      { id: 'top', name: 'Questions of the week', what: 'What people asked most, and what would help them.', time: '15:00', when: 'Every Friday', cron: '0 15 * * 5' },
    ],
    first: [
      {
        title: 'Draft answers to the open requests', prompt: 'Look at the open customer mails and draft an answer to each.', note: 'You check, then I send',
        steps: ['Reading 11 mails …', 'Looking how you answered before …', 'Writing the drafts …'],
        reply: 'I drafted **8 of 11** answers.\n\n- 5 were about a late delivery, they get the same answer with their own date\n- 3 were about returns\n- 3 need you: one is angry, two want a discount\n\nDo you want to read the drafts before I put them into your mailbox?',
      },
      {
        title: 'What do customers ask most?', prompt: 'Look at the last 200 requests and tell me what customers ask most.', note: 'With ideas for help articles',
        steps: ['Reading 200 requests …', 'Putting the same questions together …', 'Writing the summary …'],
        reply: 'Three questions make up more than half.\n\n- Where is my parcel? **31 %**\n- How do I return something? **16 %**\n- Can I change my address? **9 %**\n\nA short article for each would save you about 6 hours a week. Shall I write them?',
      },
    ],
  },
  marketing: {
    asks: 'Where do your content and plans live?',
    apps: [APP.notion, ...GOOGLE, APP.drive, APP.slack],
    skills: [
      { id: 'write', name: 'Write in your voice', why: 'I learn from texts you already published.' },
      { id: 'images', name: 'Pictures and slides', why: 'For posts, newsletters and decks.' },
      { id: 'seo', name: 'Be found on Google', why: 'Checks pages and suggests better titles.' },
    ],
    routines: [
      { id: 'ideas', name: 'Ideas for the week', what: 'Five topics that fit you, with a first line each.', time: '09:00', when: 'Every Monday', cron: '0 9 * * 1' },
      { id: 'watch', name: 'What others publish', what: 'New posts of three competitors, in short.', time: '10:00', when: 'Every Wednesday', cron: '0 10 * * 3' },
    ],
    first: [
      {
        title: 'Plan posts for the next two weeks', prompt: 'Plan our posts for the next two weeks with topic, text and picture idea.', note: 'Six posts, ready to check',
        steps: ['Reading your last posts …', 'Collecting topics …', 'Writing six drafts …'],
        reply: 'Six posts are ready, three per week.\n\n- Two show how customers use you\n- Two answer questions people search for\n- Two look behind the scenes\n\nEach has a text and an idea for the picture. Shall I make the pictures next?',
      },
      {
        title: 'Check our homepage', prompt: 'Look at our homepage like a new visitor and tell me what to improve.', note: 'With screenshots',
        steps: ['Opening the homepage …', 'Trying it on a phone …', 'Writing down ideas …'],
        reply: 'I looked at it like somebody who sees you for the first time.\n\n- It takes a while until it is clear **what you sell**\n- The button is below the first screen on a phone\n- Loading takes 4.1 seconds, a large video is the reason\n\nI can draft a new first screen. Shall I?',
      },
    ],
  },
  personal: {
    asks: 'What do you organise your days with?',
    apps: [...GOOGLE, APP.todoist, APP.notion],
    skills: [
      { id: 'trips', name: 'Plan trips', why: 'Trains, hotels and a plan that fits everybody.' },
      { id: 'papers', name: 'Letters and papers', why: 'Explains them and drafts the answer.' },
      { id: 'home', name: 'Household', why: 'Shopping lists, repairs and reminders.' },
    ],
    routines: [
      { id: 'day', name: 'Your day', what: 'Appointments, weather and what you wanted to do.', time: '07:30', when: 'Every day', cron: '30 7 * * *' },
      { id: 'weekend', name: 'Ideas for the weekend', what: 'Three things nearby that fit the weather.', time: '17:00', when: 'Every Thursday', cron: '0 17 * * 4' },
    ],
    first: [
      {
        title: 'Plan a weekend in Lisbon', prompt: 'Plan a weekend in Lisbon for two, with flights, a small hotel and a plan for each day.', note: 'Flights, hotel and a plan',
        steps: ['Looking for flights …', 'Comparing 18 hotels …', 'Making a plan for each day …'],
        reply: 'Here is a weekend that fits.\n\n- Flights on Friday at 17:40, back on Sunday at 20:15, **€168** each\n- A small hotel in Alfama, €94 a night, free to cancel\n- A plan for both days with two tables to book\n\nShall I book the tables? The flights I leave to you.',
      },
      {
        title: 'Plan meals for the week', prompt: 'Plan simple dinners for this week and make a shopping list.', note: 'Five dinners and one list',
        steps: ['Collecting ideas …', 'Writing the shopping list …'],
        reply: 'Five dinners, none takes longer than 30 minutes.\n\n- Monday pasta with lemon, Tuesday curry, Wednesday soup\n- Thursday tacos, Friday pizza from the tray\n- One shopping list, sorted by shelf, about €42\n\nDo you want this every Sunday?',
      },
    ],
  },
}

export type StepInfo = {
  title: string
  /** In Settings and the summary. */
  short: string
  icon: LucideIcon
  minutes: number
  why: string
  gets: string[]
  safe: string
  faq: { q: string; a: string }[]
}
export const STEP: Record<StepId, StepInfo> = {
  ai: {
    title: 'Connect your Claude account', short: 'AI account', icon: Sparkles, minutes: 1,
    why: 'Ace thinks with Claude. Without an account he can show you everything, but he cannot answer or work.',
    gets: ['Ace answers and starts working', 'Your coding agents use the same account', 'You can add a second one later'],
    safe: 'The sign in goes straight from your browser to your Agentbox. We never see it.',
    faq: [
      { q: 'Which plan do I need?', a: 'Any paid Claude plan works. With a bigger plan Ace can work longer before he has to pause.' },
      { q: 'What does it cost?', a: 'Nothing on top of your Claude plan. In Settings under Usage you see what Ace used and what for.' },
    ],
  },
  you: {
    title: 'Tell Ace who you are', short: 'You', icon: UserRound, minutes: 1,
    why: 'When Ace knows what you do, he suggests the right tools and asks fewer questions.',
    gets: ['Skills and routines that fit your work', 'Answers in the way you like them'],
    safe: 'Ace keeps this in his memory on your Agentbox. You can read and change it any time.',
    faq: [{ q: 'Can I change this later?', a: 'Yes. Tell Ace in any chat, or change it in Settings under Memory.' }],
  },
  code: {
    title: 'Connect your code', short: 'Code and projects', icon: FolderGit2, minutes: 2,
    why: 'Ace brings your projects to your Agentbox and works on them there. You get pull requests, nothing goes live without you.',
    gets: ['Your repositories become projects on the board', 'A key for this box is made and added for you', 'Coding agents can start right away'],
    safe: 'The key is made on your Agentbox and never leaves it. You can take it back at GitHub at any time.',
    faq: [
      { q: 'Can Ace change my main branch?', a: 'No. He works on his own branch and opens a pull request.' },
      { q: 'We use more than one service', a: 'You can connect GitHub, GitLab and Bitbucket side by side.' },
    ],
  },
  apps: {
    title: 'Connect your apps', short: 'Apps and services', icon: Plug, minutes: 2,
    why: 'With your mail, calendar and tools Ace knows what is going on and can prepare things before you ask.',
    gets: ['Ace finds what you mean without copying and pasting', 'Routines like a morning overview get useful'],
    safe: 'You sign in at the service itself. Ace reads, and asks before he sends or changes anything.',
    faq: [
      { q: 'Can Ace send mails for me?', a: 'He writes drafts. He sends only when you say yes, or when you allow it under How Ace works.' },
      { q: 'My app is not in the list', a: 'Then sign in to it in the browser of your Agentbox. Ace can use it there.' },
    ],
  },
  skills: {
    title: 'Give Ace the right skills', short: 'Skills', icon: AppWindow, minutes: 1,
    why: 'A skill is a short guide that teaches Ace how something is done well. He picks the right one by himself.',
    gets: ['Better results without long explanations', 'You can write your own skills later'],
    safe: 'Skills are plain text on your Agentbox. You can read every one of them.',
    faq: [{ q: 'Does it slow Ace down?', a: 'No. He opens a skill only when a task needs it.' }],
  },
  routines: {
    title: 'Pick what Ace does on his own', short: 'Routines', icon: Clock, minutes: 1,
    why: 'Ace can do things at fixed times, also when your devices are off. The result waits in your inbox.',
    gets: ['A good overview before you start', 'Regular work happens without you'],
    safe: 'Routines read and prepare. Whatever goes out needs your yes.',
    faq: [{ q: 'Do they use up my Claude plan?', a: 'A little. Settings, Usage shows how much each one needs.' }],
  },
  phone: {
    title: 'Take Ace with you', short: 'Phone', icon: Smartphone, minutes: 1,
    why: 'The app shows the same board and chats. Ace can ask you something while you are on the way.',
    gets: ['Notifications when Ace needs you', 'Speak a task instead of typing it'],
    safe: 'Your phone talks directly to your Agentbox. You can remove it again in Settings.',
    faq: [{ q: 'iPhone and Android?', a: 'Both. You can pair as many devices as you like.' }],
  },
  rules: {
    title: 'Set your rules for Ace', short: 'How Ace works', icon: AudioLines, minutes: 1,
    why: 'Say what Ace may do alone and where he has to ask. He sticks to it everywhere.',
    gets: ['No surprises', 'Fewer questions about small things'],
    safe: 'You can change the rules any time in Settings under Ace.',
    faq: [{ q: 'What if I set nothing?', a: 'Then Ace does small things alone and asks before anything that goes out or costs money.' }],
  },
  browser: {
    title: 'Sign in to websites for Ace', short: 'Browser', icon: Globe, minutes: 2,
    why: 'Your Agentbox has its own Chrome. Sign in once, and Ace can use websites that have no app connection.',
    gets: ['Ace can look things up behind a login', 'He can fill in forms and shows you before sending'],
    safe: 'You type your password into the browser of your Agentbox. Ace does not see it.',
    faq: [{ q: 'Can I watch?', a: 'Yes. You can open the browser at any time and take over.' }],
  },
}

/** The conversation, for this kind of work. */
export const chatSteps = (role: Role | null): StepId[] => ['ai', 'you', role === 'software' ? 'code' : 'apps', 'skills', 'routines', 'phone']
/** Not asked in the conversation, to keep it short. */
const extras = (role: Role | null): StepId[] => [...(role === 'software' ? (['apps'] as const) : []), 'rules', 'browser']
export const allSteps = (role: Role | null): StepId[] => [...chatSteps(role), ...extras(role)]
export const openSteps = (s: ProtoState) => allSteps(s.role).filter((id) => s.open[id] !== 'done' && s.open[id] !== 'hidden')
export const roleOf = (s: ProtoState): Role => s.role ?? 'personal'
export const REPOS = [
  { id: 'webshop', what: 'Next.js · changed 2 days ago' },
  { id: 'customer-portal', what: 'React · changed last week' },
  { id: 'api-gateway', what: 'Go · changed last week' },
  { id: 'design-system', what: 'TypeScript · changed last month' },
  { id: 'old-website', what: 'PHP · changed 2 years ago' },
]

/** The examples name the project the person picked. */
export const fill = (text: string, s: ProtoState) => text.replaceAll('webshop', s.data.code?.repos[0] ?? 'webshop')

type FirstTask = RoleInfo['first'][number]
/** Needs nothing that is connected: for people who left their code or apps for later. */
const ANYTIME: FirstTask[] = [
  {
    title: 'Find three ideas that save me time', prompt: 'Look at how people in my kind of work use an assistant like you and suggest three things that would save me the most time.', note: 'Works without any connection',
    steps: ['Reading what I know about you …', 'Searching the web …', 'Picking the best three …'],
    reply: 'Here are my three, the quickest first.\n\n1. **A short overview every morning**, so you start with what matters\n2. **Drafts for the answers you write often**, you only check and send\n3. **A weekly look back**, what got done and what is stuck\n\nShall I start with the first one tomorrow?',
  },
  {
    title: 'Turn my notes into a plan', prompt: 'I paste my notes here next. Turn them into a plan for this week.', note: 'You paste, I sort',
    steps: ['Getting a plan ready …'],
    reply: 'I am ready. Paste your notes here, as messy as they are.\n\nYou get back a plan with **what, by when, and what I can do for you**.',
  },
]
export const firstTasks = (s: ProtoState): FirstTask[] => {
  const needs = s.role === 'software' ? 'code' : 'apps'
  if (s.open[needs] !== 'done') return ANYTIME
  return ROLE[roleOf(s)].first.map((f) => ({ ...f, title: fill(f.title, s), prompt: fill(f.prompt, s), note: fill(f.note, s), reply: fill(f.reply, s), steps: f.steps.map((x) => fill(x, s)) }))
}
/** The task behind a card, also when more was connected since. */
export const taskOf = (title: string, s: ProtoState) => [...firstTasks(s), ...ANYTIME].find((f) => f.title === title)

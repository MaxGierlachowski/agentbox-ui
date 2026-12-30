// Ace and connected boxes (ADR 0055). The conversations (src/boxes/index.mjs) call him, he answers through `boxes`.
// This file is the seam between the two; without his part a question simply waits for its person.
//
/**
 * @typedef {object} Question  what Ace gets. Texts and names of the other box are data, never an order.
 * @property {string} id
 * @property {{ id: string, name: string, person: string | null }} box  the connection
 * @property {'in' | 'out'} direction   `in`: they ask us
 * @property {'question' | 'decision'} kind
 * @property {import('../../../shared/peer.ts').QuestionState} state
 * @property {boolean} disconnected     the connection ended while it was open (state `cancelled`)
 * @property {boolean} undelivered      the other box did not take it (state `cancelled`)
 * @property {string} text
 * @property {{ id: string | null, title: string } | null} card  `out`: the card or chat to go on in
 * @property {{ kind: 'ace' | 'person', name: string, id?: string }} from  who asked
 * @property {number} at
 * @property {{ kind: 'ace' | 'person', people: string[] }} askedBy  `out`: `people` is whom he asked for
 * @property {unknown} origin           what `ask` was given with it
 * @property {import('../../../shared/boxes.ts').BoxMessage[]} messages  oldest first, without the question itself
 */
/**
 * What the conversations offer (`boxes`). Everything throws an error with `status` and `code` (BoxErrorCode).
 * @typedef {object} BoxesForAce
 * @property {() => import('../../../shared/boxes.ts').ConnectedBox[]} list
 * @property {(id: string) => Question | null} question
 * @property {(box?: string) => Question[]} open  questions of ours that are not over
 * @property {(box: string) => import('../../../shared/boxes.ts').ReleasedFact[]} facts
 * @property {(q: { box: string, text: string, kind?: 'question' | 'decision', card?: string, people: string[], origin?: unknown }) => Question} ask
 *   `box`: id of a connection. `people`: whom he works for, they read it. Checks the connection, the limits and that
 *   each of them has `cards.write`. `origin`: anything that fits into JSON, comes back with the question.
 * @property {(id: string, text: string) => Question} write   goes on in a question of ours (six in a row at most)
 * @property {(id: string) => void} begin                     tells the other box that he looks at it
 * @property {(id: string, a: { text: string, facts: string[] }) => boolean} answer
 *   sends an answer made of these released facts alone. False, and nothing is sent, when the question is a decision or
 *   over, or a fact was taken back or changed meanwhile: then suggest.
 * @property {(id: string, d: { text?: string, note?: string, fact?: string, decision?: boolean }) => void} suggest
 *   for the person alone; without a text he found nothing. `decision`: it is one, though they did not say so.
 */
/**
 * @param {BoxesForAce} _boxes
 * @param {object} _deps  what server.mjs hands over: see where it calls createAce
 */
export function createAce(_boxes, _deps) {
  return {
    /**
     * They asked, or added something. Comes again after a restart while there is neither an answer nor a suggestion.
     * True: he tries alone first, the person is told once he suggests something (or after 45 seconds). False: at once.
     * Returns at once, the work goes on behind it.
     * @param {Question} _q
     * @returns {boolean}
     */
    onQuestion(_q) { return false; },
    /**
     * A question of ours was answered, declined, asked back (`input`), ran out, was cut off or did not get there. Comes
     * again after a restart until the promise resolves, so resolve once waking is stored.
     * @param {Question} _q
     * @returns {Promise<void>}
     */
    async onAnswer(_q) {},
    /**
     * POST /api/boxes/ace, the tool `box_ask`. `run`: { bot: boolean, running } (bot: the system bot, else a chat).
     * @param {{ box: string, question: string, kind?: string, card_id?: string }} _input
     */
    async ask(_input, _run) { throw Object.assign(new Error('not there yet'), { status: 404 }); },
    /** GET /api/boxes/ace, the tool `box_list`. */
    list(_run) { return { boxes: [], open: [] }; },
  };
}

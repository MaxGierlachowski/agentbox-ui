// /api/boxes* for people (rights per route: src/access.mjs, whose question it is: index.mjs) and for Ace's tools.
import { MISSING_RIGHT } from '../../../shared/rights.ts';

const PAGE = 50;

/** Answers a request under /api/boxes. `who`: the person, null for a tool; `run`: what the tools' side knows of itself. */
export async function handleBoxes(boxes, { req, res, p, url, who, run, send, readJson }) {
  const M = req.method;
  try {
    if (p === '/api/boxes/ace') {
      if (!run) return send(res, 404, { error: 'not found' });
      if (M === 'GET') return send(res, 200, await boxes.ace.list(run));
      if (M === 'POST') return send(res, 200, await boxes.ace.ask(await readJson(req), run));
    }
    if (!who) return send(res, 403, { error: 'only people use this route' });
    const body = M === 'GET' || M === 'DELETE' ? {} : (await readJson(req)) ?? {};
    let m;
    if (p === '/api/boxes' && M === 'GET') return send(res, 200, { boxes: boxes.list(who) });
    if (p === '/api/boxes/questions' && M === 'GET') return send(res, 200, { questions: boxes.ofCard(who, url.searchParams.get('card')) });
    if ((m = p.match(/^\/api\/boxes\/questions\/([^/]+)$/)) && M === 'GET') {
      const id = decodeURIComponent(m[1]);
      return send(res, 200, { question: boxes.show(who, boxes.readable(who, id)) });
    }
    if ((m = p.match(/^\/api\/boxes\/questions\/([^/]+)\/(messages|answer|cancel)$/)) && M === 'POST') {
      const id = decodeURIComponent(m[1]);
      const question = m[2] === 'messages' ? boxes.write(who, id, body.text) : m[2] === 'answer' ? boxes.answer(who, id, body) : boxes.cancel(who, id);
      return send(res, 200, { question });
    }
    if ((m = p.match(/^\/api\/boxes\/([^/]+)\/questions$/))) {
      const id = decodeURIComponent(m[1]);
      if (M === 'POST') return send(res, 200, { question: boxes.ask(who, id, body) });
      const limit = Math.min(PAGE, Math.max(1, Number(url.searchParams.get('limit')) || PAGE));
      if (M === 'GET') return send(res, 200, boxes.questions(who, id, { before: Number(url.searchParams.get('before')) || Infinity, limit }));
    }
    if ((m = p.match(/^\/api\/boxes\/([^/]+)\/released$/))) {
      const id = decodeURIComponent(m[1]);
      if (M === 'GET') return send(res, 200, { facts: boxes.released(who, id) });
      if (M === 'POST') return send(res, 200, { fact: boxes.release(who, id, body.text) });
    }
    if ((m = p.match(/^\/api\/boxes\/([^/]+)\/released\/([^/]+)$/))) {
      const [, id, fact] = m.map(decodeURIComponent);
      if (M === 'PATCH') return send(res, 200, { fact: boxes.changeFact(who, id, fact, body.text) });
      if (M === 'DELETE') { boxes.takeBack(who, id, fact); return send(res, 200, { ok: true }); }
    }
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    if (!err.code || err.code === MISSING_RIGHT || !err.status) throw err;
    return send(res, err.status, { error: err.message, code: err.code });
  }
}

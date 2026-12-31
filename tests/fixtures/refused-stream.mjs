// The stream-json events of one Claude Code turn in which a reply was stopped, exactly as Claude Code 2.1.316 wrote them on 2026-12-23
// (the real program against a stand-in for the API; docs/claude/2026-12-23-refusal.md). Used by tests/refused-reply.test.ts and by the
// real-app look (scripts/dev/refused-look.mjs), so both play the same thing. Every sentence is made up.
//
// `messages`: the turn's messages in order. { text, refused } : a refused one with no text answered nothing at all. After a refused first
// message Claude Code asks once more by itself; when the last one is refused too it writes its own notice and an error result.
export const STOPPED_NOTICE = "Opus 5.5's safeguards stopped the response above · continuing once with that noted";
export const STOPPED_USER_LINE = 'Your response above was stopped by a safety classifier — this is not a tool or API error. The rest of it was withheld, and tool calls in it that had not finished did not run. Do not produce that content again, even reworded.';
export const REFUSED_NOTICE = "API Error: Opus 5.5's safeguards flagged this message (https://www.anthropic.com/legal/aup). This sometimes happens with safe, normal conversations. Claude Code can't respond to this message with Opus 5.5.\n\nTry rephrasing the request in a new session or change your model.";
const MODEL = 'claude-opus-5-5';

/** @param {{ text?: string, refused?: boolean, category?: string | null }[]} messages */
export function refusedTurnEvents(messages, turn = 1) {
  const out = [], put = event => out.push(event), inner = event => put({ type: 'stream_event', event });
  put({ type: 'system', subtype: 'init', model: MODEL, tools: [], mcp_servers: [], slash_commands: [], permissionMode: 'default', apiKeySource: 'none' });
  put({ type: 'system', subtype: 'status', status: 'requesting' });
  let stops = 0, last = '';
  messages.forEach((message, index) => {
    const id = `msg_${turn}_${index + 1}`, text = message.text ?? '', final = index === messages.length - 1;
    inner({ type: 'message_start', message: { id, model: MODEL, role: 'assistant', content: [] } });
    if (text) {
      inner({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      for (let at = 0; at < text.length; at += 4) inner({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(at, at + 4) } });
      put({ type: 'assistant', message: { id, model: MODEL, role: 'assistant', stop_reason: null, content: [{ type: 'text', text }] } });
      inner({ type: 'content_block_stop', index: 0 });
    }
    const details = message.refused ? { stop_details: { type: 'refusal', category: message.category ?? null, explanation: null } } : {};
    const end = () => { inner({ type: 'message_delta', delta: { stop_reason: message.refused ? 'refusal' : 'end_turn', stop_sequence: null, ...details } }); inner({ type: 'message_stop' }); };
    if (!message.refused) { end(); last = text; return; }
    stops++;
    if (final) {
      put({ type: 'system', subtype: 'model_refusal_no_fallback', original_model: MODEL, api_refusal_category: message.category ?? null, api_refusal_explanation: null, content: '' });
      put({ type: 'assistant', error: 'invalid_request', message: { id: `syn_${turn}`, model: '<synthetic>', role: 'assistant', stop_reason: 'refusal', content: [{ type: 'text', text: REFUSED_NOTICE }] } });
      end();
      return;
    }
    end();
    put({ type: 'system', subtype: 'informational', content: STOPPED_NOTICE, level: 'notice' });
    put({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: STOPPED_USER_LINE }] }, isSynthetic: true, refused_message_id: id });
    put({ type: 'system', subtype: 'status', status: 'requesting' });
  });
  const refused = messages.at(-1)?.refused === true;
  put(refused ? { type: 'result', subtype: 'success', is_error: true, stop_reason: 'refusal', terminal_reason: 'api_error', result: REFUSED_NOTICE, safety_stops: stops }
    : { type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', terminal_reason: 'completed', result: last, ...(stops ? { safety_stops: stops } : {}) });
  return out;
}

/** The turns the tests and the look use, by name. */
export const REFUSED_TURNS = {
  ok: [{ text: '<sh-open>嗯，我在听。' }],
  // Seen on screen, stopped, asked again, answered whole.
  'half-then-whole': [{ text: '<sh-open>别人家的再懂', refused: true }, { text: '<sh-open>她们会什么我不管，你坐过来，我听你说。' }],
  // Nothing of hers out yet (nothing at all, or a scrap in front of her marker), then answered whole.
  'nothing-then-whole': [{ refused: true }, { text: '<sh-open>她们会什么我不管，你坐过来，我听你说。' }],
  'scrap-then-whole': [{ text: '兼顾一下', refused: true }, { text: '<sh-open>她们会什么我不管，你坐过来，我听你说。' }],
  // The whole of her first answer was out, private tail and all.
  'tail-then-whole': [{ text: '<sh-open>我在这儿。\n<sh-state-0>{"context":', refused: true }, { text: '<sh-open>我一直在这儿。' }],
  // Refused both times.
  'half-then-nothing': [{ text: '<sh-open>别人家的再懂', refused: true }, { refused: true }],
  nothing: [{ refused: true }, { refused: true }],
};

// 她的一天 (I-287 step 1, the page): made-up page views the panel is drawn from in the tests (the control window's harness, the panel's own test); the look script
// (scripts/dev/her-day-page-look.mjs) writes real files instead. A fully filled page: every part of the page has something to show, so every control is on screen.
import type { HerDayPageView } from '../../shared/memory/her-day/page-view';

export const LIMITS = { entry: 400, name: 40, note: 200 } as const;
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00`).getTime();

/** Today is `today` ('YYYY-MM-DD'); it is `now` o'clock; three days written, one kept to herself, one the user changed, one file of hers damaged. */
export function fullPage(today = '2026-12-10', characterId = 'gene'): HerDayPageView {
  const yesterday = '2026-12-09';
  return {
    rev: 1, shown: true, limits: { ...LIMITS },
    page: {
      characterId, switch: { on: true, since: at(yesterday, '08:00') }, recording: true, notRecording: [],
      files: [
        { kind: 'days', file: 'her-day/x.jsonl', present: true, problem: null, blocked: false, startOver: false },
        { kind: 'world', file: 'her-day/x.world.json', present: true, problem: 'damaged', blocked: true, startOver: true },
        { kind: 'ledger', file: 'her-day/x.ledger.json', present: true, problem: null, blocked: false, startOver: false },
        { kind: 'settings', file: 'her-day/x.settings.json', present: true, problem: null, blocked: false, startOver: false },
      ],
      today: {
        date: today,
        blocks: [
          { kind: 'unseen', id: 'u0', from: at(today, '00:00'), to: at(today, '07:30'), reason: 'closed' },
          { kind: 'seen', id: 's1', from: at(today, '07:30'), to: at(today, '09:10'), activity: 'humming' } as never,
          { kind: 'with-you', id: 'w1', from: at(today, '09:10'), to: at(today, '09:50'), chats: 6, pats: 1, feeds: 0 },
        ],
        holes: [{ from: at(today, '09:50'), to: at(today, '10:30') }],
      },
      earlier: { count: 0, shown: false, nearlyFull: false, unreadable: false },
      days: [
        { date: yesterday, stretches: [], next: ['明天去河边走走', '把窗台的花浇了'], entries: [
          { id: 'e1', block: '', at: at(yesterday, '21:10'), text: '今天在窗边哼了一会儿歌，想着河边的柳树。', source: 'evening', keep: true, tell: 'for-you', uses: [] },
          { id: 'e2', block: '', at: at(yesterday, '21:20'), text: '有一件小事，我想自己留着。', source: 'evening', keep: false, tell: 'private', uses: [] },
          { id: 'e3', block: '', at: at(yesterday, '21:30'), text: '把杯子洗干净了。', source: 'inner-loop', keep: false, tell: 'let-go', uses: [], edited: at(yesterday, '22:00') } as never,
        ] },
        { date: '2026-12-08', stretches: [], next: [], entries: [{ id: 'e1', block: '', at: at('2026-12-08', '20:00'), text: '下了一点雨，我在屋里看书。', source: 'return', keep: false, tell: 'for-you', uses: [] }] },
      ],
      world: {
        items: [
          { id: 'w1', kind: 'home', name: '带窗台的小屋', note: '窗边有一盆花', added: '2026-12-01', by: 'card' },
          { id: 'w2', kind: 'place', name: '河边', note: '有一排柳树', added: '2026-12-05', by: 'her' },
          { id: 'w3', kind: 'like', name: '热牛奶', note: '', added: '2026-12-09', by: 'you' },
        ],
        banned: ['宝贝', '亲爱的'], bannedBy: 'card',
      },
      worldStatus: { hasPage: true, triesToday: 1, triesPerDay: 3, generating: false },
    },
  };
}

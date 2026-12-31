// How her mood comes out in her talk (electron/mood/mood-words.ts, off by default): her card's own notes for the reply prompt, written once
// per card with one tool-less call of the chat model (electron/mood/mood-word-notes.ts). Switch off: nothing is read, kept or asked.
import path from 'node:path';
import { smallCall } from '../brain';
import { MoodWordNotes, moodWordsOn, provideMoodNotes } from '../mood';

/** The app's one, for the recycle bin (her card's notes leave with her); null before wireMoodWords. */
export let moodWordNotes: MoodWordNotes | null = null;
export function wireMoodWords(store: () => { directory: string; current: { provider: { model: string } } }, pending: ReadonlyMap<string, { kind: string }>, run: typeof smallCall = smallCall): MoodWordNotes | null {
  if (!moodWordsOn()) return null;
  const notes = new MoodWordNotes({ directory: () => store().directory, busy: () => [...pending.values()].some(task => task.kind === 'chat'), ask: async (prompt, systemPrompt, signal) => {
    let text = '';
    await run({ kind: 'chat', model: store().current.provider.model, workingDirectory: path.join(store().directory, 'chat'), writable: false, prompt, imageDataUrls: [], systemPrompt }, signal,
      (type, value) => { if (type === 'delta') text += value; });
    return text;
  } });
  provideMoodNotes(persona => notes.want(persona));
  moodWordNotes = notes;
  void notes.load();
  return notes;
}

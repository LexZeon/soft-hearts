// A stand-in for `claude mcp list` / `claude mcp add` / `claude mcp remove` (tests/three-way-interconnect.test.ts,
// tests/claude-code-repoint.test.ts). It reads and writes only the JSON file named by FAKE_CLAUDE_STATE (a temporary
// folder); it never looks at ~/.claude.json or any real setting. The state and the behaviour are described in
// fake-claude-core.mjs, which this process shares with the in-process fake (tests/helpers/fake-claude-inprocess.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { runFake } from './fake-claude-core.mjs';

const file = process.env.FAKE_CLAUDE_STATE;
if (!file) { process.stderr.write('FAKE_CLAUDE_STATE is not set\n'); process.exit(2); }
const state = JSON.parse(readFileSync(file, 'utf8'));
const result = runFake(process.argv.slice(2), state);
const save = () => writeFileSync(file, JSON.stringify(state));
if (result.hang) {
  // Did the operation; now it never ends (a timeout after the change was made). The output is handed to the pipe first and the
  // state saved only after both writes are flushed: the test cuts the hang off as soon as it sees the saved state, so saving first
  // let a loaded machine cut it off before the "Added ..." line reached the pipe (full suite 12-20).
  const flushed = (stream, text) => new Promise(done => (text ? stream.write(text, done) : done()));
  Promise.all([flushed(process.stdout, result.stdout), flushed(process.stderr, result.stderr)]).then(save);
  setInterval(() => {}, 1000);
} else {
  save();
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.code);
}

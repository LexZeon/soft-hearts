// The reporter scripts/dev/mutate.mjs gives node's test runner: one JSON line per test that passed or failed (what kind of error), and
// one summary line at the end. A run without the summary line did not finish.
// assert.doesNotReject, doesNotThrow, rejects and throws fail with the error they got inside: a name that is not there stays one.
const WRAPPING = new Set(['doesNotReject', 'doesNotThrow', 'rejects', 'throws']);
const missingName = (error) => ['ReferenceError', 'TransformError'].includes(error?.name) || /^(?:ERR_)?MODULE_NOT_FOUND$/.test(error?.code ?? '');
const describe = (error) => {
  if (!error) return undefined;
  const cause = error.cause;
  let own = cause && typeof cause === 'object' ? cause : {};
  if (WRAPPING.has(own.operator) && missingName(own.actual)) own = own.actual;
  return { type: error.failureType, name: own.name, code: own.code ?? error.code, message: String(own.message ?? cause ?? error.message ?? '').split('\n')[0].slice(0, 200) };
};

export default async function* (source) {
  for await (const event of source) {
    const d = event.data;
    if (event.type === 'test:summary') yield `${JSON.stringify({ summary: true })}\n`;
    else if (event.type === 'test:pass' || event.type === 'test:fail') {
      yield `${JSON.stringify({ passed: event.type === 'test:pass', name: d.name, line: d.line, suite: d.details?.type === 'suite', skipped: d.skip !== undefined || d.todo !== undefined, error: describe(d.details?.error) })}\n`;
    }
  }
}

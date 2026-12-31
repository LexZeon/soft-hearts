// A hand-on is a property that only passes a call on to the function of the same name (`clearLook: () => clearLook()`): the entry files are
// full of them, because the parts are made in an order and each needs what a later one provides. TypeScript lets such an arrow take fewer
// parameters than its callers give, so an argument can be lost on the way with nothing said. That happened: a new conversation asked to
// keep her words on the page, the hand-on dropped the request, and her greeting was wiped (docs/claude/2026-12-23-trial-ddc3ef8.md).
// This finds a hand-on that passes on less than the function takes, when its callers may give more, or when nobody can see that it does:
// a function that gained a parameter still fits the older, shorter type it is provided under, so what it takes is counted on the function
// that really runs, not on the type (docs/claude/2026-12-23-review-c626-gate.md). A port that asks for less than a type openly offers is a
// choice, and is left alone. Run: node scripts/dev/hand-on-check.mjs
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const nameOf = expression => ts.isIdentifier(expression) ? expression.text : ts.isPropertyAccessExpression(expression) ? expression.name.text : '';
/** How many arguments a function takes: any number when it ends in `...rest`. */
const takes = signature => {
  const last = signature?.parameters.at(-1)?.valueDeclaration;
  return last && ts.isParameter(last) && last.dotDotDotToken && !(last.type && ts.isTupleTypeNode(last.type)) ? Infinity : signature?.parameters.length ?? 0;
};
const longest = signatures => [...signatures].sort((a, b) => takes(a) === takes(b) ? 0 : takes(b) - takes(a))[0];
/** The call of an arrow function that only passes its arguments on, whatever it is called there (null: it means something of its own). */
function passedOn(arrow) {
  if (!arrow || !ts.isArrowFunction(arrow)) return null;
  let call = arrow.body;
  if (ts.isBlock(call)) { const [only, more] = call.statements; call = !more && only && (ts.isExpressionStatement(only) || ts.isReturnStatement(only)) ? only.expression : null; }
  if (call && ts.isVoidExpression(call)) call = call.expression;
  return call && ts.isCallExpression(call) && call.arguments.length === arrow.parameters.length && arrow.parameters.every((one, i) => {
    const argument = call.arguments[i];
    return one.dotDotDotToken ? ts.isSpreadElement(argument) && argument.expression.getText() === one.name.getText() : argument.getText() === one.name.getText();
  }) ? call : null;
}

/** Every place that gives a value to a name: a property of an object, an assignment, a variable with a written type. */
function givingPlaces(sources) {
  const places = new Map();
  const add = (name, node) => { if (places.has(name)) places.get(name).push(node); else places.set(name, [node]); };
  const look = node => {
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || (ts.isMethodDeclaration(node) && ts.isObjectLiteralExpression(node.parent))) add(node.name.getText(), node);
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) add(nameOf(node.left), node);
    else if (ts.isVariableDeclaration(node) && node.type && node.initializer) add(node.name.getText(), node);
    ts.forEachChild(node, look);
  };
  sources.forEach(look);
  return places;
}

/** The longest function behind a declared signature, through as many declarations as there are between (the signature itself when none is known). */
function behindOf(checker, places) {
  const property = (node, name) => { const of = checker.getContextualType(node.parent)?.getProperty(name); return of && checker.getTypeOfSymbolAtLocation(of, node); };
  /** [the type asked for, the type given] at one place. */
  const types = node => {
    if (ts.isShorthandPropertyAssignment(node)) { const value = checker.getShorthandAssignmentValueSymbol(node); return [property(node, node.name.text), value && checker.getTypeOfSymbolAtLocation(value, node)]; }
    if (ts.isMethodDeclaration(node)) return [property(node, node.name.getText()), checker.getTypeAtLocation(node)];
    if (ts.isBinaryExpression(node)) return [checker.getTypeAtLocation(node.left), checker.getTypeAtLocation(node.right)];
    if (ts.isVariableDeclaration(node)) return [checker.getTypeAtLocation(node.type), checker.getTypeAtLocation(node.initializer)];
    return [checker.getContextualType(node.initializer), checker.getTypeAtLocation(node.initializer)];
  };
  const signatures = type => type?.getCallSignatures() ?? [];
  return function behind(signature, name, seen = new Set()) {
    const at = signature?.getDeclaration();
    if (!at || seen.has(at)) return signature;
    seen.add(at);
    // The name it is declared under: `begin(…): void`, `begin: (…) => void`; a type of its own (`type Begin = …`) keeps the name asked for.
    const named = at.name ?? (ts.isPropertySignature(at.parent) || ts.isVariableDeclaration(at.parent) ? at.parent.name : null), under = named?.getText() ?? name;
    // A hand-on in between takes what the function behind it takes, even when it is written `(...args) =>` (one parameter, by its own count).
    const given = (places.get(under) ?? []).filter(node => signatures(types(node)[0]).some(one => one.getDeclaration() === at)).flatMap(node => {
      const next = passedOn(ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node) ? node.initializer : ts.isBinaryExpression(node) ? node.right : null);
      return next && nameOf(next.expression) === under ? [checker.getResolvedSignature(next)] : signatures(types(node)[1]);
    });
    return longest([signature, ...given.map(one => behind(one, under, seen))]);
  };
}

/** @returns {{ count: number, lost: { file: string, line: number, name: string, dropped: string[] }[] }} */
export function lostArguments(program, root, wanted = file => /^(electron|src|shared)\//.test(file)) {
  const checker = program.getTypeChecker(), lost = []; let count = 0;
  const own = source => path.relative(root, source.fileName).replaceAll('\\', '/'), sources = program.getSourceFiles().filter(source => wanted(own(source)));
  const behind = behindOf(checker, givingPlaces(sources));
  for (const source of sources) {
    const look = node => {
      const call = ts.isPropertyAssignment(node) ? passedOn(node.initializer) : null;
      if (call) {
        const arrow = node.initializer, given = arrow.parameters.length, name = node.name.getText(source);
        if (!arrow.parameters.some(one => one.dotDotDotToken) && nameOf(call.expression) === name) {
          count++;
          // Several parts may ask for the same function, each with its own signature: the one that gives the most counts.
          const asked = longest(checker.getContextualType(arrow)?.getCallSignatures() ?? []);
          const shown = checker.getResolvedSignature(call), taken = behind(shown, name);
          if (takes(taken) > given && (takes(asked) > given || takes(taken) > takes(shown))) {
            const { parameters } = takes(asked) > given ? asked : taken;
            lost.push({ file: own(source), line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, name, dropped: parameters.slice(Math.min(given, parameters.length - 1)).map(one => one.name) });
          }
        }
      }
      ts.forEachChild(node, look);
    };
    look(source);
  }
  return { count, lost };
}

/** 1 when a hand-on loses an argument, and also when none was seen at all (the entry files are full of them: none means nothing was read). */
export const handOnExit = ({ count, lost }) => (!count || lost.length ? 1 : 0);

/** The app's own program: everything its two entry files reach. */
export function appProgram(root) {
  const config = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')); } });
  return ts.createProgram(['electron/main.ts', 'src/main.ts'].map(file => path.join(root, file)), config.options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const { count, lost } = lostArguments(appProgram(root), root);
  for (const one of lost) console.error(`${one.file}:${one.line} ${one.name} drops ${one.dropped.join(', ')}: pass on every argument it is given, and let the type it is provided under say all it takes`);
  console.log(`hand-ons ${count}, losing an argument ${lost.length}`);
  if (!count) console.error('no hand-on was seen: the program was not read, so nothing was checked');
  process.exitCode = handOnExit({ count, lost });
}

type Plain = Record<string, unknown>;
export const isPlain = (value: unknown): value is Plain => !!value && typeof value === 'object' && !Array.isArray(value);
export const ownField = (value: Plain, key: string): unknown => Object.hasOwn(value, key) ? value[key] : undefined;

/** Deep equality by value, whatever the order of the fields; a field that is there as `undefined` counts as absent. */
export function equalValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right))
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => equalValue(item, right[index]));
  if (!isPlain(left) || !isPlain(right)) return false;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(key => equalValue(ownField(left, key), ownField(right, key)));
}

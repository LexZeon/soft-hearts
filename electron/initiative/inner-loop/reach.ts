// I-309 B2: her choosing to raise her hand in the ask about your return (shared/initiative/inner-loop.ts offers {"action":"reach"}). The loop
// itself knows no such action: the hand goes up here and the loop reads "none" (whatever else rode on the answer, her day, stays).
export function takeReach(text: string, raise: (() => unknown) | undefined, signal: AbortSignal): string {
  if (!raise) return text;
  try {
    const data = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gu, '')) as Record<string, unknown> | null;
    if (!data || data.action !== 'reach') return text;
    if (!signal.aborted) raise();
    delete data.text;
    return JSON.stringify({ ...data, action: 'none' });
  } catch { return text; }
}

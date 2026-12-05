// The panel's one-line verdict, derived from the very rows it shows, so the count always matches the Fail rows on screen.
// rows: [{ level: 'block' | 'warn' | null, label }]; youLabel: the label of the "who is asking" row.
export function blockedSentence(rows, youLabel) {
  const fails = rows.filter((r) => r.level === 'block');
  const aboutYou = fails.filter((r) => r.label === youLabel).length;
  const forAll = fails.length - aboutYou;
  const n = (k) => `${k} Fail row${k === 1 ? '' : 's'}`;
  if (forAll === 0) return aboutYou ? 'The model passes the gate, but you cannot approve it (see the Fail row below).' : '';
  const head = aboutYou ? `${n(fails.length)} below: ${forAll} must be fixed before anyone can approve it, and ${aboutYou} is about you (you cannot approve this model).` : `Not yet: the ${n(forAll)} below must be fixed before anyone can approve it.`;
  return head;
}

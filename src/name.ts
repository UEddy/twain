// Naming a coin made of two: the front of one word, the back of the other, joined where they'd rhyme.
const VOWEL = /[aeiouy]/i;
const clean = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
/** The word people use: the ticker, unless it's an acronym nobody could say. */
export function word(c: { symbol: string; name: string }) {
  const symbol = clean(c.symbol);
  const first = clean(c.name.split(/\s+/)[0] ?? '');
  const sayable = (s: string) => s.length > 2 && VOWEL.test(s) && !/[^aeiouy\d]{4}/i.test(s);
  return sayable(symbol) ? symbol : sayable(first) && first.length < 12 ? first : symbol || first || 'Coin';
}

export function twainName(a: { symbol: string; name: string }, b: { symbol: string; name: string }) {
  const [x, y] = [word(a).toLowerCase(), word(b).toLowerCase()];
  let best = '';
  let bestScore = -Infinity;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 0; j < y.length; j++) {
      const [head, tail] = [x.slice(0, i), y.slice(j)];
      const made = head + tail;
      if (tail.length < 2 && y.length > 1) continue;
      if (head.length < 2 && x.length > 1) continue;
      if (made === x || made === y || made.length < 4 || made.length > 12) continue;
      const seamAt = VOWEL.test(head.at(-1)!) !== VOWEL.test(tail[0]!);
      const shares = x[i] !== undefined && x[i] === y[j];
      const overlap = j > 0 && head.at(-1) === y[j - 1];
      const score = (seamAt ? 3 : 0) + (shares ? 2 : 0) + (overlap ? 4 : 0) - Math.abs(made.length - 8) * 0.7
        - Math.abs(head.length / x.length - 0.6) * 4 - Math.abs(tail.length / y.length - 0.6) * 4
        - (/[^aeiouy]{4}|[aeiouy]{4}|(.)\1\1/.test(made) ? 5 : 0);
      if (score > bestScore) [best, bestScore] = [made, score];
    }
  }
  return title(best || (x + y).slice(0, 12));
}
export const twainSymbol = (name: string) => clean(name).toUpperCase().slice(0, 10);

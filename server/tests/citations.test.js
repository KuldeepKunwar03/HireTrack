import { describe, expect, it } from 'vitest';
import { resolveCitations } from '../src/services/agent/citations.js';

const A = 'cand:aaaaaaaaaaaaaaaaaaaaaaaa';
const B = 'cand:bbbbbbbbbbbbbbbbbbbbbbbb';
const DOC = 'doc:cccccccccccccccccccccccc#3';
const FAKE = 'cand:ffffffffffffffffffffffff';

const known = new Map([
  [A, { id: A, type: 'candidate', label: 'Priya Sharma' }],
  [B, { id: B, type: 'candidate', label: 'Karan Mehta' }],
  [DOC, { id: DOC, type: 'document', label: 'hiring_policy.md · Referrals' }],
]);

describe('resolveCitations', () => {
  it('numbers known citations in order of first use and lists their sources', () => {
    const { text, sources } = resolveCitations(`Priya [${A}] and Karan [${B}] can join; Priya again [${A}].`, known);
    expect(text).toBe('Priya [1] and Karan [2] can join; Priya again [1].');
    expect(sources.map((s) => [s.n, s.label])).toEqual([
      [1, 'Priya Sharma'],
      [2, 'Karan Mehta'],
    ]);
  });

  it('drops citations the tools never returned (the model invented them)', () => {
    const { text, sources, droppedCitations } = resolveCitations(`Bonus is ₹50,000 [${DOC}] and Ravi left [${FAKE}].`, known);
    expect(text).toBe('Bonus is ₹50,000 [1] and Ravi left.');
    expect(sources).toHaveLength(1);
    expect(droppedCitations).toBe(1);
  });

  it('handles several ids in one bracket, and bare ids without brackets', () => {
    expect(resolveCitations(`Both [${A}, ${B}].`, known).text).toBe('Both [1][2].');
    expect(resolveCitations(`See ${DOC} for details.`, known).text).toBe('See [1] for details.');
  });

  it('leaves ordinary brackets and Markdown links alone', () => {
    const input = 'Use [the candidates page](/candidates) [beta].';
    expect(resolveCitations(input, known).text).toBe(input);
  });

  it('returns no sources for an answer without citations', () => {
    expect(resolveCitations("I don't know.", known)).toEqual({ text: "I don't know.", sources: [], droppedCitations: 0 });
  });
});

/**
 * Aho-Corasick multi-pattern replacement engine.
 *
 * Requirements (PRD §5 替换执行规则):
 * - Single-pass traversal to prevent chain pollution (A→B, B→C must not cause A→C)
 * - Overlap strategy: left-to-right scan, longest match at same start position
 * - Same start, same length: rule table order (earlier rule wins)
 * - Applied to: body, chapter title, global synopsis (same rule set)
 */

interface TrieNode {
  children: Map<string, TrieNode>;
  fail: TrieNode | null;
  /** Index in the rules array for any pattern that ends here */
  output: number[];
}

export interface ReplacementRule {
  from: string;
  to: string;
}

function createNode(): TrieNode {
  return { children: new Map(), fail: null, output: [] };
}

function buildTrie(rules: ReplacementRule[]): TrieNode {
  const root = createNode();

  // Insert all patterns
  for (let i = 0; i < rules.length; i++) {
    const pattern = rules[i].from;
    if (pattern.length === 0) continue;
    let node = root;
    for (const ch of pattern) {
      if (!node.children.has(ch)) {
        node.children.set(ch, createNode());
      }
      node = node.children.get(ch)!;
    }
    node.output.push(i);
  }

  // Build failure links (BFS)
  const queue: TrieNode[] = [];
  for (const child of root.children.values()) {
    child.fail = root;
    queue.push(child);
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const [ch, child] of current.children) {
      let fallback = current.fail;
      while (fallback && !fallback.children.has(ch)) {
        fallback = fallback.fail;
      }
      child.fail = fallback ? fallback.children.get(ch)! : root;
      // Merge output from fail link
      child.output = child.output.concat(child.fail.output);
      queue.push(child);
    }
  }

  return root;
}

export interface Match {
  /** Start index in the input string (char index, not byte) */
  start: number;
  /** Length of the matched pattern (in chars) */
  length: number;
  /** Index of the matching rule in the rules array */
  ruleIndex: number;
}

/**
 * Find all matches using the Aho-Corasick automaton.
 */
function findAllMatches(
  root: TrieNode,
  text: string,
  rules: ReplacementRule[]
): Match[] {
  const matches: Match[] = [];
  const chars = [...text]; // Handle multi-byte chars correctly
  let node = root;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];

    while (node && !node.children.has(ch)) {
      node = node.fail!;
    }

    if (!node) {
      node = root;
      continue;
    }

    node = node.children.get(ch)!;

    for (const ruleIndex of node.output) {
      const patternLen = [...rules[ruleIndex].from].length;
      matches.push({
        start: i - patternLen + 1,
        length: patternLen,
        ruleIndex,
      });
    }
  }

  return matches;
}

/**
 * Select non-overlapping matches using the PRD strategy:
 * - Left-to-right scan
 * - Same start position: longest match wins
 * - Same start, same length: earlier rule index wins (table order)
 */
function selectMatches(matches: Match[]): Match[] {
  if (matches.length === 0) return [];

  // Group by start position
  const byStart = new Map<number, Match[]>();
  for (const m of matches) {
    if (!byStart.has(m.start)) {
      byStart.set(m.start, []);
    }
    byStart.get(m.start)!.push(m);
  }

  // For each start position, select best match (longest first, then earliest rule)
  const bestByStart: Match[] = [];
  for (const group of byStart.values()) {
    group.sort((a, b) => {
      if (b.length !== a.length) return b.length - a.length; // longest first
      return a.ruleIndex - b.ruleIndex; // earliest rule first
    });
    bestByStart.push(group[0]);
  }

  // Sort by start position
  bestByStart.sort((a, b) => a.start - b.start);

  // Greedy left-to-right: select non-overlapping
  const selected: Match[] = [];
  let end = 0;
  for (const m of bestByStart) {
    if (m.start >= end) {
      selected.push(m);
      end = m.start + m.length;
    }
  }

  return selected;
}

/**
 * Apply replacement rules to text using Aho-Corasick single-pass algorithm.
 * Returns the replaced text and the list of matches applied.
 */
export function replaceAll(
  text: string,
  rules: ReplacementRule[]
): { result: string; matches: Match[] } {
  if (rules.length === 0 || text.length === 0) {
    return { result: text, matches: [] };
  }

  const root = buildTrie(rules);
  const allMatches = findAllMatches(root, text, rules);
  const selected = selectMatches(allMatches);

  if (selected.length === 0) {
    return { result: text, matches: [] };
  }

  const chars = [...text];
  const parts: string[] = [];
  let pos = 0;

  for (const m of selected) {
    if (m.start > pos) {
      parts.push(chars.slice(pos, m.start).join(""));
    }
    parts.push(rules[m.ruleIndex].to);
    pos = m.start + m.length;
  }

  if (pos < chars.length) {
    parts.push(chars.slice(pos).join(""));
  }

  return { result: parts.join(""), matches: selected };
}

/**
 * Create a reusable replacer function for applying the same rules to multiple texts.
 */
export function createReplacer(rules: ReplacementRule[]) {
  const root = buildTrie(rules);

  return function replace(text: string): { result: string; matches: Match[] } {
    if (text.length === 0) return { result: text, matches: [] };
    const allMatches = findAllMatches(root, text, rules);
    const selected = selectMatches(allMatches);
    if (selected.length === 0) return { result: text, matches: [] };

    const chars = [...text];
    const parts: string[] = [];
    let pos = 0;

    for (const m of selected) {
      if (m.start > pos) {
        parts.push(chars.slice(pos, m.start).join(""));
      }
      parts.push(rules[m.ruleIndex].to);
      pos = m.start + m.length;
    }

    if (pos < chars.length) {
      parts.push(chars.slice(pos).join(""));
    }

    return { result: parts.join(""), matches: selected };
  };
}

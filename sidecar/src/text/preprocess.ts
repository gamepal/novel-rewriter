import { createReplacer } from "./aho-corasick.js";
import type { ReplacementRule, Match } from "./aho-corasick.js";

export interface PreprocessInput {
  origBody: string;
  origTitle: string;
  synopsis: string; // global story background
  rules: ReplacementRule[];
}

export interface PreprocessResult {
  preprocessedBody: string;
  preprocessedTitle: string;
  preprocessedSynopsis: string;
  bodyMatches: Match[];
  titleMatches: Match[];
  synopsisMatches: Match[];
}

/**
 * Apply replacement rules to body, title, and synopsis using a single shared
 * Aho-Corasick trie. This ensures all three fields use the same rule set and
 * the trie is built only once per invocation.
 */
export function preprocess(input: PreprocessInput): PreprocessResult {
  const replace = createReplacer(input.rules);

  const body = replace(input.origBody);
  const title = replace(input.origTitle);
  const synopsis = replace(input.synopsis);

  return {
    preprocessedBody: body.result,
    preprocessedTitle: title.result,
    preprocessedSynopsis: synopsis.result,
    bodyMatches: body.matches,
    titleMatches: title.matches,
    synopsisMatches: synopsis.matches,
  };
}

/**
 * .txt file parser for novel import.
 * Splits text into chapters based on regex pattern.
 */

import { countWords } from "../api/retry.js";

export interface ParsedChapter {
  title: string;
  body: string;
  words: number;
}

export interface ParseResult {
  chapters: ParsedChapter[];
  totalWords: number;
  avgWordsPerChapter: number;
}

/**
 * Default chapter title regex: matches common Chinese novel chapter patterns.
 */
export const DEFAULT_CHAPTER_REGEX =
  /^[\s　]*(第[零〇一二三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟\d]+[章节回卷集][\s　]*.*?)$/gm;

/**
 * Parse a .txt novel file into chapters.
 */
export function parseTxtNovel(
  content: string,
  chapterRegex: RegExp = DEFAULT_CHAPTER_REGEX
): ParseResult {
  // Reset regex lastIndex
  chapterRegex.lastIndex = 0;

  const matches: Array<{ title: string; index: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = chapterRegex.exec(content)) !== null) {
    matches.push({
      title: match[1].trim(),
      index: match.index,
    });
  }

  if (matches.length === 0) {
    // No chapters found — treat entire content as single chapter
    const words = countWords(content);
    return {
      chapters: [{ title: "全文", body: content.trim(), words }],
      totalWords: words,
      avgWordsPerChapter: words,
    };
  }

  const chapters: ParsedChapter[] = [];
  let totalWords = 0;

  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index + matches[i].title.length;
    const end = i + 1 < matches.length ? matches[i + 1].index : content.length;
    const body = content.slice(start, end).trim();
    const words = countWords(body);
    totalWords += words;

    chapters.push({
      title: matches[i].title,
      body,
      words,
    });
  }

  return {
    chapters,
    totalWords,
    avgWordsPerChapter:
      chapters.length > 0 ? Math.round(totalWords / chapters.length) : 0,
  };
}

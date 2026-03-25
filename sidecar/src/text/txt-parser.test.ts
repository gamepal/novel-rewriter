import { describe, test, expect } from "@jest/globals";
import { parseTxtNovel, DEFAULT_CHAPTER_REGEX } from "./txt-parser.js";

describe("parseTxtNovel", () => {
  test("parses standard Chinese chapter titles", () => {
    const content = `
第一章 少年出山

　　天边泛起鱼肚白，少年背着行囊走出山门。

第二章 初入江湖

　　城镇热闹非凡，少年看得眼花缭乱。
`;
    const result = parseTxtNovel(content);
    expect(result.chapters.length).toBe(2);
    expect(result.chapters[0].title).toBe("第一章 少年出山");
    expect(result.chapters[0].body).toContain("少年背着行囊");
    expect(result.chapters[1].title).toBe("第二章 初入江湖");
    expect(result.totalWords).toBeGreaterThan(0);
  });

  test("parses numeric chapter titles", () => {
    const content = `
第1章 开始

正文一。

第2章 继续

正文二。
`;
    const result = parseTxtNovel(content);
    expect(result.chapters.length).toBe(2);
    expect(result.chapters[0].title).toBe("第1章 开始");
  });

  test("parses 回 and 节 variants", () => {
    const content = `
第一回 风起云涌

内容一。

第二回 龙争虎斗

内容二。
`;
    const result = parseTxtNovel(content);
    expect(result.chapters.length).toBe(2);
    expect(result.chapters[0].title).toBe("第一回 风起云涌");
  });

  test("no chapters → single chapter", () => {
    const content = "这是一篇没有章节标题的文本内容。";
    const result = parseTxtNovel(content);
    expect(result.chapters.length).toBe(1);
    expect(result.chapters[0].title).toBe("全文");
    expect(result.chapters[0].body).toBe(content);
  });

  test("word counts are correct", () => {
    const content = `
第一章 测试

　　这里有十个字这里有。
`;
    const result = parseTxtNovel(content);
    expect(result.chapters[0].words).toBeGreaterThan(0);
    expect(result.totalWords).toBe(result.chapters[0].words);
    expect(result.avgWordsPerChapter).toBe(result.chapters[0].words);
  });

  test("custom regex pattern", () => {
    const content = `
Chapter 1: Begin

Content one.

Chapter 2: Continue

Content two.
`;
    const customRegex = /^(Chapter \d+:.*?)$/gm;
    const result = parseTxtNovel(content, customRegex);
    expect(result.chapters.length).toBe(2);
    expect(result.chapters[0].title).toBe("Chapter 1: Begin");
  });

  test("handles large numbers of chapters", () => {
    const chapters = [];
    for (let i = 1; i <= 100; i++) {
      chapters.push(`第${i}章 标题${i}\n\n内容${i}。`);
    }
    const content = chapters.join("\n\n");
    const result = parseTxtNovel(content);
    expect(result.chapters.length).toBe(100);
  });
});

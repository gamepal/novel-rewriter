import { describe, test, expect } from "@jest/globals";
import { replaceAll, createReplacer } from "./aho-corasick.js";
import type { ReplacementRule } from "./aho-corasick.js";

describe("Aho-Corasick replacement", () => {
  test("basic single replacement", () => {
    const rules: ReplacementRule[] = [{ from: "王大山", to: "李明远" }];
    const { result } = replaceAll("大侠王大山仗剑走天涯", rules);
    expect(result).toBe("大侠李明远仗剑走天涯");
  });

  test("multiple replacements in one pass", () => {
    const rules: ReplacementRule[] = [
      { from: "王大山", to: "李明远" },
      { from: "青龙派", to: "白虎门" },
    ];
    const { result } = replaceAll("王大山来自青龙派", rules);
    expect(result).toBe("李明远来自白虎门");
  });

  test("no chain pollution: A→B, B→C does not cause A→C", () => {
    const rules: ReplacementRule[] = [
      { from: "张三", to: "李四" },
      { from: "李四", to: "王五" },
    ];
    const { result } = replaceAll("张三和李四是好友", rules);
    expect(result).toBe("李四和王五是好友");
  });

  test("no chain pollution: replacement does not feed back into matching", () => {
    const rules: ReplacementRule[] = [
      { from: "AB", to: "CD" },
      { from: "CD", to: "EF" },
    ];
    const { result } = replaceAll("ABCD", rules);
    // AB→CD, then the original CD→EF; AB should not become EF
    expect(result).toBe("CDEF");
  });

  test("same start position: longest match wins", () => {
    const rules: ReplacementRule[] = [
      { from: "王大", to: "李" },     // shorter
      { from: "王大山", to: "李明远" }, // longer — should win
    ];
    const { result } = replaceAll("王大山来了", rules);
    expect(result).toBe("李明远来了");
  });

  test("same start, same length: earlier rule wins (table order)", () => {
    const rules: ReplacementRule[] = [
      { from: "AB", to: "CD" }, // rule 0 — should win
      { from: "AB", to: "EF" }, // rule 1
    ];
    const { result } = replaceAll("AB", rules);
    expect(result).toBe("CD");
  });

  test("overlapping patterns: non-overlapping greedy left-to-right", () => {
    const rules: ReplacementRule[] = [
      { from: "ABC", to: "X" },
      { from: "BCD", to: "Y" },
    ];
    // "ABCD": ABC starts at 0 (len 3), BCD starts at 1 (len 3)
    // Left-to-right: ABC at 0 wins, BCD at 1 is overlapping → skipped
    // D remains
    const { result } = replaceAll("ABCD", rules);
    expect(result).toBe("XD");
  });

  test("Unicode Chinese characters handled correctly", () => {
    const rules: ReplacementRule[] = [
      { from: "凌霄", to: "九天" },
      { from: "剑法", to: "拳法" },
    ];
    const { result } = replaceAll("凌霄剑法天下无双", rules);
    expect(result).toBe("九天拳法天下无双");
  });

  test("mixed Chinese and ASCII", () => {
    const rules: ReplacementRule[] = [
      { from: "HP", to: "生命值" },
      { from: "MP", to: "魔法值" },
    ];
    const { result } = replaceAll("角色HP100，MP50", rules);
    expect(result).toBe("角色生命值100，魔法值50");
  });

  test("empty text returns empty", () => {
    const rules: ReplacementRule[] = [{ from: "a", to: "b" }];
    const { result } = replaceAll("", rules);
    expect(result).toBe("");
  });

  test("empty rules returns original text", () => {
    const { result } = replaceAll("hello world", []);
    expect(result).toBe("hello world");
  });

  test("no matches returns original text", () => {
    const rules: ReplacementRule[] = [{ from: "xyz", to: "abc" }];
    const { result } = replaceAll("hello world", rules);
    expect(result).toBe("hello world");
  });

  test("multiple occurrences of same pattern", () => {
    const rules: ReplacementRule[] = [{ from: "张三", to: "李四" }];
    const { result } = replaceAll("张三来找张三了", rules);
    expect(result).toBe("李四来找李四了");
  });

  test("replacement to empty string (deletion)", () => {
    const rules: ReplacementRule[] = [{ from: "的", to: "" }];
    const { result } = replaceAll("我的世界的尽头", rules);
    expect(result).toBe("我世界尽头");
  });

  test("replacement to longer string", () => {
    const rules: ReplacementRule[] = [
      { from: "小明", to: "上官明轩大将军" },
    ];
    const { result } = replaceAll("小明回家了", rules);
    expect(result).toBe("上官明轩大将军回家了");
  });

  test("adjacent matches", () => {
    const rules: ReplacementRule[] = [
      { from: "AB", to: "X" },
      { from: "CD", to: "Y" },
    ];
    const { result } = replaceAll("ABCD", rules);
    expect(result).toBe("XY");
  });

  test("matches returns applied matches info", () => {
    const rules: ReplacementRule[] = [
      { from: "王大山", to: "李明远" },
      { from: "青龙派", to: "白虎门" },
    ];
    const { matches } = replaceAll("王大山来自青龙派", rules);
    expect(matches.length).toBe(2);
    expect(matches[0].start).toBe(0);
    expect(matches[0].ruleIndex).toBe(0);
    expect(matches[1].start).toBe(5); // after 王大山来自
    expect(matches[1].ruleIndex).toBe(1);
  });

  test("emoji in text handled correctly", () => {
    const rules: ReplacementRule[] = [{ from: "😀", to: "😎" }];
    const { result } = replaceAll("你好😀世界", rules);
    expect(result).toBe("你好😎世界");
  });

  test("createReplacer reuses trie for multiple texts", () => {
    const rules: ReplacementRule[] = [
      { from: "王大山", to: "李明远" },
      { from: "青龙派", to: "白虎门" },
    ];
    const replace = createReplacer(rules);
    expect(replace("王大山").result).toBe("李明远");
    expect(replace("青龙派弟子").result).toBe("白虎门弟子");
    expect(replace("无关文本").result).toBe("无关文本");
  });

  test("large number of rules", () => {
    const rules: ReplacementRule[] = [];
    for (let i = 0; i < 100; i++) {
      rules.push({ from: `name${i}`, to: `alias${i}` });
    }
    const text = "name0和name50和name99都来了";
    const { result } = replaceAll(text, rules);
    expect(result).toBe("alias0和alias50和alias99都来了");
  });

  test("PRD example: full novel replacement scenario", () => {
    const rules: ReplacementRule[] = [
      { from: "张无忌", to: "李明远" },
      { from: "赵敏", to: "苏雅琳" },
      { from: "明教", to: "天道宗" },
      { from: "乾坤大挪移", to: "太极无极功" },
      { from: "光明顶", to: "玄天峰" },
    ];
    const text = "张无忌在光明顶使出乾坤大挪移，赵敏在明教总坛观战。";
    const { result, matches } = replaceAll(text, rules);
    expect(result).toBe(
      "李明远在玄天峰使出太极无极功，苏雅琳在天道宗总坛观战。"
    );
    expect(matches.length).toBe(5);
  });

  // T15 additional tests: chain pollution and overlap with real-world names

  test("chain pollution with 3 rules: A→B, B→C, C→A", () => {
    const rules: ReplacementRule[] = [
      { from: "甲", to: "乙" },
      { from: "乙", to: "丙" },
      { from: "丙", to: "甲" },
    ];
    const { result } = replaceAll("甲乙丙", rules);
    // Each original char should be replaced exactly once, not chained
    expect(result).toBe("乙丙甲");
  });

  test("overlap: 慕容复/慕容 both in rule table", () => {
    const rules: ReplacementRule[] = [
      { from: "慕容复", to: "上官明" }, // longer, should match "慕容复"
      { from: "慕容", to: "东方" },     // shorter, should match standalone "慕容"
    ];
    const { result } = replaceAll("慕容复和慕容家族", rules);
    expect(result).toBe("上官明和东方家族");
  });

  test("overlap: 慕容 first in table, 慕容复 second (longest still wins)", () => {
    const rules: ReplacementRule[] = [
      { from: "慕容", to: "东方" },
      { from: "慕容复", to: "上官明" },
    ];
    const { result } = replaceAll("慕容复和慕容家族", rules);
    // longest-match at same start wins regardless of rule order
    expect(result).toBe("上官明和东方家族");
  });

  test("chain pollution: double replacement prevented", () => {
    // 令狐冲 → 独孤信, 独孤 → 西门
    // "令狐冲独孤求败" should become "独孤信西门求败"
    // NOT "西门信西门求败" (chain pollution)
    const rules: ReplacementRule[] = [
      { from: "令狐冲", to: "独孤信" },
      { from: "独孤", to: "西门" },
    ];
    const { result } = replaceAll("令狐冲独孤求败", rules);
    expect(result).toBe("独孤信西门求败");
  });

  test("multiple overlaps with prefix sharing", () => {
    const rules: ReplacementRule[] = [
      { from: "东方不败", to: "西门不败" },
      { from: "东方", to: "南方" },
      { from: "东", to: "西" },
    ];
    const { result } = replaceAll("东方不败东方东人", rules);
    // 东方不败: longest "东方不败" wins
    // 东方: "东方" matches
    // 东: "东" matches
    expect(result).toBe("西门不败南方西人");
  });
});

/**
 * UT-02 Aho-Corasick 替换引擎
 */
import { describe, test, expect } from "@jest/globals";
import { replaceAll, type ReplacementRule } from "../../src/text/aho-corasick.js";
import { preprocess } from "../../src/text/preprocess.js";

// Helper: replaceAll returns { result, matches }, we only need result for these tests
function replace(text: string, rules: ReplacementRule[]): string {
  return replaceAll(text, rules).result;
}

describe("UT-02 Aho-Corasick 替换引擎", () => {
  test("TC-UT-02-01 基础单条替换", () => {
    expect(replace("萧炎站在山顶", [{ from: "萧炎", to: "云天" }])).toBe("云天站在山顶");
  });

  test("TC-UT-02-02 连环污染防护", () => {
    const rules: ReplacementRule[] = [
      { from: "张三", to: "李四" },
      { from: "李四", to: "王五" },
    ];
    expect(replace("张三和李四", rules)).toBe("李四和王五");
  });

  test("TC-UT-02-03 同起点最长优先", () => {
    const rules: ReplacementRule[] = [
      { from: "慕容", to: "林" },
      { from: "慕容复", to: "叶枫" },
    ];
    expect(replace("慕容复来了", rules)).toBe("叶枫来了");
  });

  test("TC-UT-02-04 同起点同长度按规则表顺序", () => {
    const rules: ReplacementRule[] = [
      { from: "AB", to: "XX" },
      { from: "AB", to: "YY" },
    ];
    expect(replace("AB", rules)).toBe("XX");
  });

  test("TC-UT-02-05 多处命中", () => {
    expect(replace("萧炎见到了萧炎的师父", [{ from: "萧炎", to: "云天" }])).toBe("云天见到了云天的师父");
  });

  test("TC-UT-02-06 替换范围：正文", () => {
    const result = preprocess({
      origBody: "萧炎练功",
      origTitle: "标题",
      synopsis: "",
      rules: [{ from: "萧炎", to: "云天" }],
    });
    expect(result.preprocessedBody).toBe("云天练功");
  });

  test("TC-UT-02-07 替换范围：标题", () => {
    const result = preprocess({
      origBody: "正文",
      origTitle: "萧炎传",
      synopsis: "",
      rules: [{ from: "萧炎", to: "云天" }],
    });
    expect(result.preprocessedTitle).toBe("云天传");
  });

  test("TC-UT-02-08 替换范围：全局背景", () => {
    const result = preprocess({
      origBody: "正文",
      origTitle: "标题",
      synopsis: "萧炎是主角",
      rules: [{ from: "萧炎", to: "云天" }],
    });
    expect(result.preprocessedSynopsis).toBe("云天是主角");
  });

  test("TC-UT-02-09 三处使用同一规则集", () => {
    const rules: ReplacementRule[] = [{ from: "萧炎", to: "云天" }];
    const result = preprocess({
      origBody: "萧炎练功",
      origTitle: "萧炎传",
      synopsis: "萧炎是主角",
      rules,
    });
    expect(result.preprocessedBody).toBe("云天练功");
    expect(result.preprocessedTitle).toBe("云天传");
    expect(result.preprocessedSynopsis).toBe("云天是主角");
  });

  test("TC-UT-02-10 空规则表", () => {
    expect(replace("任意文本", [])).toBe("任意文本");
  });

  test("TC-UT-02-11 单字替换不误杀长词", () => {
    expect(replace("树林里的林动", [{ from: "林", to: "火" }])).toBe("树火里的火动");
  });
});

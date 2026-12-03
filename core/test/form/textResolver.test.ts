// =====================================================
// textResolver - Form 与翻译解耦的降级解析
//
// 只引入 Form 时不会加载 translator，LangText 退化为 zh_CN / 第一个可用值；
// 不依赖 @minecraft/server / @minecraft/server-ui 运行时。
// =====================================================
import { describe, it, expect } from "vitest";
import { createLangTextResolver, createTextResolver } from "../../src/textResolver";

const player = {} as any;

describe("textResolver 降级实现", () => {
    it("字符串原样返回并替换参数", () => {
        const t = createTextResolver(player);
        expect(t("hello")).toBe("hello");
        expect(t("index: {index}", { index: 2 })).toBe("index: 2");
    });

    it("LangText 优先 zh_CN，其次第一个可用值", () => {
        const t = createTextResolver(player);
        expect(t({ zh_CN: "中文", en_US: "English" })).toBe("中文");
        expect(t({ en_US: "English", ja_JP: "日本語" } as any)).toBe("English");
    });

    it("参数里嵌套的 LangText 也会被解析", () => {
        const t = createTextResolver(player);
        expect(t("共 {n} 项", { n: { zh_CN: "三", en_US: "three" } })).toBe("共 三 项");
    });

    it("RawMessage 原样返回", () => {
        const t = createTextResolver(player);
        const raw = { rawtext: [{ text: "hi" }] };
        expect(t(raw)).toBe(raw);
    });

    it("createLangTextResolver 只处理 LangText，空值返回空串", () => {
        const t = createLangTextResolver(player);
        expect(t({ zh_CN: "标题" })).toBe("标题");
        expect(t()).toBe("");
    });
});

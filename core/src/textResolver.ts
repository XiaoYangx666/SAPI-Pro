import type { Player, RawMessage } from "@minecraft/server";
import { isRawMessage } from "./Translate/interface";
import type { LangText, PureTranslator, UniversalTranslator } from "./Translate/interface";

type LangTextResolver = (
    player: Player,
    input: RawMessage | string | LangText | undefined,
    params?: Record<string, string | number | LangText>
) => string | RawMessage | undefined;

let resolver: LangTextResolver | undefined;

/**
 * 由翻译模块注册真正的解析器。
 * 未注册时（只引入 Form、不引入 Translate）退化为 zh_CN / 第一个可用语言。
 * @internal
 */
export function setLangTextResolver(fn: LangTextResolver) {
    resolver = fn;
}

function fallbackPick(text: LangText): string {
    return text.zh_CN ?? Object.values(text).find((v) => v !== undefined) ?? "";
}

function applyParams(tpl: string, params?: Record<string, string | number | LangText>) {
    if (!params) return tpl;
    return tpl.replace(/\{(\w+)\}/g, (match, key) => {
        const value = params[key];
        if (value === undefined) return match;
        if (typeof value === "object") return fallbackPick(value);
        return String(value);
    });
}

/** 与 translator.createUniversal 等价；未接入翻译时为无依赖的降级实现 */
export function createTextResolver(player: Player): UniversalTranslator {
    if (resolver) {
        return ((input, params) => resolver!(player, input, params)) as UniversalTranslator;
    }
    return ((input, params) => {
        if (input === undefined) return undefined;
        if (typeof input === "string") return applyParams(input, params);
        if (isRawMessage(input)) return input;
        return applyParams(fallbackPick(input), params);
    }) as UniversalTranslator;
}

/** 与 translator.createPureFor 等价；只处理 LangText */
export function createLangTextResolver(player: Player): PureTranslator {
    if (resolver) {
        return (input, params) => resolver!(player, input, params) as string;
    }
    return (input, params) => (input ? applyParams(fallbackPick(input), params) : "");
}

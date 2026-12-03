import { Player, RawMessage } from "@minecraft/server";
import { ScoreBoardDataBase } from "../DataBase/DataBase";
import { setLangTextResolver } from "../textResolver";
import { Logger } from "../utils/logger";
import {
    isRawMessage,
    LangText,
    LangTree,
    languages,
    PureTranslator,
    Translator,
    UniversalTranslator,
} from "./interface";
import { languageNames } from "./languages";

/**创建语言翻译结构 */
export function defineLangTree<T extends LangTree>(tree: T): T {
    return tree;
}

/**翻译器，用于翻译 */
class TranslationManager {
    private _langDB?: ScoreBoardDataBase;
    /**语言数据按需创建：只导入库、不翻译的包不必在加载阶段建计分板对象 */
    private get langDB(): ScoreBoardDataBase {
        return (this._langDB ??= new ScoreBoardDataBase("langDB"));
    }
    private readonly logger = new Logger("SAPI-Pro-" + TranslationManager.name);
    private _fallBackLang: languages = "zh_CN";
    private _enabledLanguages: languages[] = [
        "zh_CN",
        "zh_TW",
        "en_US",
        "ja_JP",
        "fr_FR",
        "pt_BR",
        "ko_KR",
        "es_ES",
    ];

    get fallBackLang() {
        return this._fallBackLang;
    }

    get enabledLanguages() {
        return this._enabledLanguages;
    }
    /**设置回退语言 */
    setFallBack(lang: languages) {
        this._fallBackLang = lang;
    }

    /**设置启用的语言 */
    setEnabledLanguages(langs: languages[]) {
        this._enabledLanguages = langs.filter((t) => languageNames[t] != undefined);
    }

    /**
     * 设置指定玩家的语言
     * @throw 当格式错误时抛出错误
     */
    setPlayerLang(player: Player, langId: number) {
        const keys = Object.keys(languageNames);
        const availableIds = this.enabledLanguages
            .map((lang) => keys.indexOf(lang))
            .filter((t) => t >= 0);
        if (availableIds.includes(langId)) {
            this.langDB.set(player, langId);
        } else {
            this.logger.error("setPlayerLang失败,langId错误");
            throw new Error("setPlayerLang失败,langId错误");
        }
    }

    /**
     * 重置指定玩家的语言
     */
    resetPlayerLang(player: Player) {
        this.langDB.rm(player);
    }

    /**
     * 获取指定玩家当前语言
     */
    getPlayerLangId(player: Player) {
        const langId = this.langDB.get(player);
        return langId;
    }

    /**
     * 获取指定语言的翻译数据包
     */
    getLangKeyById(langId: number) {
        try {
            const langKey = Object.keys(languageNames)[langId] as languages;
            return langKey;
        } catch (err) {
            this.logger.error("getLangKey失败", err);
        }
    }

    /**根据语言key获取id */
    getLangIdByKey(langKey: string) {
        const id = Object.keys(languageNames).indexOf(langKey);
        return id == -1 ? undefined : id;
    }

    /**
     * 为指定玩家创建一个一次性翻译函数
     */
    createPureFor(player: Player): PureTranslator {
        const langId = this.getPlayerLangId(player);
        const langKey = langId != undefined ? this.getLangKeyById(langId) : this._fallBackLang;

        return (translation?: LangText, params?: Record<string, string | number | LangText>) => {
            if (!translation) return "";
            const result = this.trans(translation, langKey);

            return this.applyParams(result, params, langKey);
        };
    }

    /**
     * 为指定玩家创建一个一次性翻译函数，带语义锚点
     */
    createFor(player: Player): Translator {
        const langId = this.getPlayerLangId(player);
        const langKey = langId != undefined ? this.getLangKeyById(langId) : undefined;

        // 提前定义替换函数，避免重复代码

        return (
            text: string,
            translation?: LangText,
            params?: Record<string, string | number | LangText>
        ) => {
            // 没语言 or 没翻译对象 → 用 text 作为模板
            if (!langKey || !translation) {
                return params ? this.applyParams(text, params) : text;
            }

            const trans = translation[langKey];

            // 当前语言无翻译 → 用 text
            if (!trans) {
                return this.applyParams(text, params, langKey);
            }

            // 正常翻译路径
            return this.applyParams(trans, params, langKey);
        };
    }

    /**创建一个可以自动识别RawMessage,string,langText的翻译函数 */
    createUniversal(player: Player): UniversalTranslator {
        const langId = this.getPlayerLangId(player);
        const langKey = langId != undefined ? this.getLangKeyById(langId) : this._fallBackLang;
        return (
            input: LangText | RawMessage | string | undefined,
            params?: Record<string, string | number | LangText>
        ) => {
            if (input === undefined) return undefined as any;
            //提前返回
            if (typeof input == "string" || isRawMessage(input)) return input;

            const result = this.trans(input, langKey);

            return this.applyParams(result, params, langKey);
        };
    }

    /**指定语言进行翻译(否则使用默认语言翻译) */
    translate(
        translation: LangText,
        params?: Record<string, string | number | LangText>,
        langKey?: languages
    ) {
        const result = this.trans(translation, langKey);
        // 正常翻译路径
        return this.applyParams(result, params, langKey);
    }

    private trans(translation: LangText, langKey?: languages) {
        const key = langKey ?? this._fallBackLang;
        const trans = translation[key];
        // 当前语言无翻译 → 用默认语言
        if (!trans) {
            return translation[this._fallBackLang] ?? "";
        }
        return trans;
    }

    private applyParams(
        tpl: string,
        params?: Record<string, string | number | LangText>,
        langKey?: languages
    ) {
        if (!params) return tpl;

        return tpl.replace(/\{(\w+)\}/g, (match, key) => {
            if (params[key] !== undefined) {
                const replacement = params[key];
                if (typeof replacement == "object") {
                    return this.trans(replacement, langKey);
                } else {
                    return String(replacement);
                }
            }
            return match;
        });
    }
}

/**翻译器 */
export const translator = new TranslationManager();

/**
 * 把 translator 接入 Form 等模块的文本解析。
 *
 * 刻意不做模块加载时自动接线：`translator` 属于可选模块，只有显式调用本函数
 * （或使用 `sapi-pro/Translate` 的入口）时才让 Form 的 LangText 走玩家语言。
 * 不调用时 Form 使用 `textResolver` 的降级实现（zh_CN / 第一个可用语言），
 * 这样只引 Form / Command 的包不会因为根入口 re-export 而被动带入翻译与计分板。
 */
export function installLangTextResolver() {
    setLangTextResolver((player, input, params) => translator.createUniversal(player)(input, params));
}

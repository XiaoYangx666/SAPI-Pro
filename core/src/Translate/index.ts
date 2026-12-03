// 翻译核心：只有 i18n 本身，不依赖表单/命令（也不依赖 @minecraft/server-ui）。
// 语言设置表单与 `.lang` 命令是可选适配层，见 ./uiEntry。
export * from "./interface";
export { languageNames } from "./languages";
export { defineLangTree, installLangTextResolver, translator } from "./translator";

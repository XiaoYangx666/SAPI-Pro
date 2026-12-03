// 翻译的可选适配层：语言设置表单 + `.lang` 命令。
// 依赖 Form / Command 子系统，单独入口是为了让只想用 translator 的包不必引入它们。
export { LangSettingForm } from "./ui";
export { langCmd } from "./langCmd";

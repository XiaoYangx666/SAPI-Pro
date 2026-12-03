import { DPDataBase, ScoreBoardJSONDataBase } from "./DataBase";

/**
 * 库内置的全局实例。
 *
 * 单独成模块，避免只使用 `DPDataBase` / `ScoreBoardDataBase` 的包在打包时
 * 把这两个实例和 ScoreBoardJSONDataBase 一起带进产物。
 */
export const exchangedb = new ScoreBoardJSONDataBase("exchange_new"); //脚本通信计分板
export const Configdb = new DPDataBase("Config");

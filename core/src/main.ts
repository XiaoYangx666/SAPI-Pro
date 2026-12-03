import { world } from "@minecraft/server";
import { LibConfig, PackInfo } from "./Config";
import { initCom } from "./System/ScriptCom";
import { setLoggerNamespace } from "./utils/logger";
import { gameDeferredRegistry } from "./Deferred";
import { bindFormBridge } from "./Form/formBridge";
import { ensureCommandSystem } from "./Command/main";
import { installLangTextResolver } from "./Translate/translator";
export * from "./Command/main";
export * from "./DataBase/index";
export * as Event from "./Event";
export * from "./Form/main";
export * as Func from "./func";
export type { PackInfo } from "./Config";
export * from "./utils/main";
export * from "./Translate/index";
// 翻译的可选适配层（语言设置表单 / .lang 命令）仍从根入口导出，兼容旧用法
export * from "./Translate/uiEntry";

let initialized = false;

/**
 * 完整初始化：命令系统、多包通信、跨包表单、延迟绑定。
 *
 * 这是显式开关：**不调用它，库就只是普通库**——不会注册原生命令、不会订阅聊天、
 * 不会参与多包选举，也不会写通信计分板。按需引入子路径（如 `sapi-pro/DataBase`）
 * 或直接使用导出的类即可。
 *
 * 只需要表单、想让打包产物更小时，改用 `sapi-pro/Form` 的 `initForm`。
 * 需要在脚本根上下文（早执行阶段）调用，和以前的用法一致。
 */
export function initSAPIPro(packInfo: PackInfo) {
    LibConfig.regPackInfo(packInfo);
    setLoggerNamespace(LibConfig.packInfo.nameSpace);
    // 命令系统必须尽早创建（原生命令要在 startup 事件前订阅）
    ensureCommandSystem();
    bindFormBridge();
    // 显式接线，避免根入口只取 init/表单时 translator 被 tree-shaking 裁掉
    installLangTextResolver();
    if (initialized) return;
    initialized = true;
    world.afterEvents.worldLoad.subscribe(() => {
        initCom();
        gameDeferredRegistry.bindAll();
    });
}

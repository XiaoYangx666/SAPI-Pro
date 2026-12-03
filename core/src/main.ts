import { world } from "@minecraft/server";
import { LibConfig, PackInfo } from "./Config";
import { initCom } from "./System/ScriptCom";
import { setLoggerNamespace } from "./utils/logger";
import { gameDeferredRegistry } from "./Deferred";
import { bindFormBridge } from "./Form/formBridge";
import { ensureCommandSystem } from "./Command/main";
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
 * 完整初始化：命令系统、跨包表单、延迟绑定。
 *
 * 这是显式开关：**不调用它，库就只是普通库**——不会注册原生命令、不会订阅聊天。
 * 按需引入子路径（如 `sapi-pro/DataBase`）或直接使用导出的类即可。
 *
 * 多包选举只服务 beta 的模拟聊天命令，且只在 beta 构建里存在；stable 构建会在
 * 编译期把 `initCom` 整段裁掉，不会带 `ScriptCom` / `exchangedb`。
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
    if (initialized) return;
    initialized = true;
    world.afterEvents.worldLoad.subscribe(() => {
        // 多包选举只用于 beta 的模拟聊天命令；stable 下整段死代码消除
        if (__BETA__) initCom();
        gameDeferredRegistry.bindAll();
    });
}

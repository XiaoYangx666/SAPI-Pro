import { world } from "@minecraft/server";
import { LibConfig, PackInfo } from "../Config";
import { gameDeferredRegistry } from "../Deferred";
import { setLoggerNamespace } from "../utils/logger";
import { bindFormBridge } from "./formBridge";

let initialized = false;

/**
 * 只初始化表单相关能力：跨包 `form:open` 监听 + worldLoad 延迟绑定。
 *
 * 不引入命令系统、多包通信、翻译与数据库，适合只用 `sapi-pro/Form` 的包。
 * 需要命令/多包时用根入口的 `initSAPIPro`。
 */
export function initForm(packInfo: PackInfo) {
    LibConfig.regPackInfo(packInfo);
    setLoggerNamespace(LibConfig.packInfo.nameSpace);
    bindFormBridge();
    if (initialized) return;
    initialized = true;
    world.afterEvents.worldLoad.subscribe(() => {
        gameDeferredRegistry.bindAll();
    });
}

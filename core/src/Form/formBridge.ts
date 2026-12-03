import { ScriptEventCommandMessageAfterEvent } from "@minecraft/server";
import { LibConfig } from "../Config";
import { ScriptEventBus } from "../Event";
import { getPlayerById, LibErrorMes } from "../func";
import { formManager } from "./formManager";
import { openFormData } from "./interface";

let bound = false;

/**
 * 绑定跨包表单入口（监听 `form:open`）。
 *
 * 单独成模块：只引入 Form 做本地表单的包不会把 Config/多包监听代码带进产物；
 * `initForm` / `initSAPIPro` 才会调用它。
 */
export function bindFormBridge() {
    if (bound) return;
    bound = true;
    ScriptEventBus.bind("form:open", listen);
}

function listen(t: ScriptEventCommandMessageAfterEvent) {
    try {
        const data = JSON.parse(t.message) as openFormData;
        if (data.nameSpace != LibConfig.packInfo.nameSpace) return;
        const player = getPlayerById(data.playerid);
        if (player) {
            formManager.openNamed(player, data.name, data.args, data.delay);
        }
    } catch (e) {
        LibErrorMes("外部打开表单失败", e);
    }
}

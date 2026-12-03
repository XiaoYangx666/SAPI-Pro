import { LibConfig } from "../Config";
import { exchangedb } from "../DataBase/instances";
import type { Command } from "./commandClass";

/**
 * 多包命令同步（仅 beta 渠道）。
 *
 * 从 `CommandManager` 拆出来，避免 stable 的命令子系统静态依赖
 * `DataBase/instances`（exchangedb）与多包通信逻辑。
 * 只在 `System/ScriptCom` 的 `__BETA__` 分支里调用，stable 构建会整段死代码消除。
 */

/** 非主包把本地命令注册到主机 */
export function regToHost(commands: Map<string, Command>) {
    if (LibConfig.packInfo.uuid == undefined) return;
    const obj = [...commands.entries()].reduce(
        (obj: any, [key, value]) => ((obj[key] = value), obj),
        {}
    );
    return exchangedb.edit((data) => {
        data["cmd"][LibConfig.packInfo.uuid!] = obj;
    });
}

/** 主机接收其他包注册的命令 */
export function regClientCommand(commands: Map<string, Command>) {
    try {
        const commandObj = exchangedb.get("cmd") as Record<string, Record<string, Command>>;
        for (let records of Object.values(commandObj)) {
            for (let [name, command] of Object.entries(records)) {
                if (!commands.has(name)) {
                    command.isClientCommand = true;
                    commands.set(name, command);
                }
            }
        }
    } catch (err) {
        console.warn("命令注册失败");
    }
}

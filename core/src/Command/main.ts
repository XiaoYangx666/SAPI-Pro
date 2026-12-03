import { CommandHelp } from "./help";
import { CommandManager } from "./manager";
import { NativeCommandParser } from "./parser/nativeParser";
import { CommandParser } from "./parser/parser";
import { chatBus } from "../Event/chatBus";

//初始化
function initCommandSystem() {
    // 模拟命令解析器与自定义 help（.help）仅 beta 渠道存在；stable 渠道 __BETA__=false 时整段死代码消除，
    // parser.ts / help.ts 不进入产物。stable 只注册游戏原生命令，自定义 help 由游戏自带 /help 覆盖
    const parser = __BETA__ ? new CommandParser() : undefined;
    const nativeParser = new NativeCommandParser();
    const pcommand = new CommandManager(parser, nativeParser);
    const help = __BETA__ ? new CommandHelp(pcommand, parser) : undefined;
    parser?.init(pcommand);
    pcommand.init(help);
    // 聊天触发的模拟命令接线：仅 beta 渠道订阅 chatBus（__BETA__=false 时整段死代码消除，
    // 且 chatBus 模块被 stable 的 treeshake.moduleSideEffects 声明为无副作用，整个实例不进 stable 产物）
    if (__BETA__) chatBus.subscribe(pcommand.runCommand.bind(pcommand));
    return pcommand;
}

let instance: CommandManager | undefined;

/**
 * 获取（必要时创建）命令系统。
 *
 * 命令系统创建时会订阅 `system.beforeEvents.startup`（原生命令注册必须早执行订阅），
 * 因此不能在模块导入阶段无条件创建——只用 DataBase / Form 的包不应该背上命令系统。
 * 首次访问 `pcommand` 或调用 `initSAPIPro(..., { command: true })` 时才创建。
 * @internal
 */
export function ensureCommandSystem(): CommandManager {
    return (instance ??= initCommandSystem());
}

/**
 * 命令管理器。惰性代理：真正被访问时才创建命令系统。
 * 正常在脚本根上下文注册命令（`pcommand.registerNative(...)`）依旧处于早执行阶段，
 * 原生命令不会因此错过 startup 事件。
 */
export const pcommand: CommandManager = new Proxy({} as CommandManager, {
    get(_target, prop) {
        const target = ensureCommandSystem();
        const value = Reflect.get(target, prop) as unknown;
        // 方法需要绑定到真实实例，否则 `this` 会指向代理
        return typeof value === "function" ? value.bind(target) : value;
    },
    set(_target, prop, value) {
        return Reflect.set(ensureCommandSystem(), prop, value);
    },
});

export { CommandManager } from "./manager";
export * from "./commandClass";
export * from "./interface";

/**
 * PackNet 子路径入口。
 *
 * 用法：
 * ```ts
 * import { initPackNet } from "sapi-pro/Net";
 * const net = initPackNet();               // 使用 LibConfig 里的包信息
 * net.on("music/manifest", (data, ctx) => { ... });
 * await net.send(peerId, "music/manifest", manifest);
 * ```
 *
 * 不调用 `initPackNet` 时，模块只提供类与工具，不会订阅 scriptevent、
 * 不会建立定时器——和其它 SAPI-Pro 模块一样是显式开关。
 */
import { LibConfig } from "../Config";
import { PackNet, type PackNetOptions } from "./PackNet";

export * from "./protocol";
export * from "./transport";
export * from "./PackNet";

let instance: PackNet | undefined;

export type InitPackNetOptions = Omit<Partial<PackNetOptions>, "id"> & {
    /** 不填则使用 `initSAPIPro` 注册的行为包 uuid。 */
    id?: string;
};

/**
 * 创建并启动进程内唯一的 PackNet 实例。
 * 重复调用返回同一个实例。
 */
export function initPackNet(options: InitPackNetOptions = {}): PackNet {
    if (instance) return instance;
    const info = LibConfig.packInfo;
    const id = options.id ?? info.uuid;
    if (!id) {
        throw new Error("PackNet: 行为包缺少 uuid，无法参与跨包通信");
    }
    const { id: _id, name, version, ...rest } = options;
    instance = new PackNet({
        ...rest,
        id,
        name: name ?? info.name,
        version: version ?? info.version,
    });
    instance.start();
    return instance;
}

/** 获取已经创建的实例；未初始化时返回 undefined。 */
export function getPackNet(): PackNet | undefined {
    return instance;
}

/** 停止并释放单例，主要用于测试或重载场景。 */
export function stopPackNet(): void {
    instance?.stop();
    instance = undefined;
}

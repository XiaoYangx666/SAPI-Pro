import type { Player } from "@minecraft/server";
import type { SAPIProFormContext } from "./form";
import type { formDataType, FormLike } from "./interface";

/**
 * 表单运行时适配器。
 *
 * `formManager` 只负责栈、代际与通用调度；某一类表单（如 DDUI）的显示/关闭/清理
 * 由对应模块注册适配器实现，避免传统表单的产物强行带上 DDUI 的代码。
 */
export interface FormAdapter {
    /** 重新显示前额外的等待 tick（用于客户端结算） */
    readonly settleTicks: number;
    /** 这个表单是否由本适配器接管 */
    owns(form: FormLike<any>): boolean;
    /** 显示（由适配器自行处理异步生命周期） */
    show(
        player: Player,
        context: SAPIProFormContext<formDataType, any>,
        isCurrent: () => boolean,
        after: () => void
    ): void;
    /** 该玩家当前是否有本适配器的表单在显示 */
    isActive(player: Player): boolean;
    /** 强制关闭，返回是否处理了该玩家 */
    close(player: Player): boolean;
    /** 周期性清理掉线玩家 */
    cleanupOffline(): void;
    /** 释放某个表单上下文上挂载的适配器资源 */
    disposeContext(context: SAPIProFormContext<formDataType, any>): void;
}

const adapters: FormAdapter[] = [];

/** 注册（重复注册同一适配器会被忽略） */
export function registerFormAdapter(adapter: FormAdapter) {
    if (!adapters.includes(adapter)) adapters.push(adapter);
}

export function findFormAdapter(form: FormLike<any>): FormAdapter | undefined {
    return adapters.find((adapter) => adapter.owns(form));
}

export function getFormAdapters(): readonly FormAdapter[] {
    return adapters;
}

/** 所有适配器要求的最大结算等待 */
export function getAdapterSettleTicks(): number {
    return adapters.reduce((max, adapter) => Math.max(max, adapter.settleTicks), 0);
}

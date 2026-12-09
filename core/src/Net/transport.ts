/**
 * PackNet 传输层：把一帧字符串发到总线上，并从总线收帧。
 *
 * 默认实现走 `system.sendScriptEvent`。SAPI-Pro 的跨包表单已经用它
 * （`form:open`），所以这里沿用同一条通道，不依赖命令权限。
 *
 * 传输层只负责“尽力送达”，可靠性由 PackNet 的 ack/nack 负责。
 */
import { system, world } from "@minecraft/server";
import { DEFAULT_CHANNEL } from "./protocol";

export interface FrameTransport {
    /** 发送一帧。返回 false 表示这一帧没有成功交给底层。 */
    send(text: string): boolean;
    /** 订阅入站帧，返回取消订阅函数。 */
    subscribe(handler: (text: string) => void): () => void;
}

const CHANNEL_RE = /^[a-z0-9_]{1,32}$/;

/** 校验并规范化 scriptevent 命名空间。 */
export function normalizeChannel(channel: string | undefined): string {
    const value = (channel ?? DEFAULT_CHANNEL).toLowerCase();
    if (!CHANNEL_RE.test(value)) {
        throw new Error(`PackNet: 非法 channel "${channel}"，只允许小写字母、数字和下划线`);
    }
    return value;
}

/** 基于 `system.sendScriptEvent` 的传输实现。 */
export function createScriptEventTransport(channel: string): FrameTransport {
    const namespace = normalizeChannel(channel);
    const eventId = `${namespace}:frame`;
    return {
        send(text: string): boolean {
            try {
                system.sendScriptEvent(eventId, text);
                return true;
            } catch {
                return false;
            }
        },
        subscribe(handler: (text: string) => void): () => void {
            const callback = (event: { id: string; message: string }) => {
                if (event.id !== eventId) return;
                handler(event.message);
            };
            system.afterEvents.scriptEventReceive.subscribe(callback, { namespaces: [namespace] });
            return () => system.afterEvents.scriptEventReceive.unsubscribe(callback);
        },
    };
}

/**
 * 命令传输实现，作为 scriptevent 不可用时的兜底。
 *
 * 某些服务器关闭作弊后 `runCommand` 会失败；默认不启用，
 * 需要时通过 `transport` 选项显式传入。
 */
export function createCommandTransport(channel: string, dimensionId = "overworld"): FrameTransport {
    const namespace = normalizeChannel(channel);
    const eventId = `${namespace}:frame`;
    return {
        send(text: string): boolean {
            try {
                const result = world.getDimension(dimensionId).runCommand(`scriptevent ${eventId} ${text}`);
                return result.successCount > 0;
            } catch {
                return false;
            }
        },
        subscribe(handler: (text: string) => void): () => void {
            const callback = (event: { id: string; message: string }) => {
                if (event.id !== eventId) return;
                handler(event.message);
            };
            system.afterEvents.scriptEventReceive.subscribe(callback, { namespaces: [namespace] });
            return () => system.afterEvents.scriptEventReceive.unsubscribe(callback);
        },
    };
}

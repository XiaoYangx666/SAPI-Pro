import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({
    runInterval: vi.fn(() => 1),
    clearRun: vi.fn(),
    sendScriptEvent: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    unsubscribe: vi.fn(),
}));

vi.mock("@minecraft/server", () => ({
    system: {
        currentTick: 0,
        runInterval: mocks.runInterval,
        clearRun: mocks.clearRun,
        sendScriptEvent: mocks.sendScriptEvent,
        afterEvents: {
            scriptEventReceive: {
                subscribe: mocks.subscribe,
                unsubscribe: mocks.unsubscribe,
            },
        },
    },
    world: {
        getDimension: vi.fn(() => ({ runCommand: vi.fn(() => ({ successCount: 1 })) })),
        afterEvents: { worldLoad: { subscribe: vi.fn() } },
    },
    Player: class {},
    PlayerPermissionLevel: { Operator: "operator" },
}));

// 导入 Net 子路径入口（不是根入口）
import "../../src/Net/index";
import { PackNet } from "../../src/Net/PackNet";

const callsAtImport = {
    runInterval: mocks.runInterval.mock.calls.length,
    subscribe: mocks.subscribe.mock.calls.length,
    send: mocks.sendScriptEvent.mock.calls.length,
};

describe("PackNet 按需启用", () => {
    it("导入 sapi-pro/Net 不会订阅 scriptevent、启动定时器或发消息", () => {
        expect(callsAtImport).toEqual({ runInterval: 0, subscribe: 0, send: 0 });
    });

    it("构造 PackNet 但未 start 时仍无副作用", () => {
        const net = new PackNet({
            id: "aaaaaaaa-0000-4000-8000-000000000001",
            transport: { send: () => true, subscribe: () => () => {} },
            runtime: { now: () => 0, runInterval: () => 1, clearRun: () => {} },
        });
        expect(mocks.runInterval).not.toHaveBeenCalled();
        expect(mocks.subscribe).not.toHaveBeenCalled();
        expect(mocks.sendScriptEvent).not.toHaveBeenCalled();
        net.stop();
    });

    it("根入口 main.ts 不引用 Net，未引入时会被打包器裁掉", () => {
        const main = readFileSync(new URL("../../src/main.ts", import.meta.url), "utf8");
        expect(main).not.toMatch(/from\s+["'](?:\.\/|@\/)Net/);
        expect(main).not.toMatch(/export\s+\*\s+from\s+["'](?:\.\/|@\/)Net/);
    });
});

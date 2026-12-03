// =====================================================
// 命令子系统耦合回归
//
// 命令系统曾经在 `Command/manager.ts` 里静态 import `DataBase/instances`
// （exchangedb）与 `../Event`，导致只引 `sapi-pro/Command` 的包也被迫带上
// 多包通信存储和事件总线。多包命令同步已拆到 `Command/multiPack.ts`，
// 这里锁住“只导入 Command 不会加载 DataBase/instances”。
// =====================================================
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    instancesLoaded: false,
}));

vi.mock("@minecraft/server", () => ({
    world: {
        getAllPlayers: vi.fn(() => []),
        getDimension: vi.fn(() => ({})),
        beforeEvents: {
            chatSend: { subscribe: vi.fn() },
        },
        afterEvents: {
            worldLoad: { subscribe: vi.fn() },
            itemUse: { subscribe: vi.fn() },
        },
    },
    system: {
        run: vi.fn(),
        runTimeout: vi.fn(),
        runInterval: vi.fn(() => 1),
        clearRun: vi.fn(),
        waitTicks: vi.fn(async () => {}),
        beforeEvents: {
            startup: { subscribe: vi.fn() },
        },
        afterEvents: {
            scriptEventReceive: { subscribe: vi.fn() },
        },
    },
    Player: class {},
    Entity: class {},
    Vector3: Object,
    VectorXZ: Object,
    RawMessage: Object,
    PlayerPermissionLevel: { Operator: "operator", Member: "member" },
    DisplaySlotId: {},
    CustomCommandSource: {},
    CustomCommandStatus: {},
    CustomCommandParamType: {
        Enum: "enum",
        Boolean: "boolean",
        Integer: "integer",
        Float: "float",
        PlayerSelector: "playerSelector",
        Location: "location",
        String: "string",
        ItemType: "itemType",
        BlockType: "blockType",
        EntitySelector: "entitySelector",
        EntityType: "entityType",
    },
}));

vi.mock("@minecraft/server-ui", () => ({
    FormRejectError: class extends Error {},
    ActionFormData: class {},
    MessageFormData: class {},
    ModalFormData: class {},
}));

vi.mock("../../src/DataBase/instances", () => {
    mocks.instancesLoaded = true;
    return {
        exchangedb: { edit: vi.fn(), get: vi.fn() },
        Configdb: {},
    };
});

describe("命令子系统不依赖多包通信", () => {
    beforeEach(() => {
        mocks.instancesLoaded = false;
    });

    it("只导入 Command 子路径不会加载 DataBase/instances", async () => {
        vi.resetModules();
        await import("../../src/Command/main");
        expect(mocks.instancesLoaded).toBe(false);
    });
});

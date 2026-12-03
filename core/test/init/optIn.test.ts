// =====================================================
// initSAPIPro - 显式初始化 / 按需引入测试
//
// 覆盖：导入库不得创建命令系统（不订阅 startup）、不得订阅 scriptEvent/chat；
// pcommand 惰性创建；initSAPIPro 全量初始化、initForm 只初始化表单。
// =====================================================
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    startupSubscribe: vi.fn(),
    scriptEventSubscribe: vi.fn(),
    chatSendSubscribe: vi.fn(),
    worldLoadSubscribe: vi.fn(),
    itemUseSubscribe: vi.fn(),
}));

vi.mock("@minecraft/server", () => ({
    world: {
        getAllPlayers: vi.fn(() => []),
        getDimension: vi.fn(() => ({})),
        beforeEvents: {
            chatSend: { subscribe: mocks.chatSendSubscribe },
        },
        afterEvents: {
            worldLoad: { subscribe: mocks.worldLoadSubscribe },
            itemUse: { subscribe: mocks.itemUseSubscribe },
        },
    },
    system: {
        run: vi.fn((cb: () => void) => {
            cb();
            return 0;
        }),
        runTimeout: vi.fn(),
        runInterval: vi.fn(() => 1),
        clearRun: vi.fn(),
        waitTicks: vi.fn(async () => {}),
        beforeEvents: {
            startup: { subscribe: mocks.startupSubscribe },
        },
        afterEvents: {
            scriptEventReceive: { subscribe: mocks.scriptEventSubscribe },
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

const packInfo = {
    name: "测试包",
    version: "1.0.0",
    author: "test",
    nameSpace: "optintest",
    description: "opt-in test",
};

/** 每个用例重新加载整棵模块图，避免单例与 init 标记互相污染 */
async function loadLib() {
    vi.resetModules();
    return import("../../src/main");
}

describe("initSAPIPro 显式初始化", () => {
    beforeEach(() => {
        for (const fn of Object.values(mocks)) fn.mockClear();
    });

    it("只导入库时不创建命令系统、不订阅 startup/scriptEvent/chat", async () => {
        await loadLib();
        expect(mocks.startupSubscribe).not.toHaveBeenCalled();
        expect(mocks.scriptEventSubscribe).not.toHaveBeenCalled();
        expect(mocks.chatSendSubscribe).not.toHaveBeenCalled();
    });

    it("访问 pcommand 时才惰性创建命令系统", async () => {
        const lib = await loadLib();
        expect(mocks.startupSubscribe).not.toHaveBeenCalled();

        // 读取一个属性即可触发创建
        void lib.pcommand.commands;

        expect(mocks.startupSubscribe).toHaveBeenCalledTimes(1);
        expect(mocks.chatSendSubscribe).toHaveBeenCalledTimes(1);
    });

    it("默认 init 启用命令与表单桥接", async () => {
        const lib = await loadLib();
        lib.initSAPIPro(packInfo);

        expect(mocks.startupSubscribe).toHaveBeenCalledTimes(1);
        expect(mocks.scriptEventSubscribe).toHaveBeenCalledTimes(1);
        expect(mocks.worldLoadSubscribe).toHaveBeenCalled();
    });

    it("initForm 只启用表单桥接，不注册命令/多包通信", async () => {
        const lib = await loadLib();
        lib.initForm(packInfo);

        expect(mocks.startupSubscribe).not.toHaveBeenCalled();
        expect(mocks.chatSendSubscribe).not.toHaveBeenCalled();
        expect(mocks.scriptEventSubscribe).toHaveBeenCalledTimes(1);
        expect(mocks.worldLoadSubscribe).toHaveBeenCalled();
    });

    it("初始化可重复调用，不重复订阅", async () => {
        const lib = await loadLib();
        lib.initForm(packInfo);
        lib.initForm(packInfo);
        expect(mocks.scriptEventSubscribe).toHaveBeenCalledTimes(1);

        const worldLoadCount = mocks.worldLoadSubscribe.mock.calls.length;
        lib.initForm(packInfo);
        expect(mocks.worldLoadSubscribe).toHaveBeenCalledTimes(worldLoadCount);
    });
});

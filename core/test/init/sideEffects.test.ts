// =====================================================
// 子路径导入副作用审计
//
// 断言：单独导入任何公开子路径（以及根入口）都不会：
//   - 创建命令系统 / 订阅 startup
//   - 订阅 chatSend / scriptEventReceive / itemUse
//   - 启动 runInterval
// 这是“不调用 initSAPIPro 就只是普通库”的回归防线。
// =====================================================
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    startupSubscribe: vi.fn(),
    scriptEventSubscribe: vi.fn(),
    chatSendSubscribe: vi.fn(),
    itemUseSubscribe: vi.fn(),
    worldLoadSubscribe: vi.fn(),
    runInterval: vi.fn(() => 1),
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
        runInterval: mocks.runInterval,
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

const subpaths: [string, string][] = [
    ["根入口 entry.beta", "../../src/entry.beta"],
    ["Command", "../../src/Command/main"],
    ["DataBase", "../../src/DataBase/index"],
    ["Form", "../../src/Form/main"],
    ["Translate", "../../src/Translate/index"],
    ["Translate/UI", "../../src/Translate/uiEntry"],
    ["Event", "../../src/Event.entry.beta"],
    ["Deferred", "../../src/Deferred/index"],
    ["func", "../../src/func"],
    ["constants", "../../src/constants"],
    ["utils", "../../src/utils/main"],
];

describe("子路径导入无运行时副作用", () => {
    beforeEach(() => {
        for (const fn of Object.values(mocks)) fn.mockClear();
    });

    for (const [name, path] of subpaths) {
        it(`${name} 导入时不订阅功能性事件、不启动定时器`, async () => {
            vi.resetModules();
            await import(path);

            expect({
                startup: mocks.startupSubscribe.mock.calls.length,
                chatSend: mocks.chatSendSubscribe.mock.calls.length,
                scriptEvent: mocks.scriptEventSubscribe.mock.calls.length,
                itemUse: mocks.itemUseSubscribe.mock.calls.length,
                runInterval: mocks.runInterval.mock.calls.length,
            }).toEqual({
                startup: 0,
                chatSend: 0,
                scriptEvent: 0,
                itemUse: 0,
                runInterval: 0,
            });
        });
    }

    it("根入口只保留 intervalBus 的一条 worldLoad 监听（基础设施）", async () => {
        vi.resetModules();
        await import("../../src/entry.beta");
        expect(mocks.worldLoadSubscribe).toHaveBeenCalledTimes(1);
    });

    it("Translate 核心只导出 i18n，不含表单/命令适配层", async () => {
        vi.resetModules();
        const core = await import("../../src/Translate/index");
        expect("translator" in core).toBe(true);
        expect("defineLangTree" in core).toBe(true);
        expect("LangSettingForm" in core).toBe(false);
        expect("langCmd" in core).toBe(false);
    });

    it("Translate/UI 单独导出表单与命令适配层", async () => {
        vi.resetModules();
        const ui = await import("../../src/Translate/uiEntry");
        expect("LangSettingForm" in ui).toBe(true);
        expect("langCmd" in ui).toBe(true);
    });
});

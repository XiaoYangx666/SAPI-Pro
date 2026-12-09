# SAPI-Pro

![Requires](https://img.shields.io/badge/依赖-SAPI%202.12.0%20Beta-red) ![Support](https://img.shields.io/badge/支持版本-MCBE%2026.66+-green)

[简体中文](README.md)|[English](README_EN.md)

## 目录

- [安装](#-安装)
    - [使用create-mcbe创建(推荐)](#方式一使用-create-mcbe-创建推荐)
    - [现有项目手动安装](#方式二现有项目手动安装)
- [核心功能](#核心功能)
    - [命令系统](#命令系统)
    - [表单导航](#表单导航)
    - [DDUI 响应式表单](#ddui-响应式表单)
    - [数据存储](#数据存储)
    - [多包通信](#多包通信)
    - [多语言](#多语言)
- [更新要点](#更新要点)
- [示例行为包](#示例行为包)
- [参考文档](#参考文档)
- [SKILL（AI 辅助开发）](#skillai-辅助开发)
- [支持与贡献](#支持与贡献)

---

## 📦 安装

### 方式一：使用 create-mcbe 创建（推荐）

如果你想基于 SAPI-Pro 创建新的脚本行为包，可以使用 [create-mcbe](https://www.npmjs.com/package/create-mcbe) 的 sapi-pro 模板。模板自带 [BEPack](https://www.npmjs.com/package/@bepack/cli) 构建/打包配置，并内置 sapi-pro 依赖解析插件，自动选择与 `@minecraft/*` 渠道匹配的 sapi-pro 版本。

1. 创建项目（默认使用 stable 渠道）

    ```bash
    npm create mcbe@latest my-addon -- --template sapi-pro --yes --install
    ```

2. 构建 / 开发

    ```bash
    cd my-addon
    npm run build   # 构建
    npm run dev     # 监听 + 复制到游戏开发目录
    npm run pack    # 打包 mcpack/mcaddon
    ```

> **提示**
> - 如需 Beta API：将 bepack.config.ts 中 `packs.bp.dependencies` 的 `@minecraft/server`、`@minecraft/server-ui`、`sapi-pro` 都改为 `"beta"`，再执行 `npm run bepack:install`。
> - sapi-pro 由 BEPack 解析并打包进 scripts 产物，不写入 manifest.json。
> - BEPack 的完整文档已打包在项目 `node_modules/@bepack/cli/` 中（README.zh-CN.md / reference.md），可随时查阅。

### 方式二：现有项目手动安装

1.  根据项目使用的 Script API 渠道安装对应版本：

    ```bash
    # Beta API
    npm i sapi-pro@beta

    # Stable API
    npm i sapi-pro@stable
    ```

2.  初始化库：

    ```typescript
    //src/main.ts
    import { PackInfo, initSAPIPro } from "sapi-pro";
    const packInfo: PackInfo = {
        name: "行为包名", //行为包名
        version: "1.0.0", //行为包版本
        author: "作者", //作者
        nameSpace: "sapipro", //命名空间
        description: "行为包描述", //包描述
    };
    // 初始化库（命令系统、跨包表单）
    initSAPIPro(packInfo);
    ```

> **按需初始化**
>
> `initSAPIPro` 是显式开关。不调用它时，库只提供类与工具函数：不会注册原生命令、不订阅聊天/scriptEvent。
>
> 只想要表单（不需要命令）时，用 `sapi-pro/Form` 的 `initForm`。它是独立的静态入口，打包时会真正裁掉命令系统：
>
> ```typescript
> import { initForm } from "sapi-pro/Form";
> initForm(packInfo); // 只绑定跨包表单 + worldLoad 延迟绑定
> ```
>
> 只用到某一个模块时，直接走子路径（体积更小、加载更快）：
>
> ```typescript
> import { DPDataBase } from "sapi-pro/DataBase";   // 数据存储
> import { ButtonForm } from "sapi-pro/Form";       // 表单
> import { translator } from "sapi-pro/Translate";  // 翻译
> import { intervalBus } from "sapi-pro/Event";
> ```
>
> 实测（0.4.5，BEPack 打包，beta）：
>
> | 用法 | 产物大小 |
> |---|---|
> | 只引 `sapi-pro/DataBase` | ~9 KB |
> | 只引 DDUI（`sapi-pro/Form`） | ~42 KB |
> | DDUI + `initForm` | ~46 KB |
> | 传统表单 + `initForm` | ~27 KB |
> | 只引 `sapi-pro/Translate` | ~10 KB |
> | `initSAPIPro` 全量 | ~99 KB（stable ~78 KB） |

---

## 核心功能

### 命令系统

命令系统支持模拟命令和游戏原生命令两种方式。`registerCommand` 注册以 `.` 开头的模拟命令，**仅 Beta 渠道可用**；`registerNative` 注册游戏内以 `/` 开头的原生命令，Beta / Stable 渠道均可用。Stable 渠道请使用 `registerNative`。

可以使用 Command 构造函数来创建命令，或使用`Command.fromObject`。在命令较为复杂时，推荐后者。

以下是两个简单的命令注册示例。你还可以创建更为复杂的命令,请阅读[命令注册](./tutorial/command.md)。

#### 命令示例

```typescript
import { Player, system } from "@minecraft/server";
import { Command, pcommand } from "sapi-pro";

const ExampleCmd = new Command("test", "命令测试", false, (player, param) => {
    player.sendMessage("SAPI-Pro，启动！");
});
const killCmd = Command.fromObject({
    name: "kill", //命令名
    explain: "紫砂", //命令解释
    handler(player, param) {
        //命令处理函数
        system.run(() => {
            player.kill(); //只读模式，需要使用system.run
        });
    },
});
// 注册模拟命令（仅 Beta）
pcommand.registerCommand(ExampleCmd);
// 注册原生命令（Beta / Stable 均可用）
pcommand.registerNative(killCmd);
```

#### 性能

实测 10000 条命令解析耗时 1100ms，平均 9 条/ms。1tick 可解析 300+命令，完全够用。

---

### 表单导航

通过 SAPI-Pro，你可以方便的创建表单，并进行表单的导航操作。

以下是一个简单的让用户不断输入的表单的示例，表单还有更多用法，请查阅[表单系统](./tutorial/form.md#表单系统)。

需要由状态驱动、带表单栈的页面时，见下一节 [DDUI 响应式表单](#ddui-响应式表单)。

#### 表单示例

```typescript
//注册表单
const testForm: SAPIProForm<ModalFormData> = {
    builder: (player, args) => {
        const form = new ModalFormData().title("测试表单").textField("1+1=?", "114514");
        args.ans = 2;
        return form;
    },
    handler: (res: ModalFormResponse, ctx) => {
        if (res.formValues) {
            if (parseInt(res.formValues[0] as string) == ctx.args.ans) {
                ctx.player.sendMessage("666答对了");
                return;
            }
        }
        ctx.player.sendMessage("菜，就多练");
        ctx.reopen();
    },
};
//注册打开表单的原生命令（Beta / Stable 均可用）
pcommand.registerNative(
    new Command("formtest", "表单测试", false, (player) => {
        formManager.open(player, testForm, {}, 10);
    })
);
```

---

### DDUI 响应式表单

DDUI 是对原生 `CustomForm` 的响应式封装。`DDUI.page()` 创建的页面同样是一个 `SAPIProForm`，与传统表单共用同一个表单栈；页面关闭时，页面里登记的订阅、定时器与外部信号会自动释放。

```typescript
import { DDUI } from "sapi-pro";

const SettingsPage = DDUI.page<{ save: (volume: number) => void }>(
    "设置",
    (ui, args) => {
        const volume = ui.number(100);
        const label = ui.computed([volume], () => `当前音量：${volume.getData()}%`);

        ui.onChange(volume, (value) => args.save(value));
        ui.label(label).slider("音量", volume, 0, 200, { step: 1 });
        ui.closeButton();
    }
);

const saveVolume = (volume: number) => {
    // 保存音量
};

// player 来自命令或事件回调
DDUI.open(player, SettingsPage, { save: saveVolume });
```

页面之间用 `ui.push` / `ui.back` / `ui.replace` / `ui.reopen` / `ui.reset` / `ui.close` 跳转，不需要“关闭 + 延时 + 重新 open”。完整用法见 [DDUI 响应式表单](./tutorial/ddui.md)。

---

### 数据存储

数据库用法详见 [数据库教程](tutorial/database.md)。

数据存储方面，SAPI-Pro 提供 `DPDataBase`、`CompactDPDataBase`、`ScoreBoardJSONDataBase` 和 `ScoreBoardDataBase`。其中 `CompactDPDataBase` 面向大量固定 schema 的同构记录，以位置编码减少 JSON 字段名重复开销；DynamicProperty 长字符串仍支持自动分片。

#### 动态存储示例

```typescript
import { Configdb } from "sapi-pro";
//存储数值(还可以存string,Vector3,boolean)
Configdb.set("test", 1);
//存储对象
Configdb.setJSON("info", { author: "XiaoYangx666", version: 0.1 });
//获取存储的数据
const testValue = Configdb.get("test") as number;
const info = Configdb.getJSON("info") as any;
//显示
world.sendMessage(testValue.toString());
world.sendMessage(info.author);
```

> 输出
> 1
> XiaoYangx666

---

### 多包通信

多包选举只用于 **beta 渠道的模拟聊天命令**：聊天输入是全局的，多个包同时监听 `.命令` 会重复执行，因此 beta 会选出一个主行为包统一接收模拟命令，其他包把自己的命令同步过去。

- **stable 渠道没有模拟命令**，因此不参与选举，也不会带入 `exchangedb` / `ScriptCom`。
- 原生命令不需要选举：每个包注册自己的 `namespace:command`，天然隔离。
- 跨包表单 `formManager.openExternal` 走 `scriptEvent`，与选举无关，两个渠道都可用。
- `exchangedb` 仍作为公开的 ScoreBoardJSONDataBase 实例导出，但库内部只在 beta 的命令同步里使用。

#### 跨包可靠通信（PackNet）

`scriptEvent` 本身只有“尽力送达”：单条消息有长度上限、没有发送者身份、没有 ack。`PackNet` 在它上面补了一层类似网络的协议：

- **分片**：`JSON -> UTF-8 -> base64`，按 1800 字符切片，避开 `@` 选择器替换和字节上限；
- **紧凑帧**：不是 JSON，而是 `D|from|to|sid|seq|idx|cnt|hash|chash|data` 这样的自定义文本帧；短句柄（12 hex）+ base36 数字，单帧固定开销约 60 字符；
- **分隔符安全**：载荷是 base64，`|` 和 `,` 不会出现在载荷里；句柄/会话/哈希是 hex，序号是 base36，nack 的逗号列表也只放 base36；
- **校验**：每个分片 CRC32，整条消息再校验一次；
- **可靠**：ack / nack（缺失分片位图）/ 超时重传 / 去重，语义是 at-least-once；
- **会话**：hello 心跳 + 在线包表，与加载顺序无关；
- **多路复用**：topic 订阅 + request/reply。

它不依赖世界动态属性——动态属性按行为包 header UUID 隔离，不能跨包共享。

`Net` 是**按需子路径**：根入口不导出它，所以没有 `import "sapi-pro/Net"` 的包不会把这段代码打进产物；模块导入阶段也没有任何订阅、定时器或消息发送，只有调用 `initPackNet()` 才会启用。

```ts
import { initPackNet } from "sapi-pro/Net";

const net = initPackNet(); // 使用 initSAPIPro 注册的 uuid / 名称 / 版本

net.on("music/manifest", (data, ctx) => {
    // 处理扩展包清单；ctx.reply 可用于 request/reply
});

const result = await net.send(peerId, "music/manifest", manifest); // 等 ack
net.broadcast("music/hello", { role: "extension" });                // 不等待 ack
const answer = await net.request(peerId, "music/query", { album: "jay:jay-2000" });
```

`initPackNet` 是显式开关：不调用时只提供类，不订阅 scriptevent、不建立定时器。channel、分片大小、重传次数等都可以通过选项覆盖。广播是 best-effort；需要确认送达时用 `send` / `request`。

任何已安装的包都能发消息，`from` 是对方自报的 uuid，协议不做签名。业务层应把消息当作不可信输入做 schema 校验。

---

### 多语言

sapi-pro 支持多语言，不使用传统的字符串键进行翻译，而是通过对象结构定义语言包，配合翻译函数直接使用：

```ts
import { defineLangTree, translator } from "sapi-pro";
// 定义语言文本对象
export const LangUI = defineLangTree({
    title: {
        zh_CN: "设置",
        en_US: "Settings",
        ja_JP: "設定",
    },
});

// 在代码中使用翻译
const t = translator.createFor(player);
const form = new ModalFormData().title(t("设置", LangUI.title));
```

翻译核心不依赖表单与命令系统，只想要 i18n 时可以走子路径：

```ts
import { defineLangTree, translator } from "sapi-pro/Translate";
```

自带的语言设置表单与 `.lang` 命令是可选适配层，单独放在 `sapi-pro/Translate/UI`（根入口仍照常导出 `LangSettingForm` / `langCmd`）：

```ts
import { LangSettingForm, langCmd } from "sapi-pro/Translate/UI";
```

> **0.4.5 迁移提示**：`sapi-pro/Translate` 现在只导出核心 i18n。以前从该子路径导入 `LangSettingForm` / `langCmd` 的代码，请改从 `sapi-pro/Translate/UI` 或根入口 `sapi-pro` 导入；根入口的旧用法不受影响。

表单系统也不依赖翻译引擎：`sapi-pro/Form` 可以单独引入，里面的 `LangText` 在未接入翻译模块时会退化取 `zh_CN`（或第一个可用语言）。需要按玩家语言翻译时，显式导入 `installLangTextResolver` 并调用一次：

```ts
import { installLangTextResolver } from "sapi-pro/Translate";
installLangTextResolver();
```

`initSAPIPro()` 不再隐式接入翻译，避免不用翻译的包被带入计分板与翻译模块。

---

## 更新要点

### v0.4.4

- 新增 DDUI 响应式表单：基于原生 `CustomForm` 与 Observable，提供页面级资源托管、`computed` / `watch` 派生状态，以及与表单导航共用的表单栈（`push` / `back` / `replace` / `reopen` / `reset` / `close`）。
- 修复表单导航在异步展示期间的状态问题：过期回调不再修改当前导航，玩家关闭页面在有上级时按返回处理，页面关闭后释放表单栈引用。
- `@minecraft/server` 与 `@minecraft/server-ui` 升级到 2.12.0 Beta / 2.4.0 Beta（stable 渠道 2.11.0 / 2.3.0）。

## 示例行为包

[自动整理](https://gitee.com/ykxyx666_admin/sorter-be)

[MCBE 音乐播放器](https://gitee.com/ykxyx666_admin/music-player-mcbe)

[简单假人](https://gitee.com/ykxyx666_admin/simple-sp)

## 参考文档

[SAPI-Pro 参考文档](./tutorial/README.md)

[BEPack 构建工具](https://github.com/XiaoYangx666/BEPack)

## SKILL（AI 辅助开发）

本项目提供了 `sapi-pro-dev` Skill，供支持 Skill 机制的 AI 编码助手（如 Claude Code）使用，帮助 AI 理解 SAPI-Pro 的项目结构与开发规范。

Skill 源文件：[skills/sapi-pro-dev/SKILL.md](./skills/sapi-pro-dev/SKILL.md)

## 支持与贡献

欢迎各位大佬莅临修改

问题反馈：<2408807389@qq.com>

GitHub 仓库：[https://github.com/XiaoYangx666/SAPI-Pro](https://github.com/XiaoYangx666/SAPI-Pro)

Gitee 仓库: [gitee.com/ykxyx666_admin/SAPI-Pro](https://gitee.com/ykxyx666_admin/SAPI-Pro)

> 🛠️ 推荐开发环境：
>
> - VSCode
> - TypeScript 7+
> - Node.js 20+

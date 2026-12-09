# SAPI-Pro

![Requires](https://img.shields.io/badge/Requires-SAPI%202.13.0%20Beta-red) ![Stable](https://img.shields.io/badge/Stable-2.12.0-green) ![Support](https://img.shields.io/badge/MCBE-1.26.70+-green)

[简体中文](README.md) | [English](README_EN.md)

SAPI-Pro 是面向 Minecraft Bedrock ScriptAPI 的实用库，提供命令系统、表单导航、DDUI 响应式表单、数据存储、跨包通信与国际化。各模块支持按子路径引入，未使用的部分不会进入构建产物。

- [安装](#安装)
- [核心功能](#核心功能)
- [按需引入](#按需引入)
- [版本](#版本)
- [示例行为包](#示例行为包)
- [参考文档](#参考文档)
- [SKILL（AI 辅助开发）](#skillai-辅助开发)
- [支持与贡献](#支持与贡献)

---

## 安装

### 使用 create-mcbe（推荐）

[sapi-pro 模板](https://www.npmjs.com/package/create-mcbe)自带 [BEPack](https://www.npmjs.com/package/@bepack/cli) 构建配置，并会根据 `@minecraft/*` 渠道自动选择对应版本的 sapi-pro。

```bash
npm create mcbe@latest my-addon -- --template sapi-pro --yes --install
cd my-addon
npm run build   # 构建
npm run dev     # 监听并复制到游戏开发目录
npm run pack    # 打包 mcpack / mcaddon
```

> 如需 Beta API，将 `bepack.config.ts` 中 `packs.bp.dependencies` 的 `@minecraft/*` 与 `sapi-pro` 改为 `"beta"`，再执行 `npm run bepack:install`。
> sapi-pro 由 BEPack 打包进 scripts 产物，不写入 `manifest.json`。

### 手动安装

```bash
npm i sapi-pro@beta      # Beta API
npm i sapi-pro@stable    # Stable API
```

```ts
// src/main.ts
import { initSAPIPro, type PackInfo } from "sapi-pro";

const packInfo: PackInfo = {
    name: "行为包名",
    version: "1.0.0",
    author: "作者",
    nameSpace: "sapipro",
    description: "行为包描述",
};

initSAPIPro(packInfo);
```

> 只做表单时可用 `initForm`；只使用单个模块时直接走子路径。详见 [模块与按需引入](./tutorial/modules.md)。

---

## 核心功能

### 命令系统

`registerNative` 注册游戏原生命令，Beta / Stable 都可用；`registerCommand` 注册 `.` 开头的模拟命令，仅 Beta 可用。复杂命令可以用 `Command.fromObject` 创建。

```ts
import { system } from "@minecraft/server";
import { Command, pcommand } from "sapi-pro";

const killCmd = new Command("kill", "自杀", false, (player) => {
    system.run(() => player.kill());
});

pcommand.registerNative(killCmd);
```

完整用法见 [命令系统](./tutorial/command.md)。

### 表单导航

SAPI-Pro 提供统一的表单导航、返回值处理与 `reopen` 等能力，并支持跨包打开表单。

```ts
import type { ModalFormData } from "@minecraft/server-ui";
import { formManager, type SAPIProForm } from "sapi-pro";

const askForm: SAPIProForm<ModalFormData> = {
    builder: () => new ModalFormData().title("测试").textField("1+1=?", ""),
    handler: (res, ctx) => {
        ctx.player.sendMessage(`你输入了：${res.formValues?.[0]}`);
        ctx.reopen();
    },
};

formManager.open(player, askForm);
```

完整用法见 [表单系统](./tutorial/form.md)。

### DDUI 响应式表单

DDUI 是对 `CustomForm` 的响应式封装，页面本身也是 `SAPIProForm`，与传统表单共用同一个表单栈。

```ts
import { DDUI } from "sapi-pro";

const SettingsPage = DDUI.page("设置", (ui) => {
    const volume = ui.number(100);
    const label = ui.computed([volume], () => `当前音量：${volume.getData()}%`);
    ui.label(label).slider("音量", volume, 0, 200);
    ui.closeButton();
});

DDUI.open(player, SettingsPage);
```

完整用法见 [DDUI 响应式表单](./tutorial/ddui.md)。

### 数据存储

提供 `DPDataBase`、`CompactDPDataBase`、`ScoreBoardJSONDataBase` 和 `ScoreBoardDataBase`。

```ts
import { Configdb } from "sapi-pro";

Configdb.set("counter", 1);
Configdb.setJSON("info", { author: "XiaoYangx666" });

const counter = Configdb.get<number>("counter");
const info = Configdb.getJSON<{ author: string }>("info");
```

完整用法见 [数据存储](./tutorial/database.md)。

### 跨包通信

beta 的模拟命令通过主机选举避免重复执行；原生命令与跨包表单不需要选举。需要可靠消息时使用 `sapi-pro/Net`：

```ts
import { initPackNet } from "sapi-pro/Net";

const net = initPackNet();
net.on("topic", (data, ctx) => {
    // 处理消息；ctx.reply(...) 回应 request
});
await net.send(peerId, "topic", payload); // 等待 ack
```

`Net` 是按需子路径，不引入就不会进入产物。完整说明见 [多包通信](./tutorial/packcom.md)。

### 多语言

用对象结构定义语言包，直接配合 `translator` 使用，不需要字符串键。

```ts
import { defineLangTree, translator } from "sapi-pro";

const LangUI = defineLangTree({
    title: {
        zh_CN: "设置",
        en_US: "Settings",
    },
});

const t = translator.createFor(player);
new ModalFormData().title(t("设置", LangUI.title));
```

语言设置表单与 `.lang` 命令位于 `sapi-pro/Translate/UI`。完整用法见 [国际化](./tutorial/i18n.md)。

---

## 按需引入

只使用某个模块时，直接引用对应子路径：

`sapi-pro/Command`、`sapi-pro/Form`、`sapi-pro/DataBase`、`sapi-pro/Event`、`sapi-pro/Translate`、`sapi-pro/Net`。

初始化方式、完整子路径列表与体积数据见 [模块与按需引入](./tutorial/modules.md)。

---

## 版本

当前版本：`0.4.5`。变更记录见 [GitHub Releases](https://github.com/XiaoYangx666/SAPI-Pro/releases)。

## 示例行为包

- [自动整理](https://gitee.com/ykxyx666_admin/sorter-be)
- [MCBE 音乐播放器](https://gitee.com/ykxyx666_admin/music-player-mcbe)
- [简单假人](https://gitee.com/ykxyx666_admin/simple-sp)

## 参考文档

- [SAPI-Pro 参考文档](./tutorial/README.md)
- [BEPack 构建工具](https://github.com/XiaoYangx666/BEPack)

## SKILL（AI 辅助开发）

本项目提供 `sapi-pro-dev` Skill，帮助支持 Skill 机制的 AI 编码助手理解项目结构与开发规范。

Skill 源文件：[skills/sapi-pro-dev/SKILL.md](./skills/sapi-pro-dev/SKILL.md)

## 支持与贡献

欢迎提交修改与反馈。

- 问题反馈：<2408807389@qq.com>
- GitHub：[XiaoYangx666/SAPI-Pro](https://github.com/XiaoYangx666/SAPI-Pro)
- Gitee：[ykxyx666_admin/SAPI-Pro](https://gitee.com/ykxyx666_admin/SAPI-Pro)

推荐开发环境：VSCode、TypeScript 7+、Node.js 20+。

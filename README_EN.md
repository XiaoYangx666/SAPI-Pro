# SAPI-Pro

![Requires](https://img.shields.io/badge/Requires-SAPI%202.13.0%20Beta-red) ![Stable](https://img.shields.io/badge/Stable-2.12.0-green) ![Support](https://img.shields.io/badge/MCBE-1.26.70+-green)

[简体中文](README.md) | [English](README_EN.md)

SAPI-Pro is a practical library for Minecraft Bedrock ScriptAPI. It provides commands, form navigation, DDUI reactive forms, data storage, cross-pack messaging and i18n. Modules can be imported through subpaths, so unused parts stay out of your bundle.

- [Installation](#installation)
- [Core Features](#core-features)
- [On-Demand Imports](#on-demand-imports)
- [Version](#version)
- [Example Behavior Packs](#example-behavior-packs)
- [Docs & Examples](#docs--examples)
- [SKILL (AI-Assisted Development)](#skill-ai-assisted-development)
- [Support & Contribution](#support--contribution)

---

## Installation

### Create with create-mcbe (recommended)

The [sapi-pro template](https://www.npmjs.com/package/create-mcbe) ships with a [BEPack](https://www.npmjs.com/package/@bepack/cli) setup and picks the sapi-pro channel matching your `@minecraft/*` dependencies.

```bash
npm create mcbe@latest my-addon -- --template sapi-pro --yes --install
cd my-addon
npm run build   # build
npm run dev     # watch and copy to the Minecraft development folder
npm run pack    # package .mcpack / .mcaddon
```

> For the Beta API, set `@minecraft/*` and `sapi-pro` in `packs.bp.dependencies` of `bepack.config.ts` to `"beta"`, then run `npm run bepack:install`.
> BEPack bundles sapi-pro into the scripts output; it is not written to `manifest.json`.

### Manual installation

```bash
npm i sapi-pro@beta      # Beta API
npm i sapi-pro@stable    # Stable API
```

```ts
// src/main.ts
import { initSAPIPro, type PackInfo } from "sapi-pro";

const packInfo: PackInfo = {
    name: "Behavior Pack Name",
    version: "1.0.0",
    author: "Author",
    nameSpace: "sapipro",
    description: "Behavior pack description",
};

initSAPIPro(packInfo);
```

> Use `initForm` when you only need forms, or import a subpath when you only need one module. See [Modules and On-Demand Imports](./tutorial/modules.md).

---

## Core Features

### Command System

`registerNative` registers native game commands and works on both Beta and Stable. `registerCommand` registers `.`-prefixed simulated commands and is Beta-only. Use `Command.fromObject` for complex commands.

```ts
import { system } from "@minecraft/server";
import { Command, pcommand } from "sapi-pro";

const killCmd = new Command("kill", "Kill yourself", false, (player) => {
    system.run(() => player.kill());
});

pcommand.registerNative(killCmd);
```

See [Command System](./tutorial/command.md) for details.

### Form Navigation

SAPI-Pro provides unified form navigation, response handling, `reopen`, and cross-pack form opening.

```ts
import type { ModalFormData } from "@minecraft/server-ui";
import { formManager, type SAPIProForm } from "sapi-pro";

const askForm: SAPIProForm<ModalFormData> = {
    builder: () => new ModalFormData().title("Test").textField("1+1=?", ""),
    handler: (res, ctx) => {
        ctx.player.sendMessage(`You entered: ${res.formValues?.[0]}`);
        ctx.reopen();
    },
};

formManager.open(player, askForm);
```

See [Form System](./tutorial/form.md) for details.

### DDUI Reactive Forms

DDUI wraps `CustomForm` with reactive state. A DDUI page is also a `SAPIProForm` and shares the same form stack as traditional forms.

```ts
import { DDUI } from "sapi-pro";

const SettingsPage = DDUI.page("Settings", (ui) => {
    const volume = ui.number(100);
    const label = ui.computed([volume], () => `Volume: ${volume.getData()}%`);
    ui.label(label).slider("Volume", volume, 0, 200);
    ui.closeButton();
});

DDUI.open(player, SettingsPage);
```

See [DDUI Reactive Forms](./tutorial/ddui.md) for details.

### Data Storage

Provides `DPDataBase`, `CompactDPDataBase`, `ScoreBoardJSONDataBase` and `ScoreBoardDataBase`.

```ts
import { Configdb } from "sapi-pro";

Configdb.set("counter", 1);
Configdb.setJSON("info", { author: "XiaoYangx666" });

const counter = Configdb.get<number>("counter");
const info = Configdb.getJSON<{ author: string }>("info");
```

See [Data Storage](./tutorial/database.md) for details.

### Multi-pack Communication

Beta simulated commands use host election to avoid duplicate execution. Native commands and cross-pack forms do not need election. Use `sapi-pro/Net` when messages must be reliable:

```ts
import { initPackNet } from "sapi-pro/Net";

const net = initPackNet();
net.on("topic", (data, ctx) => {
    // Handle the message; ctx.reply(...) answers a request.
});
await net.send(peerId, "topic", payload); // waits for ack
```

`Net` is an opt-in subpath and stays out of the bundle unless imported. See [Multi-pack Communication](./tutorial/packcom.md) for details.

### Multi-language Support

Define language trees as objects and use them directly with `translator`; no string keys are required.

```ts
import { defineLangTree, translator } from "sapi-pro";

const LangUI = defineLangTree({
    title: {
        zh_CN: "设置",
        en_US: "Settings",
    },
});

const t = translator.createFor(player);
new ModalFormData().title(t("Settings", LangUI.title));
```

The language settings form and `.lang` command live in `sapi-pro/Translate/UI`. See [Internationalization](./tutorial/i18n.md) for details.

---

## On-Demand Imports

Import a subpath when you only need one module:

`sapi-pro/Command`, `sapi-pro/Form`, `sapi-pro/DataBase`, `sapi-pro/Event`, `sapi-pro/Translate`, `sapi-pro/Net`.

Initialization options, the full subpath list and bundle sizes are documented in [Modules and On-Demand Imports](./tutorial/modules.md).

---

## Version

Current version: `0.4.5`. See [GitHub Releases](https://github.com/XiaoYangx666/SAPI-Pro/releases) for changes.

## Example Behavior Packs

- [Sorter](https://gitee.com/ykxyx666_admin/sorter-be)
- [MCBE Music Player](https://gitee.com/ykxyx666_admin/music-player-mcbe)
- [Simple Fake Player](https://gitee.com/ykxyx666_admin/simple-sp)

## Docs & Examples

- [SAPI-Pro Documentation](./tutorial/README.md)
- [BEPack Builder](https://github.com/XiaoYangx666/BEPack)

## SKILL (AI-Assisted Development)

This project ships the `sapi-pro-dev` skill to help Skill-aware AI coding assistants understand the project structure and conventions.

Source: [skills/sapi-pro-dev/SKILL.md](./skills/sapi-pro-dev/SKILL.md)

## Support & Contribution

Contributions and feedback are welcome.

- Feedback: <2408807389@qq.com>
- GitHub: [XiaoYangx666/SAPI-Pro](https://github.com/XiaoYangx666/SAPI-Pro)
- Gitee: [ykxyx666_admin/SAPI-Pro](https://gitee.com/ykxyx666_admin/SAPI-Pro)

Recommended environment: VSCode, TypeScript 7+, Node.js 20+.

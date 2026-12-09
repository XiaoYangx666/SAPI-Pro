# SAPI-Pro

![Requires](https://img.shields.io/badge/Requires-SAPI%202.12.0%20Beta-red) ![Support](https://img.shields.io/badge/Support-MCBE%2026.66+-green)

[简体中文](README.md)|[English](README_EN.md)

## Table of Contents

- [Installation](#-installation)
    - [Create with create-mcbe (Recommended)](#method-1-create-with-create-mcbe-recommended)
    - [Manual Installation for Existing Projects](#method-2-manual-installation-for-existing-projects)
- [Core Features](#core-features)
    - [Command System](#command-system)
    - [Form Navigation](#form-navigation)
    - [DDUI Reactive Forms](#ddui-reactive-forms)
    - [Data Storage](#data-storage)
    - [Multi-pack Communication](#multi-pack-communication)
    - [Multi-language Support](#multi-language-support)
- [What's New](#whats-new)
- [Example Behavior Packs](#example-behavior-packs)
- [Reference Documentation](#reference-documentation)
- [SKILL (AI-Assisted Development)](#skill-ai-assisted-development)
- [Support & Contribution](#support--contribution)

---

## 📦 Installation

### Method 1: Create with create-mcbe (Recommended)

To create a new script behavior pack based on SAPI-Pro, use the sapi-pro template from [create-mcbe](https://www.npmjs.com/package/create-mcbe). The template ships with [BEPack](https://www.npmjs.com/package/@bepack/cli) build/pack configuration and a built-in sapi-pro dependency-resolving plugin that automatically picks a sapi-pro version matching your `@minecraft/*` channel.

1. Create the project (defaults to the stable channel)

    ```bash
    npm create mcbe@latest my-addon -- --template sapi-pro --yes --install
    ```

2. Build / develop

    ```bash
    cd my-addon
    npm run build   # build
    npm run dev     # watch + copy to the Minecraft development folder
    npm run pack    # package .mcpack / .mcaddon
    ```

> **Note**
> - For the Beta API: change `@minecraft/server`, `@minecraft/server-ui` and `sapi-pro` in `packs.bp.dependencies` of `bepack.config.ts` to `"beta"`, then run `npm run bepack:install`.
> - sapi-pro is resolved and bundled into the scripts output by BEPack; it is never written to `manifest.json`.
> - Full BEPack documentation is packed into your project's `node_modules/@bepack/cli/` (README.md / reference.md).

### Method 2: Manual Installation for Existing Projects

1.  Install the version matching your Script API channel:

    ```bash
    # Beta API
    npm i sapi-pro@beta

    # Stable API
    npm i sapi-pro@stable
    ```

2.  Initialize the library:

    ```typescript
    //src/main.ts
    import { PackInfo, initSAPIPro } from "sapi-pro";
    const packInfo: PackInfo = {
        name: "Behavior Pack Name", // behavior pack name
        version: "1.0.0", // behavior pack version
        author: "Author", // author
        nameSpace: "sapipro", // namespace
        description: "Behavior pack description", // pack description
    };
    // Initialize the library (commands and external forms)
    initSAPIPro(packInfo);
    ```

> **Opt-in initialization**
>
> `initSAPIPro` is an explicit switch. Without it, the library only exports classes and utilities: it registers no native commands and subscribes to no chat/scriptEvent.
>
> If you only need forms, use `initForm` from `sapi-pro/Form`. It is a separate static entry, so the command system is actually tree-shaken away:
>
> ```typescript
> import { initForm } from "sapi-pro/Form";
> initForm(packInfo); // cross-pack form bridge + deferred worldLoad binding only
> ```
>
> To use a single module, import its subpath directly:
>
> ```typescript
> import { DPDataBase } from "sapi-pro/DataBase";   // storage
> import { ButtonForm } from "sapi-pro/Form";       // forms
> import { translator } from "sapi-pro/Translate";  // i18n
> import { intervalBus } from "sapi-pro/Event";
> ```
>
> Measured with BEPack (0.4.5, beta channel):
>
> | Usage | Bundle size |
> |---|---|
> | `sapi-pro/DataBase` only | ~9 KB |
> | DDUI only (`sapi-pro/Form`) | ~42 KB |
> | DDUI + `initForm` | ~46 KB |
> | common forms + `initForm` | ~27 KB |
> | `sapi-pro/Translate` only | ~10 KB |
> | full `initSAPIPro` | ~99 KB (stable ~78 KB) |

---

## Core Features

### Command System

The command system supports simulated commands and native Minecraft commands. `registerCommand` registers simulated commands starting with `.`, and is **available only on the Beta channel**. `registerNative` registers native in-game commands starting with `/`, and works on both Beta and Stable channels. Use `registerNative` on Stable.

Commands can be created using the `Command` constructor or `Command.fromObject`. The latter is recommended for more complex commands.

Below are two simple command registration examples. You can also create more complex commands—please refer to [Command Registration](./tutorial/command.md).

#### Command Examples

```typescript
import { Player, system } from "@minecraft/server";
import { Command, pcommand } from "sapi-pro";

const ExampleCmd = new Command("test", "Command test", false, (player, param) => {
    player.sendMessage("SAPI-Pro, ready!");
});
const killCmd = Command.fromObject({
    name: "kill", // command name
    explain: "Self-termination", // command description
    handler(player, param) {
        // command handler function
        system.run(() => {
            player.kill(); // read-only mode, requires system.run
        });
    },
});
// Register a simulated command (Beta only)
pcommand.registerCommand(ExampleCmd);
// Register a native command (works on Beta / Stable)
pcommand.registerNative(killCmd);
```

#### Performance

Testing shows 10,000 commands are parsed in 1100ms, averaging 9 commands/ms. 300+ commands can be parsed in 1 tick, which is more than sufficient.

---

### Form Navigation

With SAPI-Pro, you can easily create forms and navigate between them.

Below is a simple example of a form that repeatedly prompts the user for input. Forms have many more features—check [Form System](./tutorial/form.md#form-system) for details.

For state-driven pages with a form stack, see [DDUI Reactive Forms](#ddui-reactive-forms) below.

#### Form Example

```typescript
// Register form
const testForm: SAPIProForm<ModalFormData> = {
    builder: (player, args) => {
        const form = new ModalFormData().title("Test Form").textField("1+1=?", "114514");
        args.ans = 2;
        return form;
    },
    handler: (res: ModalFormResponse, ctx) => {
        if (res.formValues) {
            if (parseInt(res.formValues[0] as string) == ctx.args.ans) {
                ctx.player.sendMessage("666 Correct!");
                return;
            }
        }
        ctx.player.sendMessage("Noob, practice more.");
        ctx.reopen();
    },
};
// Register a native command to open the form (works on Beta / Stable)
pcommand.registerNative(
    new Command("formtest", "Form test", false, (player) => {
        formManager.open(player, testForm, {}, 10);
    })
);
```

---

### DDUI Reactive Forms

DDUI is a reactive wrapper around the native `CustomForm`. A page created with `DDUI.page()` is also a `SAPIProForm`, so it shares the same form stack as traditional forms; when a page closes, the subscriptions, timers and external signals registered in it are released automatically.

```typescript
import { DDUI } from "sapi-pro";

const SettingsPage = DDUI.page<{ save: (volume: number) => void }>(
    "Settings",
    (ui, args) => {
        const volume = ui.number(100);
        const label = ui.computed([volume], () => `Volume: ${volume.getData()}%`);

        ui.onChange(volume, (value) => args.save(value));
        ui.label(label).slider("Volume", volume, 0, 200, { step: 1 });
        ui.closeButton();
    }
);

const saveVolume = (volume: number) => {
    // persist the volume
};

// player comes from a command or event callback
DDUI.open(player, SettingsPage, { save: saveVolume });
```

Navigate with `ui.push` / `ui.back` / `ui.replace` / `ui.reopen` / `ui.reset` / `ui.close`; there is no need for "close + delay + reopen". See [DDUI reactive forms](tutorial/ddui.md) for the full API.

---

### Data Storage

See the [database tutorial](tutorial/database.md) for usage.

For data storage, SAPI-Pro provides `DPDataBase`, `CompactDPDataBase`, `ScoreBoardJSONDataBase`, and `ScoreBoardDataBase`. `CompactDPDataBase` targets large sets of records with a fixed schema and uses positional encoding to avoid repeating JSON field names; Dynamic Property storage still supports automatic segmentation for large strings.

#### Dynamic Storage Example

```typescript
import { Configdb } from "sapi-pro";
// Store a numeric value (also supports string, Vector3, boolean)
Configdb.set("test", 1);
// Store an object
Configdb.setJSON("info", { author: "XiaoYangx666", version: 0.1 });
// Retrieve stored data
const testValue = Configdb.get("test") as number;
const info = Configdb.getJSON("info") as any;
// Display
world.sendMessage(testValue.toString());
world.sendMessage(info.author);
```

> Output
> 1
> XiaoYangx666

---

### Multi-pack Communication

Host election exists only for **beta-channel simulated chat commands**. Chat input is global, so multiple packs listening to `.command` would execute it multiple times; beta elects one host pack to receive simulated commands and the other packs sync their commands to it.

- **The stable channel has no simulated commands**, so it takes no part in election and does not pull in `exchangedb` / `ScriptCom`.
- Native commands do not need election: each pack registers its own `namespace:command`.
- Cross-pack forms via `formManager.openExternal` use `scriptEvent` and work on both channels regardless of election.
- `exchangedb` is still exported as a public ScoreBoardJSONDataBase instance, but the library only uses it internally for beta command sync.

#### Reliable Cross-pack Messaging (PackNet)

`scriptEvent` is best-effort only: messages have a length limit, there is no sender identity, and there is no ack. `PackNet` adds a network-like protocol on top:

- **Fragmentation**: `JSON -> UTF-8 -> base64`, split at 1800 characters to stay clear of selector substitution and the byte limit;
- **Compact frames**: a custom text frame `D|from|to|sid|seq|idx|cnt|hash|chash|data` instead of JSON, with short handles (12 hex) and base36 numbers; about 60 characters of fixed overhead per frame;
- **Separator safety**: the payload is base64, so `|` and `,` never appear inside it; handles, sessions and hashes are hex, sequence numbers are base36, and nack lists only contain base36;
- **Validation**: CRC32 per chunk plus a CRC32 over the whole message;
- **Reliable delivery**: ack / nack (missing-chunk bitmap) / timeout retransmission / deduplication, with at-least-once semantics;
- **Sessions**: hello heartbeat plus an online pack table, independent of load order;
- **Multiplexing**: topic subscriptions plus request/reply.

It does not use world dynamic properties: dynamic properties are isolated per behavior-pack header UUID and cannot be shared across packs.

`Net` is an **opt-in subpath**: the root entry does not export it, so packs that never `import "sapi-pro/Net"` do not include it in their bundle. Importing the module has no side effects (no subscriptions, timers or messages); only calling `initPackNet()` activates it.

```ts
import { initPackNet } from "sapi-pro/Net";

const net = initPackNet(); // uses the uuid / name / version registered by initSAPIPro

net.on("music/manifest", (data, ctx) => {
    // handle the extension manifest; ctx.reply answers request/reply
});

const result = await net.send(peerId, "music/manifest", manifest); // waits for ack
net.broadcast("music/hello", { role: "extension" });                // best-effort
const answer = await net.request(peerId, "music/query", { album: "jay:jay-2000" });
```

`initPackNet` is an explicit switch: without it you only get the class, with no scriptEvent subscription and no timers. Channel, chunk size, retry count and other options can be overridden. Broadcast is best-effort; use `send` / `request` when delivery must be confirmed. The uuid must be stable across restarts: register the pack via `initSAPIPro` / `initForm` first, or pass `id` to `initPackNet` explicitly; otherwise the default random uuid is used.

Any installed pack can send messages, and `from` is a self-reported uuid - the protocol does not sign anything. Treat messages as untrusted input and validate their schema in your business layer.

---

### Multi-language Support

sapi-pro supports multiple languages. Instead of using traditional string keys for translation, language packs are defined using an object structure and used directly with a translation function:

```ts
import { defineLangTree, translator } from "sapi-pro";
// Define language text object
export const LangUI = defineLangTree({
    title: {
        zh_CN: "设置",
        en_US: "Settings",
        ja_JP: "設定",
    },
});

// Use translation in code
const t = translator.createFor(player);
const form = new ModalFormData().title(t("设置", LangUI.title));
```

The translation core does not depend on the form or command systems:

```ts
import { defineLangTree, translator } from "sapi-pro/Translate";
```

The built-in language settings form and `.lang` command are optional adapters at `sapi-pro/Translate/UI` (the root entry still exports `LangSettingForm` / `langCmd`):

```ts
import { LangSettingForm, langCmd } from "sapi-pro/Translate/UI";
```

> **Migration note (0.4.5)**: `sapi-pro/Translate` now exports the i18n core only. If you imported `LangSettingForm` / `langCmd` from that subpath, switch to `sapi-pro/Translate/UI` or the root entry; root imports keep working.

The form system does not depend on the translation engine either: `sapi-pro/Form` can be imported on its own. Without the translation module, `LangText` falls back to `zh_CN` (or the first available language). To enable per-player translation, explicitly install the resolver once:

```ts
import { installLangTextResolver } from "sapi-pro/Translate";
installLangTextResolver();
```

`initSAPIPro()` no longer wires translation implicitly, so packages that do not use i18n do not pull in the translator or its scoreboard storage.

---

## What's New

### v0.4.4

- Added DDUI reactive forms: built on the native `CustomForm` and Observable, with page-level resource ownership, `computed` / `watch` derived state, and a form stack (`push` / `back` / `replace` / `reopen` / `reset` / `close`) shared with form navigation.
- Fixed form navigation during async display: stale callbacks no longer mutate the current navigation, a player close is treated as back when a parent page exists, and a closed page releases its form-stack references.
- Upgraded `@minecraft/server` and `@minecraft/server-ui` to 2.12.0 Beta / 2.4.0 Beta (stable channel: 2.11.0 / 2.3.0).

## Example Behavior Packs

[Auto Sorter](https://gitee.com/ykxyx666_admin/sorter-be)

[MCBE Music Player](https://gitee.com/ykxyx666_admin/music-player-mcbe)

[Simple SimulatedPlayer](https://gitee.com/ykxyx666_admin/simple-sp)

## Reference Documentation

[SAPI-Pro Reference Documentation](./tutorial/README.md)

[BEPack Build Tool](https://github.com/XiaoYangx666/BEPack)

## SKILL (AI-Assisted Development)

This project provides a `sapi-pro-dev` Skill for AI coding assistants that support the Skill mechanism (e.g., Claude Code), helping AI understand SAPI-Pro's project structure and development conventions.

Skill source: [skills/sapi-pro-dev/SKILL.md](./skills/sapi-pro-dev/SKILL.md)

## Support & Contribution

Contributions and feedback are welcome!

Issue feedback: <2408807389@qq.com>

GitHub Repository: [https://github.com/XiaoYangx666/SAPI-Pro](https://github.com/XiaoYangx666/SAPI-Pro)

Gitee Repository: [gitee.com/ykxyx666_admin/SAPI-Pro](https://gitee.com/ykxyx666_admin/SAPI-Pro)

> 🛠️ Recommended Development Environment:
>
> - VSCode
> - TypeScript 7+
> - Node.js 20+

# 模块与按需引入

SAPI-Pro 的所有入口都是按需的。**不调用初始化函数时，库只提供类与工具函数**：不注册原生命令、不订阅聊天/scriptEvent、不启动周期任务。

## 初始化方式

### `initSAPIPro(packInfo)`

完整初始化：命令系统、跨包表单、延迟绑定；beta 渠道还会参与多包选举。

```ts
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

### `initForm(packInfo)`

只初始化表单相关能力。`sapi-pro/Form` 是独立的静态入口，不引用命令系统，构建时会真正裁掉命令相关代码，适合只做 UI 的行为包。

```ts
import { initForm } from "sapi-pro/Form";

initForm(packInfo);
```

### `initPackNet()`

跨包可靠通信是单独的显式开关，详见 [多包通信](./packcom.md#可靠通信packnet两个渠道)。

## 子路径列表

| 子路径 | 内容 |
|---|---|
| `sapi-pro` | 根入口，完整 API（按需初始化） |
| `sapi-pro/Command` | 命令系统与 `pcommand` |
| `sapi-pro/Form` | 表单导航、常用表单、DDUI、`initForm` |
| `sapi-pro/DataBase` | `DPDataBase` / `CompactDPDataBase` / 计分板存储 |
| `sapi-pro/Deferred` | 世界加载后求值的延迟对象 |
| `sapi-pro/Event` | 事件总线与周期事件 |
| `sapi-pro/Translate` | 国际化核心（`translator` / `defineLangTree`） |
| `sapi-pro/Translate/UI` | 语言设置表单与 `.lang` 命令 |
| `sapi-pro/Net` | PackNet 跨包可靠通信 |
| `sapi-pro/func` | `cmd`、`LibMessage` 等工具函数 |
| `sapi-pro/constants` | 维度等常量 |
| `sapi-pro/utils` | 随机数、向量、区块、日志等工具 |

根入口不导出 `Net`，只有显式 `import "sapi-pro/Net"` 时才会把它打进产物。

## 按需引入的体积

以下为 0.4.5 使用 BEPack 打包 beta 渠道的实测值，仅用于估算：

| 用法 | 产物大小 |
|---|---|
| 只引 `sapi-pro/DataBase` | ~9 KB |
| 只引 `sapi-pro/Translate` | ~10 KB |
| 传统表单 + `initForm` | ~27 KB |
| 只引 DDUI（`sapi-pro/Form`） | ~42 KB |
| DDUI + `initForm` | ~46 KB |
| `initSAPIPro` 全量 | ~99 KB（stable ~78 KB） |

实际体积会随版本和打包器变化，以构建结果为准。

## 渠道差异

- **beta**：支持模拟命令（`.` 前缀）和原生命令，参与多包选举。
- **stable**：只支持原生命令 `registerNative`，不参与多包选举，构建产物不包含模拟命令与 chatBus。

## 0.4.5 迁移提示

- `sapi-pro/Translate` 现在只导出 i18n 核心。语言设置表单与 `.lang` 命令改从 `sapi-pro/Translate/UI` 导入；根入口仍保持兼容导出。
- 表单系统不再隐式接入翻译。只引 `sapi-pro/Form` 且需要按玩家语言翻译时，显式调用一次：

```ts
import { installLangTextResolver } from "sapi-pro/Translate";

installLangTextResolver();
```

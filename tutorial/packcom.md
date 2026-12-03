# 多包通信

多包通信现在只保留两块：**beta 的模拟命令选举**，以及**两个渠道都可用的跨包表单**。

## 模拟命令与主机选举（仅 beta）

聊天输入是全局的，没有命名空间。如果多个包同时监听 `.命令`，同一条消息会被重复执行，所以 beta 渠道会：

1. 各包在 `worldLoad` 后把自己的信息写入 `exchangedb.packs`；
2. 按 `version` 选出一个主行为包（Host）；
3. 非主机把自己的模拟命令写入 `exchangedb.cmd`；
4. 主机读取并合并这些命令，统一接收聊天命令。

因此 beta 的 `.help` 只会输出一份，不会每个包各输出一次。

stable 渠道没有模拟命令解析器，`initSAPIPro` 不会初始化选举，构建时也会把 `ScriptCom` / `exchangedb` / `Command/multiPack` 整体裁掉。

> 包列表相关的 `.sysinfo` / `.syspacks` 命令与表单已移除。

## 表单通信（两个渠道）

跨包 UI 调用使用：

- [formManager.openExternal](../skills/sapi-pro-dev/reference/packcom.md)

底层通过 `scriptEvent` 分发，和主机选举无关：

```ts
system.sendScriptEvent("form:open", data);
```

目标包在 `initForm` / `initSAPIPro` 时绑定 `form:open` 监听，校验 `nameSpace` 后打开对应表单。

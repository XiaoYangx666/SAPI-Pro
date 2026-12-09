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

## 可靠通信（PackNet，两个渠道）

`scriptEvent` 只有尽力送达，没有 ack、发送者身份与长度保障。`sapi-pro/Net` 在它上面提供分片、CRC 校验、ack/nack 重传、去重、心跳与 topic 多路复用：

```ts
import { initPackNet } from "sapi-pro/Net";

const net = initPackNet(); // 默认取 LibConfig.packInfo 的 uuid / 名称 / 版本
net.on("music/manifest", (data, ctx) => {
    // ctx.reply(...) 用于回应 request
});
await net.send(peerId, "music/manifest", manifest); // 等 ack
net.broadcast("music/hello", { role: "extension" }); // best-effort
```

`initPackNet()` 是显式开关：只导入模块不会订阅 scriptevent、不会建立定时器。`uuid` 必须稳定，正式包里应先 `initSAPIPro` / `initForm` 注册包信息，或给 `initPackNet({ id })` 显式传入；未注册时会退回默认随机 uuid。协议不做签名，`from` 是对方自报的 uuid，业务层必须校验载荷。

完整选项与行为见 [PackNet 参考](../skills/sapi-pro-dev/reference/packcom.md)。

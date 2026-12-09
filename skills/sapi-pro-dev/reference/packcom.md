## 多包通信

多包通信现在只保留两块：**beta 的模拟命令选举**，以及**两个渠道都可用的跨包表单**。

### 模拟命令选举（仅 beta）

聊天输入是全局的，多个包同时监听 `.命令` 会重复执行，所以 beta 会：

1. 各包在 worldLoad 后把信息写入 `exchangedb.packs`；
2. 按 `version` 选出主行为包（Host）；
3. 非主机把模拟命令写入 `exchangedb.cmd`；
4. 主机合并命令，统一接收聊天命令，保证 `.help` 只输出一份。

stable 渠道没有模拟命令，`initSAPIPro` 不做选举，产物里也不包含 `ScriptCom` / `exchangedb` / `Command/multiPack`。

包列表相关的 `.sysinfo` / `.syspacks` 已移除。

### 表单通信

使用 `formManager.openExternal` 跨包打开表单，底层是 `scriptEvent`，与选举无关：

```ts
system.sendScriptEvent("form:open", data);
```

目标包在 `initForm` / `initSAPIPro` 时绑定 `form:open` 监听，校验 `nameSpace` 后打开表单。

### PackNet 可靠通信（`sapi-pro/Net`）

`scriptEvent` 没有 ack、没有发送者身份、单条消息有长度上限。PackNet 在它上面提供：

- 分片：`JSON -> UTF-8 -> base64`，默认每片 1800 字符；
- 紧凑帧：自定义文本帧 `D|from|to|sid|seq|idx|cnt|hash|chash|data`，短句柄 + base36，固定开销约 60 字符；
- 分隔符安全：载荷是 base64，`|` 和 `,` 不会出现在载荷里；句柄/会话/哈希是 hex，序号是 base36，nack 的逗号列表也只放 base36；
- 校验：分片 CRC32 + 整条消息 CRC32；
- 可靠：ack / nack（缺失位图）/ 超时重传 / 去重，at-least-once；
- 会话：hello 心跳、在线包表，加载顺序无关；
- 多路复用：`on(topic)`、`send`、`broadcast`、`request`。

```ts
import { initPackNet } from "sapi-pro/Net";

const net = initPackNet(); // 取 LibConfig.packInfo 的 uuid/name/version
net.on("topic", (data, ctx) => {
    // ctx.from / ctx.seq / ctx.reply
});
await net.send(peerId, "topic", payload);       // 等 ack
net.broadcast("hello", { role: "extension" });  // best-effort
const reply = await net.request(peerId, "query", payload);
```

要点：

- **不要用世界 DP 做跨包数据面**：动态属性按行为包 header UUID 隔离。
- `initPackNet` 是显式开关；根入口不导出 `Net`，没有 `import "sapi-pro/Net"` 的包不会把它打进产物；导入模块本身也不订阅 scriptevent、不建立定时器。
- `from` 是对方自报的 uuid，协议不做签名；业务层必须校验 payload。
- 需要确认送达用 `send` / `request`，广播只用于发现和通知。
- 选项：`channel`（默认 `sapinet`）、`chunkSize`、`framesPerTick`、`ackTimeoutTicks`、`maxAttempts`、`helloIntervalTicks`、`peerTimeoutTicks`、`maxPayloadBytes`（发送和接收都按它封顶）。
- 测试时可注入 `transport` 和 `runtime`（见 `core/test/net/`），不需要真实游戏刻。

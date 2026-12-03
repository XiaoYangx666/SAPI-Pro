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

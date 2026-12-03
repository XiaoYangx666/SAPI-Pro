import { system } from "@minecraft/server";
import { pcommand } from "../Command/main";
import { regClientCommand, regToHost } from "../Command/multiPack";
import { LibConfig, PackInfo } from "../Config";
import { exchangedb } from "../DataBase/instances";
import { LibErrorMes, LibMessage } from "../func";

export async function initCom() {
    const uuid = LibConfig.packInfo.uuid;
    if (!uuid) {
        LibErrorMes("包加载失败,无uuid");
        return;
    }
    //重置脚本信息和命令注册
    exchangedb.edit<exchangedbData>((data) => {
        const packs = data.packs as object;
        if (packs == undefined || Object.keys(packs).length != 0) {
            data.packs = {};
            data.cmd = {};
            data.Host = undefined;
            return true;
        }
        return false;
    });
    await system.waitTicks(5);
    //设定自己信息
    LibConfig.isHost = false;

    exchangedb.edit<exchangedbData>((data) => {
        const packs = data.packs!;
        const info = {
            isBeta: LibConfig.isBeta,
            version: LibConfig.version,
            info: LibConfig.packInfo,
        };
        packs[uuid] = info;
    });

    const pack = LibConfig.packInfo;
    LibMessage(
        `已加载模块${pack.name},lib版本:${LibConfig.versionString}-${LibConfig.isBeta ? "beta" : "stable"}`
    );
    //欢迎信息
    if (LibConfig.packInfo.greeting) {
        LibMessage(`${pack.greeting}`);
    }

    // 多包选举与命令同步仅 beta 渠道存在。
    // 用编译期 __BETA__ 而不是运行时 isBeta，stable 构建才能把这段（以及只在这里用到的
    // Command/multiPack → exchangedb）整体死代码消除。
    if (!__BETA__) return;
    await system.waitTicks(5);
    await electHost();
    if (!LibConfig.isHost) {
        //非主机向主机注册命令
        regToHost(pcommand.commands);
    } else {
        await system.waitTicks(5);
        //主机接受其他包的模拟命令注册
        regClientCommand(pcommand.commands);
    }
}

async function electHost() {
    const packs = exchangedb.get<exchangedbData["packs"]>("packs");
    if (!packs) return;
    //寻找最大版本
    const max = Object.values(packs).reduce(
        (acc, t) => (t.isBeta ? Math.max(acc, t.version) : acc),
        LibConfig.version
    );
    //若自身是最大，则尝试设置
    if (LibConfig.version >= max) {
        exchangedb.edit<exchangedbData>((data) => {
            if (data.Host != undefined) return false; //已有主模块则不修改
            //否则设置自己为主模块
            data.Host = LibConfig.packInfo.uuid!;
            LibConfig.isHost = true;
            LibMessage(`主模块:${LibConfig.packInfo.name},已发现模块:${Object.keys(packs).length}`);
        });
    }
}

export interface packComInfo {
    version: number;
    isBeta: boolean;
    info: PackInfo;
}

export interface exchangedbData {
    packs?: Record<string, packComInfo>;
    cmd?: any;
    Host?: any;
}

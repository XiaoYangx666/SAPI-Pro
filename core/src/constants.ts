import { Dimension, world } from "@minecraft/server";
import { DimensionIds } from "./utils/vanila-data";

//维度常量
type Dimensions = {
    [K in keyof typeof DimensionIds]: Dimension;
};
/**
 * 维度访问器。
 *
 * 用 getter 按需取维度，不在导入阶段注册 worldLoad 延迟对象——
 * 只导入库但不使用维度的包不应该因此多一条事件监听。
 * 世界加载前访问会由游戏 API 抛错（与之前的延迟对象行为一致）。
 */
export const Dimensions = {
    get Overworld(): Dimension {
        return world.getDimension(DimensionIds.Overworld);
    },
    get Nether(): Dimension {
        return world.getDimension(DimensionIds.Nether);
    },
    get End(): Dimension {
        return world.getDimension(DimensionIds.End);
    },
} as Dimensions;

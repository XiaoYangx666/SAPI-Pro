import { world } from "@minecraft/server";

type Binder = () => void | Promise<void>;

class DeferredRegistry {
    private binders: Binder[] = [];
    private bound = false;
    /**是否已登记 worldLoad 自动绑定 */
    private listening = false;

    register(binder: Binder) {
        this.binders.push(binder);
        // 延迟对象是纯工具，不依赖 initSAPIPro：首次登记时自行等 worldLoad 绑定。
        // 已经加载过世界后再登记属于异常用法（根上下文注册发生在加载前），这里不再补救。
        if (!this.listening) {
            this.listening = true;
            world.afterEvents.worldLoad.subscribe(() => {
                void this.bindAll();
            });
        }
    }

    /** 统一绑定 */
    async bindAll() {
        if (this.bound) return; // 防止重复绑定
        this.bound = true;

        for (const binder of this.binders) {
            await binder();
        }

        this.binders.length = 0; // 可选：释放引用
    }

    /** 状态查询 */
    isBound() {
        return this.bound;
    }
}

export const gameDeferredRegistry = new DeferredRegistry();

import { afterEach, describe, expect, it, vi } from "vitest";

// PackNet 的默认运行时/传输层会引用 @minecraft/server；测试里注入假实现，
// 但模块导入仍需一个可解析的 mock。
vi.mock("@minecraft/server", () => ({
    system: {
        currentTick: 0,
        runInterval: vi.fn(() => 0),
        clearRun: vi.fn(),
        sendScriptEvent: vi.fn(),
        afterEvents: {
            scriptEventReceive: {
                subscribe: vi.fn(),
                unsubscribe: vi.fn(),
            },
        },
    },
    world: {
        getDimension: vi.fn(() => ({ runCommand: vi.fn(() => ({ successCount: 1 })) })),
    },
}));

import { PackNet, type NetRuntime } from "../../src/Net/PackNet";
import type { FrameTransport } from "../../src/Net/transport";
import { decodeFrame, encodeFrame } from "../../src/Net/protocol";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

/** 手动推进的游戏刻，避免测试依赖真实定时器。 */
class FakeClock implements NetRuntime {
    tick = 0;
    private nextId = 1;
    private readonly timers = new Map<number, { every: number; callback: () => void; next: number }>();

    now(): number {
        return this.tick;
    }

    runInterval(callback: () => void, ticks: number): number {
        const id = this.nextId++;
        const every = Math.max(1, ticks);
        this.timers.set(id, { every, callback, next: this.tick + every });
        return id;
    }

    clearRun(id: number): void {
        this.timers.delete(id);
    }

    advance(ticks = 1): void {
        for (let i = 0; i < ticks; i++) {
            this.tick++;
            for (const [id, timer] of [...this.timers.entries()]) {
                if (!this.timers.has(id) || this.tick < timer.next) continue;
                timer.next = this.tick + timer.every;
                timer.callback();
            }
        }
    }
}

/** 把多个 PackNet 连到一个内存总线上。 */
class Hub {
    readonly members = new Map<string, FakeTransport>();
    private queue: { from: string; text: string }[] = [];

    transport(id: string): FakeTransport {
        const transport = new FakeTransport(this, id);
        this.members.set(id, transport);
        return transport;
    }

    enqueue(from: string, text: string): void {
        this.queue.push({ from, text });
    }

    /** 投递当前队列。drop 返回 true 的帧会被丢弃；transform 可改写帧内容。 */
    flush(
        drop?: (from: string, text: string) => boolean,
        transform?: (from: string, text: string) => string
    ): void {
        const batch = this.queue.splice(0);
        for (const item of batch) {
            if (drop?.(item.from, item.text)) continue;
            const text = transform?.(item.from, item.text) ?? item.text;
            for (const [id, transport] of this.members) {
                if (id === item.from) continue;
                transport.receive(text);
            }
        }
    }

    sentBy(id: string): string[] {
        return this.members.get(id)?.sent ?? [];
    }
}

class FakeTransport implements FrameTransport {
    readonly sent: string[] = [];
    private handler?: (text: string) => void;

    constructor(
        private readonly hub: Hub,
        private readonly owner: string
    ) {}

    send(text: string): boolean {
        this.sent.push(text);
        this.hub.enqueue(this.owner, text);
        return true;
    }

    subscribe(handler: (text: string) => void): () => void {
        this.handler = handler;
        return () => {
            this.handler = undefined;
        };
    }

    receive(text: string): void {
        this.handler?.(text);
    }
}

const started: PackNet[] = [];

function createNet(id: string, hub: Hub, clock: FakeClock, overrides: Record<string, unknown> = {}): PackNet {
    const net = new PackNet({
        id,
        name: id,
        version: "1.0.0",
        channel: "sapinet",
        transport: hub.transport(id),
        runtime: clock,
        framesPerTick: 64,
        ackTimeoutTicks: 10,
        maxAttempts: 3,
        helloIntervalTicks: 1000,
        peerTimeoutTicks: 2000,
        requestTimeoutTicks: 50,
        ...overrides,
    });
    started.push(net);
    return net;
}

/** 完成 hello 往返。 */
function handshake(a: PackNet, b: PackNet, hub: Hub, clock: FakeClock): void {
    a.start();
    b.start();
    hub.flush();
    hub.flush();
    clock.advance(1);
    hub.flush();
}

afterEach(() => {
    for (const net of started.splice(0)) net.stop();
});

describe("PackNet 会话与发现", () => {
    it("hello 后发现彼此并维护在线表", () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock);

        const joined: string[] = [];
        a.onPeerJoin((peer) => joined.push(peer.id));

        handshake(a, b, hub, clock);

        expect(a.peers().map((peer) => peer.id)).toContain(B);
        expect(b.peers().map((peer) => peer.id)).toContain(A);
        expect(a.onlinePeers()).toHaveLength(1);
        expect(joined).toContain(B);
    });

    it("超过 peerTimeout 标记离线", () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock, { helloIntervalTicks: 50, peerTimeoutTicks: 100 });
        const b = createNet(B, hub, clock, { helloIntervalTicks: 50, peerTimeoutTicks: 100 });

        handshake(a, b, hub, clock);
        expect(a.onlinePeers()).toHaveLength(1);

        // b 停止广播；a 的心跳推进到超时之后
        b.stop();
        clock.advance(200);
        hub.flush();

        expect(a.peers().find((peer) => peer.id === B)?.online).toBe(false);
    });
});

describe("PackNet 可靠传输", () => {
    it("发送超过单帧大小的消息并收到 ack", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock);
        handshake(a, b, hub, clock);

        const payload = "周杰伦-星晴-".repeat(500);
        const received = new Promise<unknown>((resolve) => {
            b.on("music/track", (data) => resolve(data));
        });

        const resultPromise = a.send(B, "music/track", payload);
        clock.advance(1);
        hub.flush();
        hub.flush();

        await expect(resultPromise).resolves.toMatchObject({ ok: true });
        await expect(received).resolves.toBe(payload);
    });

    it("载荷里的 | 和 , 不影响传输", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock);
        handshake(a, b, hub, clock);

        const payload = { text: "a|b,c", list: [1, 2, 3], nested: { sep: "|,|," } };
        const received = new Promise<unknown>((resolve) => {
            b.on("delims", (data) => resolve(data));
        });

        const resultPromise = a.send(B, "delims", payload);
        clock.advance(1);
        hub.flush();
        hub.flush();

        await expect(resultPromise).resolves.toMatchObject({ ok: true });
        await expect(received).resolves.toEqual(payload);
    });

    it("丢片后由发送方超时重发", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock);
        handshake(a, b, hub, clock);

        const payload = "abcdefghij".repeat(400);
        const received = new Promise<unknown>((resolve) => {
            b.on("lossy", (data) => resolve(data));
        });

        let dropped = false;
        const dropFirstChunk = (_from: string, text: string) => {
            const frame = decodeFrame(text);
            if (frame?.t === "D" && frame.i === 1 && !dropped) {
                dropped = true;
                return true;
            }
            return false;
        };

        const resultPromise = a.send(B, "lossy", payload);
        clock.advance(1);
        hub.flush(dropFirstChunk);
        expect(dropped).toBe(true);

        // 超过 ackTimeout，发送方重发全部分片
        clock.advance(11);
        hub.flush();
        hub.flush();

        await expect(resultPromise).resolves.toMatchObject({ ok: true });
        await expect(received).resolves.toBe(payload);
        expect(a.statsSnapshot().retries).toBeGreaterThan(0);
    });

    it("坏片触发 nack，只补发缺失分片", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock);
        handshake(a, b, hub, clock);

        const payload = "0123456789".repeat(500);
        const received = new Promise<unknown>((resolve) => {
            b.on("corrupt", (data) => resolve(data));
        });

        let corrupted = false;
        const corruptChunk = (from: string, text: string) => {
            const frame = decodeFrame(text);
            if (from === A && frame?.t === "D" && frame.i === 1 && !corrupted) {
                corrupted = true;
                return encodeFrame({ ...frame, d: `${frame.d}A` });
            }
            return text;
        };

        const resultPromise = a.send(B, "corrupt", payload);
        clock.advance(1);
        hub.flush(undefined, corruptChunk);
        expect(corrupted).toBe(true);

        // b 立即回 nack → a 只重发第 1 片
        hub.flush();
        clock.advance(1);
        hub.flush();
        hub.flush();

        await expect(resultPromise).resolves.toMatchObject({ ok: true });
        await expect(received).resolves.toBe(payload);
    });

    it("对方不 ack 时超时失败", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock, { ackTimeoutTicks: 5, maxAttempts: 2 });
        a.start();

        const result = a.send(B, "nobody", "hello");
        clock.advance(1);
        hub.flush();
        clock.advance(10);
        hub.flush();

        await expect(result).resolves.toMatchObject({ ok: false, error: "timeout" });
    });

    it("对重复分片只投递一次", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock);
        handshake(a, b, hub, clock);

        let count = 0;
        b.on("once", () => count++);

        const resultPromise = a.send(B, "once", "hello");
        clock.advance(1);
        hub.flush();
        hub.flush();
        await resultPromise;

        expect(count).toBe(1);

        const dataFrame = hub.sentBy(A).find((text) => decodeFrame(text)?.t === "D");
        expect(dataFrame).toBeDefined();
        // 再投递一次同一帧：应命中去重缓存，不重复调用业务
        (b as unknown as { receive(text: string): void }).receive(dataFrame!);
        expect(count).toBe(1);
    });

    it("接收侧按 maxPayloadBytes 丢弃超大消息", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock, {
            maxPayloadBytes: 64 * 1024,
            ackTimeoutTicks: 5,
            maxAttempts: 2,
        });
        const b = createNet(B, hub, clock, { maxPayloadBytes: 1024 });
        handshake(a, b, hub, clock);

        let received = false;
        b.on("too-big", () => {
            received = true;
        });

        const resultPromise = a.send(B, "too-big", "x".repeat(3000));
        clock.advance(1);
        hub.flush();
        hub.flush();
        clock.advance(20);
        hub.flush();

        await expect(resultPromise).resolves.toMatchObject({ ok: false, error: "timeout" });
        expect(received).toBe(false);
        expect(b.statsSnapshot().invalidFrames).toBeGreaterThan(0);
    });

    it("心跳会清理过期的去重缓存", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock, { helloIntervalTicks: 100, deliveredTtlTicks: 100 });
        handshake(a, b, hub, clock);

        b.on("tick", () => undefined);
        const resultPromise = a.send(B, "tick", "hello");
        clock.advance(1);
        hub.flush();
        hub.flush();
        await resultPromise;

        const delivered = (b as unknown as { delivered: Map<string, number> }).delivered;
        expect(delivered.size).toBeGreaterThan(0);

        // 只收不发的包不会再触发 pump，必须靠心跳清理
        clock.advance(300);
        expect(delivered.size).toBe(0);
    });
});

describe("PackNet 请求/回复", () => {
    it("request 等待对方 reply", async () => {
        const clock = new FakeClock();
        const hub = new Hub();
        const a = createNet(A, hub, clock);
        const b = createNet(B, hub, clock);
        handshake(a, b, hub, clock);

        b.on("sum", (data, context) => {
            const values = data as number[];
            context.reply(values.reduce((total, value) => total + value, 0));
        });

        const request = a.request(B, "sum", [1, 2, 3, 4]);
        clock.advance(1);
        hub.flush();
        clock.advance(1);
        hub.flush();

        await expect(request).resolves.toBe(10);
    });
});

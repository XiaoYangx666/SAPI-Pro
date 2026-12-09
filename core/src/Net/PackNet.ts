/**
 * PackNet：行为包之间的可靠消息通道。
 *
 * 分层：
 * - 传输层：一帧 = 一条 scriptevent（见 transport.ts）
 * - 帧层：base64 分片 + CRC32 校验（见 protocol.ts）
 * - 会话层：hello / 心跳 / 在线表
 * - 可靠层：ack / nack / 超时重传 / 去重
 * - 应用层：topic 多路复用、request/reply
 *
 * 语义是 **at-least-once + 去重**：同一条消息在接收端只会交给业务一次，
 * 但业务处理函数仍应保持幂等（例如“注册清单”用 upsert）。
 */
import { system } from "@minecraft/server";
import { Logger } from "../utils/logger";
import {
    DEFAULT_CHANNEL,
    DEFAULT_CHUNK_SIZE,
    MAX_CHUNK_SIZE,
    MAX_CHUNKS,
    PROTOCOL_VERSION,
    base64Decode,
    base64Encode,
    crc32,
    decodeFrame,
    decodePayload,
    encodeFrame,
    encodePayload,
    hex8,
    shortId,
    utf8Decode,
    utf8Encode,
    type WireFrame,
} from "./protocol";
import { createScriptEventTransport, normalizeChannel, type FrameTransport } from "./transport";

/** 可注入的运行时，方便测试；默认使用 system。 */
export interface NetRuntime {
    /** 当前游戏刻。 */
    now(): number;
    /** 每 ticks 刻执行一次，返回任务 id。 */
    runInterval(callback: () => void, ticks: number): number;
    /** 取消 runInterval 返回的任务。 */
    clearRun(id: number): void;
}

export const systemRuntime: NetRuntime = {
    now: () => system.currentTick,
    runInterval: (callback, ticks) => system.runInterval(callback, ticks),
    clearRun: (id) => system.clearRun(id),
};

export interface PackNetOptions {
    /** 行为包 uuid，必须稳定且唯一。 */
    id: string;
    /** 展示名，仅用于 hello。 */
    name?: string;
    /** 包版本，仅用于 hello。 */
    version?: string;
    /** scriptevent 命名空间，默认 sapinet。 */
    channel?: string;
    /** 单个分片的 base64 字符数，默认 1800。 */
    chunkSize?: number;
    /** 每游戏刻最多发几帧，默认 2。 */
    framesPerTick?: number;
    /** 等待 ack 的刻数，默认 60（3 秒）。 */
    ackTimeoutTicks?: number;
    /** 单条消息最多发送几次，默认 3。 */
    maxAttempts?: number;
    /** hello 心跳间隔，默认 200 刻（10 秒）。 */
    helloIntervalTicks?: number;
    /** 超过多久没收到 hello 视为离线，默认 600 刻（30 秒）。 */
    peerTimeoutTicks?: number;
    /** 单条消息最大 UTF-8 字节数，默认 256 KB；发送和接收都按它封顶。 */
    maxPayloadBytes?: number;
    /** request 等待回复的刻数，默认 200（10 秒）。 */
    requestTimeoutTicks?: number;
    /** 已投递消息的去重缓存时长，默认 600 刻。 */
    deliveredTtlTicks?: number;
    /** 自定义传输层。 */
    transport?: FrameTransport;
    /** 自定义运行时。 */
    runtime?: NetRuntime;
}

export type SendError = "timeout" | "too-large" | "serialize" | "cancelled" | "invalid-target";

export interface SendResult {
    ok: boolean;
    attempts: number;
    error?: SendError;
}

export interface MessageContext {
    /** 发送方 uuid。 */
    from: string;
    /** 发送方会话 id。 */
    session: string;
    /** 发送方会话内消息序号，可用于业务层排序。 */
    seq: number;
    /** 收到消息的游戏刻。 */
    at: number;
    /** 回复这条消息（仅 request 消息可用）。 */
    reply: (data?: unknown) => Promise<SendResult>;
}

export type MessageHandler = (data: unknown, context: MessageContext) => void;
export type PeerHandler = (peer: PeerInfo) => void;

export interface PeerInfo {
    id: string;
    session: string;
    name: string;
    version: string;
    online: boolean;
    lastSeen: number;
    capabilities: Record<string, unknown>;
}

export interface NetStats {
    framesSent: number;
    framesReceived: number;
    bytesSent: number;
    bytesReceived: number;
    messagesSent: number;
    messagesReceived: number;
    retries: number;
    invalidFrames: number;
    duplicates: number;
    /** 收到来自未知句柄的数据帧（通常是 hello 还没到）。 */
    unknownPeers: number;
}

interface MessageBody {
    topic?: string;
    data?: unknown;
    /** 请求 id：发送方生成，回复方原样带回。 */
    rid?: string;
    /** 回复的请求 id。 */
    re?: string;
}

interface Outbound {
    key: string;
    to: string;
    frames: WireFrame[];
    sent: boolean[];
    attempts: number;
    /** 所有分片是否已经发完，只有发完后才开始计算 ack 超时。 */
    awaitingAck: boolean;
    /** 本条消息等待 ack 的刻数。 */
    timeout: number;
    /** 入队时刻，用于兜底清理“一直发不出去”的消息。 */
    createdAt: number;
    deadline: number;
    broadcast: boolean;
    /** Promise 是否已经 resolve；广播会先 resolve，再继续把分片发完。 */
    notified: boolean;
    settled: boolean;
    resolve: (result: SendResult) => void;
}

interface Inbound {
    key: string;
    from: string;
    session: string;
    seq: number;
    count: number;
    hash: string;
    chunks: (string | undefined)[];
    received: number;
    /** 已收到的 base64 字符总数，用于执行接收侧 maxPayloadBytes 上限。 */
    base64Length: number;
    deadline: number;
}

interface PendingRequest {
    rid: string;
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    deadline: number;
}

interface PeerState extends PeerInfo {}

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Number.isFinite(value) ? Math.floor(value) : min));

/** 同时存在的未完成入站消息上限。 */
const MAX_INBOUND = 64;
/** 去重缓存条目上限，防止异常序号把内存撑大。 */
const MAX_DELIVERED = 4096;

function randomHex(length: number): string {
    let out = "";
    while (out.length < length) out += Math.floor(Math.random() * 16).toString(16);
    return out.slice(0, length);
}

export class PackNet {
    readonly id: string;
    readonly channel: string;

    private readonly name: string;
    private readonly version: string;
    private readonly chunkSize: number;
    private readonly framesPerTick: number;
    private readonly ackTimeoutTicks: number;
    private readonly maxAttempts: number;
    private readonly helloIntervalTicks: number;
    private readonly peerTimeoutTicks: number;
    private readonly maxPayloadBytes: number;
    /** maxPayloadBytes 对应的 base64 字符上限，接收侧据此丢弃超大消息。 */
    private readonly maxEncodedChars: number;
    private readonly requestTimeoutTicks: number;
    private readonly deliveredTtlTicks: number;

    private readonly transport: FrameTransport;
    private readonly runtime: NetRuntime;
    private readonly logger = new Logger("PackNet");

    private readonly session = randomHex(8);
    private readonly selfHandle: string;
    private sequence = 0;

    private started = false;
    private unsubscribe?: () => void;
    private heartbeatId?: number;
    private pumpId?: number;

    private readonly outbox: Outbound[] = [];
    private readonly inbound = new Map<string, Inbound>();
    private readonly delivered = new Map<string, number>();
    private readonly peersById = new Map<string, PeerState>();
    private readonly handleToId = new Map<string, string>();
    private readonly requests = new Map<string, PendingRequest>();
    private readonly topics = new Map<string, Set<MessageHandler>>();
    private readonly peerJoinHandlers = new Set<PeerHandler>();
    private readonly peerLeaveHandlers = new Set<PeerHandler>();
    private readonly errorHandlers = new Set<(error: unknown, context: string) => void>();

    private readonly stats: NetStats = {
        framesSent: 0,
        framesReceived: 0,
        bytesSent: 0,
        bytesReceived: 0,
        messagesSent: 0,
        messagesReceived: 0,
        retries: 0,
        invalidFrames: 0,
        duplicates: 0,
        unknownPeers: 0,
    };

    constructor(options: PackNetOptions) {
        if (!options.id || typeof options.id !== "string") {
            throw new Error("PackNet: 需要稳定的行为包 uuid");
        }
        this.id = options.id;
        if (!/^[0-9a-zA-Z-]{8,64}$/.test(options.id)) {
            throw new Error("PackNet: id 必须是行为包 uuid（只允许字母、数字和连字符）");
        }
        this.selfHandle = shortId(options.id);
        if (!/^[0-9a-f]{12}$/.test(this.selfHandle)) {
            throw new Error("PackNet: id 必须是行为包 uuid（至少 12 位十六进制）");
        }
        this.name = options.name ?? options.id;
        this.version = options.version ?? "";
        this.channel = normalizeChannel(options.channel ?? DEFAULT_CHANNEL);
        this.chunkSize = clamp(options.chunkSize ?? DEFAULT_CHUNK_SIZE, 256, MAX_CHUNK_SIZE);
        this.framesPerTick = clamp(options.framesPerTick ?? 2, 1, 64);
        this.ackTimeoutTicks = clamp(options.ackTimeoutTicks ?? 60, 5, 1200);
        this.maxAttempts = clamp(options.maxAttempts ?? 3, 1, 10);
        this.helloIntervalTicks = clamp(options.helloIntervalTicks ?? 200, 20, 2400);
        this.peerTimeoutTicks = clamp(options.peerTimeoutTicks ?? 600, 40, 7200);
        this.maxPayloadBytes = clamp(options.maxPayloadBytes ?? 256 * 1024, 1024, 4 * 1024 * 1024);
        this.maxEncodedChars = Math.ceil(this.maxPayloadBytes / 3) * 4;
        this.requestTimeoutTicks = clamp(options.requestTimeoutTicks ?? 200, 20, 7200);
        this.deliveredTtlTicks = clamp(options.deliveredTtlTicks ?? 600, 40, 7200);
        this.transport = options.transport ?? createScriptEventTransport(this.channel);
        this.runtime = options.runtime ?? systemRuntime;
    }

    /** 开始监听总线并广播 hello。重复调用无副作用。 */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.unsubscribe = this.transport.subscribe((text) => this.receive(text));
        this.heartbeatId = this.runtime.runInterval(
            () => this.heartbeat(),
            this.helloIntervalTicks
        );
        this.sendHello("*");
    }

    /** 停止监听，拒绝所有未完成的消息。 */
    stop(): void {
        if (!this.started) return;
        this.started = false;
        this.unsubscribe?.();
        this.unsubscribe = undefined;
        if (this.heartbeatId !== undefined) {
            this.runtime.clearRun(this.heartbeatId);
            this.heartbeatId = undefined;
        }
        if (this.pumpId !== undefined) {
            this.runtime.clearRun(this.pumpId);
            this.pumpId = undefined;
        }
        for (const outbound of this.outbox.splice(0)) {
            this.settle(outbound, { ok: false, attempts: outbound.attempts, error: "cancelled" });
        }
        for (const request of this.requests.values()) {
            request.reject(new Error("PackNet stopped"));
        }
        this.requests.clear();
        this.inbound.clear();
    }

    /** 订阅一个 topic。返回取消订阅函数。 */
    on(topic: string, handler: MessageHandler): () => void {
        if (!topic) throw new Error("PackNet: topic 不能为空");
        let handlers = this.topics.get(topic);
        if (!handlers) {
            handlers = new Set();
            this.topics.set(topic, handlers);
        }
        handlers.add(handler);
        return () => {
            const current = this.topics.get(topic);
            if (!current) return;
            current.delete(handler);
            if (current.size === 0) this.topics.delete(topic);
        };
    }

    onPeerJoin(handler: PeerHandler): () => void {
        this.peerJoinHandlers.add(handler);
        return () => this.peerJoinHandlers.delete(handler);
    }

    onPeerLeave(handler: PeerHandler): () => void {
        this.peerLeaveHandlers.add(handler);
        return () => this.peerLeaveHandlers.delete(handler);
    }

    onError(handler: (error: unknown, context: string) => void): () => void {
        this.errorHandlers.add(handler);
        return () => this.errorHandlers.delete(handler);
    }

    /**
     * 单播一条消息，等待对方 ack。
     * 广播请用 `broadcast`，它不等待 ack。
     */
    send(to: string, topic: string, data?: unknown, timeoutTicks?: number): Promise<SendResult> {
        return this.sendBody(to, { topic, data }, timeoutTicks);
    }

    /** 广播一条消息，不等待 ack，发送后立即返回。 */
    broadcast(topic: string, data?: unknown): Promise<SendResult> {
        return this.sendBody("*", { topic, data });
    }

    /**
     * 请求/回复。
     * 对方在处理函数里调用 `context.reply(data)` 即可完成这次请求。
     */
    request(to: string, topic: string, data?: unknown, timeoutTicks?: number): Promise<unknown> {
        const rid = randomHex(12);
        const deadline = this.runtime.now() + (timeoutTicks ?? this.requestTimeoutTicks);
        return new Promise<unknown>((resolve, reject) => {
            this.requests.set(rid, { rid, resolve, reject, deadline });
            this.sendBody(to, { topic, data, rid }).then((result) => {
                if (result.ok) return;
                const pending = this.requests.get(rid);
                if (!pending) return;
                this.requests.delete(rid);
                reject(new Error(`PackNet request failed: ${result.error ?? "unknown"}`));
            });
        });
    }

    /** 当前已知的包（包括离线但曾经见过的）。 */
    peers(): PeerInfo[] {
        return [...this.peersById.values()].map((peer) => ({ ...peer }));
    }

    /** 在线包列表。 */
    onlinePeers(): PeerInfo[] {
        return this.peers().filter((peer) => peer.online);
    }

    statsSnapshot(): NetStats {
        return { ...this.stats };
    }

    private sendBody(to: string, body: MessageBody, timeoutTicks?: number): Promise<SendResult> {
        if (to !== "*" && (typeof to !== "string" || !/^[0-9a-zA-Z-]{8,64}$/.test(to))) {
            return Promise.resolve({ ok: false, attempts: 0, error: "invalid-target" });
        }
        let encoded: string;
        try {
            const json = JSON.stringify(body);
            const bytes = utf8Encode(json);
            if (bytes.length > this.maxPayloadBytes) {
                return Promise.resolve({ ok: false, attempts: 0, error: "too-large" });
            }
            encoded = base64Encode(bytes);
        } catch (error) {
            this.emitError(error, "serialize");
            return Promise.resolve({ ok: false, attempts: 0, error: "serialize" });
        }

        const chunks: string[] = [];
        for (let offset = 0; offset < encoded.length; offset += this.chunkSize) {
            chunks.push(encoded.slice(offset, offset + this.chunkSize));
        }
        if (chunks.length === 0) chunks.push("");
        if (chunks.length > MAX_CHUNKS) {
            return Promise.resolve({ ok: false, attempts: 0, error: "too-large" });
        }

        const seq = ++this.sequence;
        const hash = hex8(crc32(encoded));
        const targetHandle = to === "*" ? "*" : shortId(to);
        // 对方可能还没收到过我们的 hello；先补一条单播 hello，让句柄可解析。
        if (to !== "*" && !this.peersById.has(to)) this.sendHello(to);
        const frames: WireFrame[] = chunks.map((chunk, index) => ({
            v: PROTOCOL_VERSION,
            t: "D",
            f: this.selfHandle,
            to: targetHandle,
            s: this.session,
            m: seq,
            i: index,
            n: chunks.length,
            h: hash,
            c: hex8(crc32(chunk)),
            d: chunk,
        }));

        const broadcast = to === "*";
        return new Promise<SendResult>((resolve) => {
            const outbound: Outbound = {
                key: `${this.session}:${seq}`,
                to,
                frames,
                sent: new Array(frames.length).fill(false),
                attempts: 1,
                awaitingAck: false,
                timeout: timeoutTicks ?? this.ackTimeoutTicks,
                createdAt: this.runtime.now(),
                deadline: 0,
                broadcast,
                notified: false,
                settled: false,
                resolve,
            };
            this.outbox.push(outbound);
            this.stats.messagesSent++;
            this.ensurePump();
            // 广播没有 ack：Promise 先完成，但分片仍留在出站队列里继续发。
            if (broadcast) this.notify(outbound, { ok: true, attempts: 1 });
        });
    }

    private sendHello(to: string): void {
        const payload = encodePayload({
            name: this.name,
            version: this.version,
            capabilities: { protocol: PROTOCOL_VERSION },
        });
        this.transmit({
            v: PROTOCOL_VERSION,
            t: "H",
            f: this.selfHandle,
            to: to === "*" ? "*" : shortId(to),
            s: this.session,
            m: 0,
            id: this.id,
            d: payload,
        });
    }

    private transmit(frame: WireFrame): boolean {
        const text = encodeFrame(frame);
        let ok = false;
        try {
            ok = this.transport.send(text);
        } catch (error) {
            this.emitError(error, "transport.send");
        }
        this.stats.framesSent++;
        this.stats.bytesSent += text.length;
        return ok;
    }

    private receive(text: string): void {
        this.stats.framesReceived++;
        this.stats.bytesReceived += typeof text === "string" ? text.length : 0;
        const frame = decodeFrame(text);
        if (!frame) {
            this.stats.invalidFrames++;
            return;
        }
        if (frame.f === this.selfHandle) return;
        if (frame.to !== "*" && frame.to !== this.selfHandle) return;
        try {
            switch (frame.t) {
                case "H":
                    this.handleHello(frame);
                    break;
                case "D":
                    this.handleData(frame);
                    break;
                case "A":
                    this.handleAck(frame);
                    break;
                case "N":
                    this.handleNack(frame);
                    break;
                case "B":
                    {
                        const peerId = this.handleToId.get(frame.f);
                        if (peerId) this.markOffline(peerId);
                    }
                    break;
            }
        } catch (error) {
            this.emitError(error, `frame.${frame.t}`);
        }
    }

    private handleHello(frame: WireFrame): void {
        const id = frame.id!;
        const mapped = this.handleToId.get(frame.f);
        if (mapped && mapped !== id) {
            this.emitError(new Error(`句柄冲突: ${frame.f}`), "hello");
            return;
        }
        this.handleToId.set(frame.f, id);

        let info: { name?: unknown; version?: unknown; capabilities?: unknown } = {};
        if (frame.d) {
            try {
                info = decodePayload(frame.d);
            } catch {
                info = {};
            }
        }
        const existing = this.peersById.get(id);
        const changed = !existing || existing.session !== frame.s;
        const peer: PeerState = {
            id,
            session: frame.s,
            name: typeof info.name === "string" ? info.name : id,
            version: typeof info.version === "string" ? info.version : "",
            capabilities:
                info.capabilities && typeof info.capabilities === "object"
                    ? (info.capabilities as Record<string, unknown>)
                    : {},
            online: true,
            lastSeen: this.runtime.now(),
        };
        this.peersById.set(id, peer);
        if (changed) {
            for (const handler of this.peerJoinHandlers) {
                try {
                    handler({ ...peer });
                } catch (error) {
                    this.emitError(error, "peerJoin");
                }
            }
        }
        // 只回复广播，避免两个包互相回复形成回环。
        if (frame.to === "*") this.sendHello(id);
    }

    private handleData(frame: WireFrame): void {
        const fromId = this.handleToId.get(frame.f);
        if (!fromId) {
            // hello 还没到，先丢掉；发送方会重发。
            this.stats.unknownPeers++;
            return;
        }
        const key = `${fromId}|${frame.s}|${frame.m}`;
        if (this.delivered.has(key)) {
            this.stats.duplicates++;
            this.sendAck(frame);
            return;
        }

        let inbound = this.inbound.get(key);
        if (inbound && (inbound.count !== frame.n || inbound.hash !== frame.h)) {
            this.inbound.delete(key);
            inbound = undefined;
        }
        if (!inbound) {
            // 防止异常包用大量未完成消息撑爆内存：超过上限时丢弃最早的一条。
            if (this.inbound.size >= MAX_INBOUND) {
                let oldestKey: string | undefined;
                let oldest = Infinity;
                for (const [entryKey, entry] of this.inbound) {
                    if (entry.deadline < oldest) {
                        oldest = entry.deadline;
                        oldestKey = entryKey;
                    }
                }
                if (oldestKey) this.inbound.delete(oldestKey);
            }
            inbound = {
                key,
                from: fromId,
                session: frame.s,
                seq: frame.m,
                count: frame.n!,
                hash: frame.h!,
                chunks: new Array(frame.n!).fill(undefined),
                received: 0,
                base64Length: 0,
                // 接收端只负责“补洞”，主超时由发送端负责，所以这里给更宽的时间。
                deadline: this.runtime.now() + Math.max(this.ackTimeoutTicks * 4, 40),
            };
            this.inbound.set(key, inbound);
        }

        const index = frame.i!;
        if (inbound.chunks[index] !== undefined) return;
        // 接收侧也执行 maxPayloadBytes：单帧长度已由协议层封顶，这里限制整条消息。
        if (inbound.base64Length + frame.d!.length > this.maxEncodedChars) {
            this.inbound.delete(key);
            this.stats.invalidFrames++;
            return;
        }
        if (hex8(crc32(frame.d!)) !== frame.c) {
            this.sendNack(frame.f, frame.s, frame.m, frame.h!, [index]);
            return;
        }
        inbound.chunks[index] = frame.d;
        inbound.received++;
        inbound.base64Length += frame.d!.length;
        if (inbound.received < inbound.count) {
            this.ensurePump();
            return;
        }

        const full = inbound.chunks.join("");
        this.inbound.delete(key);
        if (hex8(crc32(full)) !== inbound.hash) {
            this.sendNack(frame.f, frame.s, frame.m, inbound.hash, undefined);
            return;
        }

        let body: MessageBody;
        try {
            body = JSON.parse(utf8Decode(base64Decode(full))) as MessageBody;
        } catch (error) {
            this.emitError(error, "decode");
            this.sendNack(frame.f, frame.s, frame.m, inbound.hash, undefined);
            return;
        }

        this.rememberDelivered(key);
        this.stats.messagesReceived++;
        this.sendAck(frame);
        this.deliver(inbound, body);
    }

    private deliver(inbound: Inbound, body: MessageBody): void {
        // 回复帧优先处理，不进入业务 topic。
        if (typeof body.re === "string") {
            const pending = this.requests.get(body.re);
            if (pending) {
                this.requests.delete(body.re);
                pending.resolve(body.data);
            }
            return;
        }
        const topic = body.topic;
        if (typeof topic !== "string" || topic.length === 0) return;
        const handlers = this.topics.get(topic);
        if (!handlers || handlers.size === 0) return;
        const context: MessageContext = {
            from: inbound.from,
            session: inbound.session,
            seq: inbound.seq,
            at: this.runtime.now(),
            reply: (data?: unknown) => {
                if (typeof body.rid !== "string") {
                    return Promise.resolve({ ok: false, attempts: 0, error: "invalid-target" });
                }
                return this.sendBody(inbound.from, { re: body.rid, data });
            },
        };
        for (const handler of handlers) {
            try {
                handler(body.data, context);
            } catch (error) {
                this.emitError(error, `handler.${topic}`);
            }
        }
    }

    private handleAck(frame: WireFrame): void {
        const outbound = this.findOutbound(frame.s, frame.m);
        if (!outbound || outbound.settled) return;
        if (outbound.to !== "*" && shortId(outbound.to) !== frame.f) return;
        this.settle(outbound, { ok: true, attempts: outbound.attempts });
    }

    private handleNack(frame: WireFrame): void {
        const outbound = this.findOutbound(frame.s, frame.m);
        if (!outbound || outbound.settled) return;
        if (outbound.to !== "*" && shortId(outbound.to) !== frame.f) return;
        if (frame.x && frame.x.length > 0) {
            for (const index of frame.x) {
                if (index >= 0 && index < outbound.sent.length) outbound.sent[index] = false;
            }
        } else {
            outbound.sent.fill(false);
        }
        outbound.awaitingAck = false;
        this.ensurePump();
    }

    private findOutbound(session: string, seq: number): Outbound | undefined {
        const key = `${session}:${seq}`;
        return this.outbox.find((entry) => entry.key === key);
    }

    private sendAck(frame: WireFrame): void {
        if (frame.to === "*") return;
        this.transmit({
            v: PROTOCOL_VERSION,
            t: "A",
            f: this.selfHandle,
            to: frame.f,
            s: frame.s,
            m: frame.m,
            h: frame.h,
        });
    }

    private sendNack(
        to: string,
        session: string,
        seq: number,
        hash: string,
        missing: number[] | undefined
    ): void {
        this.transmit({
            v: PROTOCOL_VERSION,
            t: "N",
            f: this.selfHandle,
            to: shortId(to),
            s: session,
            m: seq,
            h: hash,
            x: missing,
        });
    }

    private notify(outbound: Outbound, result: SendResult): void {
        if (outbound.notified) return;
        outbound.notified = true;
        outbound.resolve(result);
    }

    private settle(outbound: Outbound, result: SendResult): void {
        if (outbound.settled) return;
        outbound.settled = true;
        this.notify(outbound, result);
        const index = this.outbox.indexOf(outbound);
        if (index >= 0) this.outbox.splice(index, 1);
    }

    private ensurePump(): void {
        if (this.pumpId !== undefined) return;
        this.pumpId = this.runtime.runInterval(() => this.pump(), 1);
    }

    private pump(): void {
        const now = this.runtime.now();

        // 0. 兜底：传输层一直失败时，避免出站队列永久卡住
        for (const outbound of [...this.outbox]) {
            if (outbound.settled) continue;
            const sendTicks = Math.ceil(outbound.frames.length / this.framesPerTick);
            const hardDeadline = outbound.createdAt + outbound.timeout * this.maxAttempts + sendTicks * 2;
            if (now <= hardDeadline) continue;
            this.settle(outbound, {
                ok: false,
                attempts: outbound.attempts,
                error: "timeout",
            });
        }

        // 1. 超时重传 / 失败（只检查已经发完、正在等 ack 的消息）
        for (const outbound of [...this.outbox]) {
            if (outbound.settled || !outbound.awaitingAck || now < outbound.deadline) continue;
            if (outbound.attempts >= this.maxAttempts) {
                this.settle(outbound, {
                    ok: false,
                    attempts: outbound.attempts,
                    error: "timeout",
                });
                continue;
            }
            outbound.attempts++;
            outbound.sent.fill(false);
            outbound.awaitingAck = false;
            this.stats.retries++;
        }

        // 2. 发送未发的分片
        let budget = this.framesPerTick;
        for (const outbound of this.outbox) {
            if (outbound.settled) continue;
            for (let index = 0; index < outbound.frames.length && budget > 0; index++) {
                if (outbound.sent[index]) continue;
                if (!this.transmit(outbound.frames[index]!)) break;
                outbound.sent[index] = true;
                budget--;
            }
            // 所有分片发完才开始计算 ack 超时，避免大消息在发送途中被误判超时。
            if (!outbound.awaitingAck && outbound.sent.every(Boolean)) {
                outbound.awaitingAck = true;
                outbound.deadline = now + outbound.timeout;
            }
            if (budget <= 0) break;
        }

        // 2.5 广播发完就出队（Promise 已经在入队时完成）
        for (const outbound of [...this.outbox]) {
            if (outbound.broadcast && outbound.sent.every(Boolean)) {
                this.settle(outbound, { ok: true, attempts: outbound.attempts });
            }
        }

        // 3. 接收超时 → 请求补片
        for (const [key, inbound] of [...this.inbound]) {
            if (now < inbound.deadline) continue;
            const missing: number[] = [];
            for (let index = 0; index < inbound.count; index++) {
                if (inbound.chunks[index] === undefined) missing.push(index);
            }
            this.sendNack(inbound.from, inbound.session, inbound.seq, inbound.hash, missing);
            this.inbound.delete(key);
        }

        // 4. 请求超时
        for (const [rid, request] of [...this.requests]) {
            if (now < request.deadline) continue;
            this.requests.delete(rid);
            request.reject(new Error("PackNet request timeout"));
        }

        // 5. 清理去重缓存
        for (const [key, expires] of [...this.delivered]) {
            if (now >= expires) this.delivered.delete(key);
        }

        // 6. 没有待办就停表
        if (this.outbox.length === 0 && this.inbound.size === 0 && this.requests.size === 0) {
            if (this.pumpId !== undefined) {
                this.runtime.clearRun(this.pumpId);
                this.pumpId = undefined;
            }
        }
    }

    private heartbeat(): void {
        this.sendHello("*");
        const now = this.runtime.now();
        for (const peer of this.peersById.values()) {
            if (peer.online && now - peer.lastSeen > this.peerTimeoutTicks) {
                this.markOffline(peer.id);
            }
        }
        // delivered 也依赖 pump 清理：只收不发的包没有出站任务，必须由心跳重新拉起。
        if (this.inbound.size > 0 || this.requests.size > 0 || this.delivered.size > 0) {
            this.ensurePump();
        }
    }

    /**
     * 记录一条已投递消息的去重键。
     *
     * 先清理过期项；仍然超限时按插入顺序丢弃最旧的键。正常情况下条目会在
     * `deliveredTtlTicks` 后由 pump 清掉，这里的上限只用于兜住异常序号洪泛。
     */
    private rememberDelivered(key: string): void {
        const now = this.runtime.now();
        this.delivered.set(key, now + this.deliveredTtlTicks);
        if (this.delivered.size <= MAX_DELIVERED) return;
        for (const [entryKey, expires] of [...this.delivered]) {
            if (now >= expires) this.delivered.delete(entryKey);
        }
        while (this.delivered.size > MAX_DELIVERED) {
            const oldestKey = this.delivered.keys().next().value;
            if (oldestKey === undefined) break;
            this.delivered.delete(oldestKey);
        }
    }

    private markOffline(id: string): void {
        const peer = this.peersById.get(id);
        if (!peer || !peer.online) return;
        peer.online = false;
        for (const handler of this.peerLeaveHandlers) {
            try {
                handler({ ...peer });
            } catch (error) {
                this.emitError(error, "peerLeave");
            }
        }
    }

    private emitError(error: unknown, context: string): void {
        if (this.errorHandlers.size === 0) {
            this.logger.error(context, error);
            return;
        }
        for (const handler of this.errorHandlers) {
            try {
                handler(error, context);
            } catch {
                // 错误处理器自身出错时不再递归上报
            }
        }
    }
}

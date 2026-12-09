/**
 * PackNet 线协议：编码、校验与帧定义。
 *
 * 这一层只处理“字节怎么变成一条 scriptevent 消息”，不关心重传、会话和业务。
 *
 * 设计约束：
 * - `/scriptevent` 的 message 上限 2048，且消息里的 `@` 选择器会被游戏替换；
 * - 载荷统一 `JSON -> UTF-8 -> base64`，帧本身保持纯 ASCII；
 * - 帧不用 JSON：短句柄 + base36 数字 + `|` 分隔，单帧固定开销约 60 字符。
 */

export const PROTOCOL_VERSION = 1;
/** 默认 scriptevent 命名空间。不能使用 minecraft。 */
export const DEFAULT_CHANNEL = "sapinet";
/** 单个分片的 base64 字符数。帧头约 60 字符，1800 仍远低于 2048。 */
export const DEFAULT_CHUNK_SIZE = 1800;
/** 单个分片的 base64 字符上限，发送和接收都按这个值封顶。 */
export const MAX_CHUNK_SIZE = 1900;
/** 单条消息最多分片数，防止恶意/错误帧撑爆内存。 */
export const MAX_CHUNKS = 4096;
/** 单帧最大字符数，超过直接丢弃。 */
export const MAX_FRAME_LENGTH = 8192;
/** 包短句柄长度：uuid 去掉连字符后的前 12 位。 */
export const HANDLE_LENGTH = 12;

export type FrameTag = "H" | "D" | "A" | "N" | "B";

/** 从完整 uuid 派生固定长度的短句柄。 */
export function shortId(id: string): string {
    return id.replace(/-/g, "").slice(0, HANDLE_LENGTH).toLowerCase();
}

/**
 * 线帧。
 *
 * 线上格式（纯 ASCII，`|` 分隔）：
 * ```
 * D|from|to|sid|seq|idx|cnt|hash|chash|base64
 * H|from|to|sid|uuid|base64(hello)
 * A|from|to|sid|seq|hash
 * N|from|to|sid|seq|hash|idx,idx,...
 * B|from|to|sid
 * ```
 * `from`/`to` 是 12 位短句柄，广播用 `*`；`seq`/`idx`/`cnt` 是 base36。
 */
export interface WireFrame {
    /** 协议版本 */
    v: number;
    /** H=hello D=data A=ack N=nack B=bye */
    t: FrameTag;
    /** 发送方短句柄 */
    f: string;
    /** 目标短句柄，广播为 "*" */
    to: string;
    /** 发送方本次会话 id（8 位十六进制） */
    s: string;
    /** 发送方会话内消息序号 */
    m: number;
    /** 分片序号（D 帧） */
    i?: number;
    /** 分片总数（D 帧） */
    n?: number;
    /** 整条消息 base64 的 crc32（D/A/N 帧） */
    h?: string;
    /** 当前分片的 crc32（D 帧） */
    c?: string;
    /** base64 分片（D/H 帧） */
    d?: string;
    /** 缺失分片序号（N 帧） */
    x?: number[];
    /** hello 帧携带的完整 uuid */
    id?: string;
}

const SESSION_RE = /^[0-9a-f]{8}$/;
const HANDLE_RE = /^[0-9a-f]{12}$/;
const HEX8_RE = /^[0-9a-f]{8}$/;
const BASE36_RE = /^[0-9a-z]+$/;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let value = i;
        for (let bit = 0; bit < 8; bit++) {
            value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
        }
        table[i] = value >>> 0;
    }
    return table;
})();

/** 计算字符串的 CRC32（无符号）。 */
export function crc32(text: string): number {
    let crc = 0xffffffff;
    for (let i = 0; i < text.length; i++) {
        crc = CRC_TABLE[(crc ^ text.charCodeAt(i)) & 0xff]! ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

/** 把 32 位无符号整数格式化成固定 8 位十六进制。 */
export function hex8(value: number): string {
    return (value >>> 0).toString(16).padStart(8, "0");
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_INDEX = (() => {
    const table = new Int16Array(128).fill(-1);
    for (let i = 0; i < BASE64_ALPHABET.length; i++) {
        table[BASE64_ALPHABET.charCodeAt(i)] = i;
    }
    return table;
})();

/** UTF-8 字节转 base64。 */
export function base64Encode(bytes: Uint8Array): string {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i]!;
        const hasB = i + 1 < bytes.length;
        const hasC = i + 2 < bytes.length;
        const b = hasB ? bytes[i + 1]! : 0;
        const c = hasC ? bytes[i + 2]! : 0;
        const n = (a << 16) | (b << 8) | c;
        out += BASE64_ALPHABET[(n >>> 18) & 63];
        out += BASE64_ALPHABET[(n >>> 12) & 63];
        out += hasB ? BASE64_ALPHABET[(n >>> 6) & 63] : "=";
        out += hasC ? BASE64_ALPHABET[n & 63] : "=";
    }
    return out;
}

/** base64 转字节。非法字符会抛错。 */
export function base64Decode(text: string): Uint8Array {
    if (!BASE64_RE.test(text)) throw new Error("invalid base64");
    const clean = text.replace(/=+$/, "");
    const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let offset = 0;
    let buffer = 0;
    let bits = 0;
    for (let i = 0; i < clean.length; i++) {
        const code = clean.charCodeAt(i);
        const value = code < 128 ? BASE64_INDEX[code]! : -1;
        if (value < 0) throw new Error("invalid base64");
        buffer = (buffer << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out[offset++] = (buffer >>> bits) & 0xff;
        }
    }
    return out.subarray(0, offset);
}

/** 字符串按 UTF-8 编码。不依赖 TextEncoder，避免不同运行时的实现差异。 */
export function utf8Encode(text: string): Uint8Array {
    const out: number[] = [];
    for (let i = 0; i < text.length; i++) {
        let code = text.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                i++;
            }
        }
        if (code < 0x80) {
            out.push(code);
        } else if (code < 0x800) {
            out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code < 0x10000) {
            out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        } else {
            out.push(
                0xf0 | (code >> 18),
                0x80 | ((code >> 12) & 0x3f),
                0x80 | ((code >> 6) & 0x3f),
                0x80 | (code & 0x3f)
            );
        }
    }
    return Uint8Array.from(out);
}

/** UTF-8 字节还原成字符串。 */
export function utf8Decode(bytes: Uint8Array): string {
    let out = "";
    for (let i = 0; i < bytes.length; ) {
        const first = bytes[i++]!;
        let code: number;
        if (first < 0x80) {
            code = first;
        } else if ((first & 0xe0) === 0xc0) {
            code = ((first & 0x1f) << 6) | (bytes[i++]! & 0x3f);
        } else if ((first & 0xf0) === 0xe0) {
            code = ((first & 0x0f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f);
        } else if ((first & 0xf8) === 0xf0) {
            code =
                ((first & 0x07) << 18) |
                ((bytes[i++]! & 0x3f) << 12) |
                ((bytes[i++]! & 0x3f) << 6) |
                (bytes[i++]! & 0x3f);
        } else {
            throw new Error("invalid utf8");
        }
        if (code > 0xffff) {
            code -= 0x10000;
            out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
        } else {
            out += String.fromCharCode(code);
        }
    }
    return out;
}

/** 把 JSON 值编码成可安全放进 scriptevent 的 base64 文本。 */
export function encodePayload(value: unknown): string {
    return base64Encode(utf8Encode(JSON.stringify(value)));
}

/** encodePayload 的逆过程。 */
export function decodePayload<T = unknown>(text: string): T {
    return JSON.parse(utf8Decode(base64Decode(text))) as T;
}

function isUuidLike(value: unknown): value is string {
    return typeof value === "string" && /^[0-9a-zA-Z-]{8,64}$/.test(value);
}

function isIndex(value: unknown, max: number): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < max;
}

function parseBase36(text: string): number | undefined {
    if (!BASE36_RE.test(text)) return;
    const value = parseInt(text, 36);
    return Number.isSafeInteger(value) ? value : undefined;
}

/** 序列化线帧。 */
export function encodeFrame(frame: WireFrame): string {
    switch (frame.t) {
        case "D":
            return `${frame.v}D|${frame.f}|${frame.to}|${frame.s}|${frame.m.toString(36)}|${frame.i!.toString(
                36
            )}|${frame.n!.toString(36)}|${frame.h}|${frame.c}|${frame.d}`;
        case "H":
            return `${frame.v}H|${frame.f}|${frame.to}|${frame.s}|${frame.id}|${frame.d ?? ""}`;
        case "A":
            return `${frame.v}A|${frame.f}|${frame.to}|${frame.s}|${frame.m.toString(36)}|${frame.h}`;
        case "N":
            return `${frame.v}N|${frame.f}|${frame.to}|${frame.s}|${frame.m.toString(36)}|${frame.h}|${(
                frame.x ?? []
            )
                .map((index) => index.toString(36))
                .join(",")}`;
        case "B":
            return `${frame.v}B|${frame.f}|${frame.to}|${frame.s}`;
    }
}

/**
 * 反序列化并校验线帧。
 *
 * 任何不符合协议的数据都返回 undefined，调用方只做计数，不抛异常——
 * 总线上任何包都可能发任意内容，不能让一条坏帧打断接收循环。
 */
export function decodeFrame(text: string): WireFrame | undefined {
    if (typeof text !== "string" || text.length === 0 || text.length > MAX_FRAME_LENGTH) return;
    const parts = text.split("|");
    const head = parts[0];
    if (!head || head.length !== 2 || head[0] !== String(PROTOCOL_VERSION)) return;
    const tag = head[1] as FrameTag;
    if (tag !== "H" && tag !== "D" && tag !== "A" && tag !== "N" && tag !== "B") return;
    if (parts.length < 4) return;

    const f = parts[1]!;
    const to = parts[2]!;
    const s = parts[3]!;
    if (!HANDLE_RE.test(f)) return;
    if (to !== "*" && !HANDLE_RE.test(to)) return;
    if (!SESSION_RE.test(s)) return;

    const base: WireFrame = { v: PROTOCOL_VERSION, t: tag, f, to, s, m: 0 };
    switch (tag) {
        case "D": {
            if (parts.length !== 10) return;
            const m = parseBase36(parts[4]!);
            const i = parseBase36(parts[5]!);
            const n = parseBase36(parts[6]!);
            const h = parts[7]!;
            const c = parts[8]!;
            const d = parts[9]!;
            if (m === undefined || i === undefined || n === undefined) return;
            if (!isIndex(i, MAX_CHUNKS) || !isIndex(n, MAX_CHUNKS + 1) || i >= n) return;
            if (!HEX8_RE.test(h) || !HEX8_RE.test(c)) return;
            if (!BASE64_RE.test(d) || d.length > MAX_CHUNK_SIZE) return;
            return { ...base, m, i, n, h, c, d };
        }
        case "H": {
            if (parts.length !== 6) return;
            const id = parts[4]!;
            const d = parts[5]!;
            if (!isUuidLike(id) || shortId(id) !== f) return;
            if (d && !BASE64_RE.test(d)) return;
            return { ...base, id, d };
        }
        case "A": {
            if (parts.length !== 6) return;
            const m = parseBase36(parts[4]!);
            const h = parts[5]!;
            if (m === undefined || !HEX8_RE.test(h)) return;
            return { ...base, m, h };
        }
        case "N": {
            if (parts.length !== 7) return;
            const m = parseBase36(parts[4]!);
            const h = parts[5]!;
            if (m === undefined || !HEX8_RE.test(h)) return;
            const x: number[] = [];
            const list = parts[6]!;
            if (list) {
                for (const item of list.split(",")) {
                    const index = parseBase36(item);
                    if (index === undefined || !isIndex(index, MAX_CHUNKS)) return;
                    x.push(index);
                }
            }
            return { ...base, m, h, x };
        }
        case "B":
            if (parts.length !== 4) return;
            return base;
    }
}

import { describe, expect, it } from "vitest";
import {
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
} from "../../src/Net/protocol";

describe("PackNet 编码", () => {
    it("UTF-8 往返 ASCII / 中文 / emoji", () => {
        for (const text of ["", "hello", "周杰伦 - 星晴", "🎵 CD-01 🎧", "a".repeat(5000)]) {
            expect(utf8Decode(utf8Encode(text))).toBe(text);
        }
    });

    it("base64 往返任意字节", () => {
        for (const size of [0, 1, 2, 3, 4, 31, 1024]) {
            const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 37 + 11) & 0xff);
            expect([...base64Decode(base64Encode(bytes))]).toEqual([...bytes]);
        }
    });

    it("payload 往返保留中文与结构", () => {
        const value = { topic: "music/manifest", data: { title: "七里香", tracks: [1, 2, 3] } };
        expect(decodePayload(encodePayload(value))).toEqual(value);
    });

    it("CRC32 稳定且区分内容", () => {
        expect(crc32("abc")).toBe(crc32("abc"));
        expect(crc32("abc")).not.toBe(crc32("abd"));
        expect(hex8(crc32("abc"))).toMatch(/^[0-9a-f]{8}$/);
    });

    it("短句柄取 uuid 去掉连字符后的前 12 位", () => {
        expect(shortId("31016EA7-AD77-4624-909D-7EF4E83C2000")).toBe("31016ea7ad77");
        expect(shortId("abc")).toBe("abc");
    });
});

describe("PackNet 帧", () => {
    const dataFrame: WireFrame = {
        v: 1,
        t: "D",
        f: "0123456789ab",
        to: "ba9876543210",
        s: "deadbeef",
        m: 1,
        i: 0,
        n: 2,
        h: "1234abcd",
        c: "89abcdef",
        d: "aGVsbG8=",
    };

    it("合法帧可往返", () => {
        expect(decodeFrame(encodeFrame(dataFrame))).toEqual(dataFrame);
    });

    it("数据帧是紧凑文本，不是 JSON", () => {
        const longFrame: WireFrame = { ...dataFrame, d: "A".repeat(1000) };
        const text = encodeFrame(longFrame);
        expect(text.startsWith("1D|")).toBe(true);
        // 同样 1000 字符载荷，紧凑帧比 JSON 少 60 字符以上
        expect(text.length).toBeLessThan(JSON.stringify(longFrame).length - 40);
    });

    it("载荷里的 | 和 , 不会破坏帧结构", () => {
        const payload = encodePayload({ topic: "a|b,c", data: "x|y,z，中文" });
        // 载荷是 base64，协议分隔符不会出现在里面
        expect(payload).not.toContain("|");
        expect(payload).not.toContain(",");
        const frame: WireFrame = { ...dataFrame, d: payload };
        const text = encodeFrame(frame);
        expect(text.split("|")).toHaveLength(10);
        expect(decodeFrame(text)).toEqual(frame);
        expect(decodePayload(payload)).toEqual({ topic: "a|b,c", data: "x|y,z，中文" });
    });

    it("nack 的逗号列表只包含 base36 序号", () => {
        const nack: WireFrame = {
            v: 1,
            t: "N",
            f: "0123456789ab",
            to: "ba9876543210",
            s: "deadbeef",
            m: 40,
            h: "1234abcd",
            x: [0, 1, 35],
        };
        const text = encodeFrame(nack);
        expect(text).toBe("1N|0123456789ab|ba9876543210|deadbeef|14|1234abcd|0,1,z");
        expect(decodeFrame(text)).toEqual(nack);
    });

    it("hello 帧携带完整 uuid，并校验句柄", () => {
        const id = "31016ea7-ad77-4624-909d-7ef4e83c2000";
        const hello: WireFrame = {
            v: 1,
            t: "H",
            f: shortId(id),
            to: "*",
            s: "deadbeef",
            m: 0,
            id,
            d: encodePayload({ name: "RealMusic" }),
        };
        expect(decodeFrame(encodeFrame(hello))).toEqual(hello);
        expect(decodeFrame(encodeFrame({ ...hello, f: "000000000000" }))).toBeUndefined();
    });

    it("拒绝版本、类型、序号和校验字段错误", () => {
        expect(decodeFrame(encodeFrame({ ...dataFrame, v: 2 }))).toBeUndefined();
        expect(decodeFrame("1X|0123456789ab|ba9876543210|deadbeef")).toBeUndefined();
        expect(decodeFrame(encodeFrame({ ...dataFrame, m: -1 }))).toBeUndefined();
        expect(decodeFrame(encodeFrame({ ...dataFrame, i: 2 }))).toBeUndefined();
        expect(decodeFrame(encodeFrame({ ...dataFrame, h: "xyz" }))).toBeUndefined();
        expect(decodeFrame(encodeFrame({ ...dataFrame, d: "中文" }))).toBeUndefined();
        expect(decodeFrame("1D|pack-a|ba9876543210|deadbeef|1|0|2|1234abcd|89abcdef|aGk=")).toBeUndefined();
        // 分片字段里出现分隔符 → 字段数不对，直接拒绝
        expect(
            decodeFrame("1D|0123456789ab|ba9876543210|deadbeef|1|0|2|1234abcd|89abcdef|a|b")
        ).toBeUndefined();
    });

    it("拒绝非帧文本和超长帧", () => {
        expect(decodeFrame("not a frame")).toBeUndefined();
        expect(decodeFrame("x".repeat(9000))).toBeUndefined();
    });

    it("拒绝超过单帧分片上限的 base64", () => {
        expect(decodeFrame(encodeFrame({ ...dataFrame, d: "A".repeat(1900) }))).toBeDefined();
        expect(decodeFrame(encodeFrame({ ...dataFrame, d: "A".repeat(1901) }))).toBeUndefined();
    });
});

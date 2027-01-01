// JPM13a
(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const MAX_SIZE = 32 * MiB;
  const BAD = 'ZIPの索引または項目の範囲が不正です。';
  const SPLIT = '複数のディスクにまたがる単一のZIPには対応していません。';
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const u16 = (v, p) => v.getUint16(p, true);
  const u32 = (v, p) => v.getUint32(p, true);
  function check(ok, reason = BAD) {
    if (!ok) throw new Error(reason);
  }
  function u64(v, p) {
    const n = u32(v, p) + u32(v, p + 4) * 0x100000000;
    check(Number.isSafeInteger(n));
    return n;
  }
  async function block(file, at, length, end = file.size) {
    check(at >= 0 && length >= 0 && length <= end - at);
    let bytes;
    try { bytes = await file.slice(at, at + length).arrayBuffer(); }
    catch { throw new Error('ZIPを読み取れません。元ファイルを選び直してください。'); }
    check(bytes.byteLength === length);
    return new DataView(bytes);
  }

  // 通常の終端レコードと、必要なら直前のZIP64ロケーターを検証する。
  async function directory(file) {
    check(file && typeof file.slice === 'function', 'ZIPファイルを選んでください。');
    check(Number.isSafeInteger(file.size) && file.size >= 22, 'ZIPが短すぎます。');
    const start = Math.max(0, file.size - 22 - 65535);
    const tail = await block(file, start, file.size - start);
    let p = tail.byteLength - 22;
    while (p >= 0 && (u32(tail, p) !== 0x06054b50 || p + 22 + u16(tail, p + 20) !== tail.byteLength)) p--;
    check(p >= 0, 'ZIPの終端が見つかりません。');
    check(!u16(tail, p + 4) && !u16(tail, p + 6), SPLIT);
    let end = start + p;
    const diskCount = u16(tail, p + 8);
    let count = u16(tail, p + 10), length = u32(tail, p + 12), offset = u32(tail, p + 16);
    if (count === 0xffff || length === 0xffffffff || offset === 0xffffffff || length !== end - offset) {
      const loc = await block(file, end - 20, 20);
      check(u32(loc, 0) === 0x07064b50);
      check(u32(loc, 4) === 0 && u32(loc, 16) === 1, SPLIT);
      const pos = u64(loc, 8);
      const z = await block(file, pos, 56, end - 20);
      check(u32(z, 0) === 0x06064b50 && u64(z, 4) === end - 20 - pos - 12);
      check(!u32(z, 16) && !u32(z, 20) && u64(z, 24) === u64(z, 32), SPLIT);
      check((count === 0xffff || count === u64(z, 32)) &&
            (length === 0xffffffff || length === u64(z, 40)) &&
            (offset === 0xffffffff || offset === u64(z, 48)));
      count = u64(z, 32);
      length = u64(z, 40);
      offset = u64(z, 48);
      end = pos;
    }
    check(diskCount === count || (diskCount === 0xffff && u16(tail, p + 10) === 0xffff), SPLIT);
    check(count <= 20000, 'ZIPの項目数が20,000件を超えています。');
    check(length <= 16 * MiB, 'ZIPの索引が16 MiBを超えています。');
    check(length === end - offset && count * 46 <= length);
    return { count, offset, data: await block(file, offset, length) };
  }

  // ZIP64の拡張欄には、通常欄が上限値になった値だけが順に並ぶ。
  function fields(v, p, length, values) {
    const end = p + length;
    check(end <= v.byteLength);
    const missing = values.map((n, i) => n === (i === 3 ? 0xffff : 0xffffffff));
    let found = false;
    while (p < end) {
      check(end - p >= 4);
      const id = u16(v, p), next = p + 4 + u16(v, p + 2);
      check(next <= end);
      p += 4;
      if (id === 1) {
        check(!found);
        found = true;
        for (let i = 0; i < values.length; i++) {
          if (!missing[i]) continue;
          const width = i === 3 ? 4 : 8;
          check(next - p >= width);
          values[i] = width === 8 ? u64(v, p) : u32(v, p);
          p += width;
        }
      }
      p = next;
    }
    check(found || !missing.includes(true));
    return values;
  }
  function pathAt(v, p, length) {
    let name;
    try { name = utf8.decode(new Uint8Array(v.buffer, p, length)); }
    catch { throw new Error('ZIPのファイル名がUTF-8ではありません。'); }
    const parts = name.split('/');
    if (parts[parts.length - 1] === '') parts.pop();
    check(parts.length && !/[\\\x00-\x1f\x7f]/.test(name) &&
      parts.every(s => s && s !== '.' && s !== '..' && !/^[a-z]:/i.test(s)),
      'ZIPに安全に扱えないパスが含まれています。');
    return name;
  }
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });
  function crc32(data) {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 255] ^ (c >>> 8);
    return (~c) >>> 0;
  }

  async function inflate(input, size) {
    let transform;
    try { transform = new DecompressionStream('deflate-raw'); }
    catch { throw new Error('このブラウザではZIPの圧縮を解除できません。フォルダを選んでください。'); }
    // 入力も小分けにし、宣言サイズを超えた時点で展開を打ち切る。
    let cursor = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (cursor === input.length) return controller.close();
        const chunk = input.subarray(cursor, cursor + 8192);
        cursor += chunk.length;
        controller.enqueue(chunk);
      }
    });
    const reader = stream.pipeThrough(transform).getReader();
    const output = new Uint8Array(size);
    let written = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        check(value.length <= size - written);
        output.set(value, written);
        written += value.length;
      }
      check(written === size);
    } catch {
      await reader.cancel().catch(() => {});
      throw new Error('ZIPの圧縮データまたは展開サイズが不正です。');
    } finally { reader.releaseLock(); }
    return output;
  }

  async function read(file, e) {
    check(!(e.flags & 0x2041), '暗号化されたZIP項目は読み取れません。');
    check(!e.link, 'ZIP内のシンボリックリンクは読み取れません。');
    check((e.method === 0 || e.method === 8) && !(e.flags & ~0x080e), 'ZIPの圧縮方式に対応していません。');
    check(e.size <= MAX_SIZE, '展開後のサイズが32 MiBを超えています。');
    check(e.packed <= MAX_SIZE + MiB, '圧縮データが33 MiBを超えています。');
    const local = await block(file, e.at, 30, e.end);
    check(u32(local, 0) === 0x04034b50 && u16(local, 6) === e.flags && u16(local, 8) === e.method);
    const nameLen = u16(local, 26), extraLen = u16(local, 28);
    const meta = await block(file, e.at + 30, nameLen + extraLen, e.end);
    check(pathAt(meta, 0, nameLen) === e.path, 'ZIPの索引と項目の名前が一致しません。');
    // ビット3ではサイズとCRCが後置されるため索引の値を用いる。
    if (!(e.flags & 8)) {
      const [size, packed] = fields(meta, nameLen, extraLen, [u32(local, 22), u32(local, 18)]);
      check(size === e.size && packed === e.packed && u32(local, 14) === e.crc,
        'ZIPの索引と項目のサイズまたはCRCが一致しません。');
    }
    check(e.method !== 0 || e.packed === e.size);
    const data = await block(file, e.at + 30 + meta.byteLength, e.packed, e.end);
    const bytes = new Uint8Array(data.buffer);
    const out = e.method === 0 ? bytes : await inflate(bytes, e.size);
    check(crc32(out) === e.crc, 'ZIPのCRCが一致しません。項目が破損しています。');
    return out;
  }

  async function entries(file) {
    const { count, offset, data: v } = await directory(file);
    const records = [];
    let p = 0;
    for (let i = 0; i < count; i++) {
      check(v.byteLength - p >= 46 && u32(v, p) === 0x02014b50);
      const nameLen = u16(v, p + 28), extraLen = u16(v, p + 30);
      const next = p + 46 + nameLen + extraLen + u16(v, p + 32);
      check(next <= v.byteLength);
      const path = pathAt(v, p + 46, nameLen);
      const [size, packed, at, disk] = fields(v, p + 46 + nameLen, extraLen,
        [u32(v, p + 24), u32(v, p + 20), u32(v, p + 42), u16(v, p + 34)]);
      check(disk === 0, SPLIT);
      records.push({ path, size, packed, at, flags: u16(v, p + 8), method: u16(v, p + 10),
        crc: u32(v, p + 16), link: (u16(v, p + 40) & 0xf000) === 0xa000 });
      p = next;
    }
    check(p === v.byteLength);
    // 隣の項目や索引への読み越しを防ぐ。返却順は索引のまま。
    let end = offset;
    for (const e of records.slice().sort((a, b) => b.at - a.at)) {
      check(e.packed <= end - e.at - 30);
      e.end = end;
      end = e.at;
    }
    return records.filter(e => !e.path.endsWith('/')).map(e => ({
      path: e.path, size: e.size, read: () => read(file, e)
    }));
  }
  window.PhotoArchive = Object.freeze({ entries });
})();

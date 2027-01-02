/**
 * Gerador de ZIP mínimo (método "store", sem compressão).
 *
 * Existe para não puxar uma dependência externa só para entregar o
 * "pack completo" do Estúdio de QR (PNG 300 DPI + SVG de cada mesa).
 * O formato é o ZIP padrão (PKZIP 2.0) - abre em Windows, macOS, Linux,
 * Photoshop, Illustrator e no gerenciador de arquivos do celular.
 */

export type ZipEntry = {
  /** Nome do arquivo dentro do ZIP (barras "/" viram pastas). */
  name: string;
  data: Uint8Array;
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time: time & 0xffff, date: day & 0xffff };
}

function u16(value: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, value & 0xffff, true);
  return b;
}

function u32(value: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, value >>> 0, true);
  return b;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Monta um ZIP (sem compressão) com os arquivos informados. */
export function createZip(entries: ZipEntry[], now = new Date()): Blob {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  const { time, date } = dosDateTime(now);
  let count = 0;
  let localOffset = 0;

  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.name);
    const crc = crc32(entry.data);
    const offset = localOffset;

    // Cabeçalho local do arquivo
    const localHeader = concat([
      u32(0x04034b50),
      u16(20), // versão necessária
      u16(0x0800), // flag: nomes em UTF-8
      u16(0), // método: store
      u16(time),
      u16(date),
      u32(crc),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(nameBytes.length),
      u16(0),
      nameBytes,
    ]);
    localParts.push(localHeader, entry.data);
    localOffset += localHeader.length + entry.data.length;

    // Registro na tabela central
    centralParts.push(
      concat([
        u32(0x02014b50),
        u16(0x0314), // versão criada por UNIX / 2.0
        u16(20),
        u16(0x0800),
        u16(0),
        u16(time),
        u16(date),
        u32(crc),
        u32(entry.data.length),
        u32(entry.data.length),
        u16(nameBytes.length),
        u16(0), // extra
        u16(0), // comentário
        u16(0), // disco
        u16(0), // atributos internos
        u32(0), // atributos externos
        u32(offset),
        nameBytes,
      ]),
    );

    count += 1;
  }

  const centralBytes = concat(centralParts);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(count),
    u16(count),
    u32(centralBytes.length),
    u32(localOffset),
    u16(0),
  ]);

  return new Blob([...localParts, centralBytes, end] as BlobPart[], { type: "application/zip" });
}

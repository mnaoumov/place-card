/**
 * @file
 *
 * Draws the app icons into `src/page/public` (`icon-192.png`, `icon-512.png`): a white map pin on the accent
 * colour, kept inside the middle 80% so the maskable form is not cut. Run with `npx jiti scripts/make-icons.ts`
 * after changing the drawing; the PNG files are committed.
 */

/* eslint-disable no-bitwise, no-magic-numbers -- A PNG encoder is byte arithmetic: CRC-32 and the fixed offsets of the PNG header. */

import { getRootFolder } from '@mnaoumov/typescript-dev-toolkit/root';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path/posix';
import { deflateSync } from 'node:zlib';

const SIZES = [192, 512];
const ACCENT = [0x0B, 0x6E, 0x5F] as const;
const WHITE = [0xFF, 0xFF, 0xFF] as const;
const CHANNELS = 3;
const BIT_DEPTH = 8;
const COLOR_TYPE_RGB = 2;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const CRC_TABLE = buildCrcTable();

// The pin, in units of the icon's size: a circle with a hole, and a point below it.
const PIN_CENTER_X = 0.5;
const PIN_CENTER_Y = 0.42;
const PIN_RADIUS = 0.2;
const HOLE_RADIUS = 0.08;
const PIN_TIP_Y = 0.78;

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256);

  for (let index = 0; index < table.length; index++) {
    let value = index;

    for (let bit = 0; bit < BIT_DEPTH; bit++) {
      value = (value & 1) ? 0xED_B8_83_20 ^ (value >>> 1) : value >>> 1;
    }

    table[index] = value >>> 0;
  }

  return table;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

function crc32(data: Buffer): number {
  let crc = 0xFF_FF_FF_FF;

  for (const byte of data) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xFF] ?? 0) ^ (crc >>> BIT_DEPTH);
  }

  return (crc ^ 0xFF_FF_FF_FF) >>> 0;
}

function isPin(x: number, y: number): boolean {
  const dx = x - PIN_CENTER_X;
  const dy = y - PIN_CENTER_Y;
  const distance = Math.hypot(dx, dy);

  if (distance <= HOLE_RADIUS) {
    return false;
  }

  if (distance <= PIN_RADIUS) {
    return true;
  }

  // The point: a triangle from the circle's sides down to the tip.
  if (y < PIN_CENTER_Y || y > PIN_TIP_Y) {
    return false;
  }

  const halfWidth = PIN_RADIUS * (PIN_TIP_Y - y) / (PIN_TIP_Y - PIN_CENTER_Y);
  return Math.abs(dx) <= halfWidth;
}

function makePng(size: number): Buffer {
  const rowLength = 1 + size * CHANNELS;
  const pixels = Buffer.alloc(rowLength * size);

  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const color = isPin((column + 0.5) / size, (row + 0.5) / size) ? WHITE : ACCENT;
      pixels.set(color, row * rowLength + 1 + column * CHANNELS);
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.writeUInt8(BIT_DEPTH, 8);
  header.writeUInt8(COLOR_TYPE_RGB, 9);

  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

const folder = join(getRootFolder() ?? '.', 'src/page/public');

/* eslint-enable no-bitwise, no-magic-numbers -- The byte arithmetic ends here. */

for (const size of SIZES) {
  writeFileSync(join(folder, `icon-${String(size)}.png`), makePng(size));
}

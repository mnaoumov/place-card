/**
 * @file
 *
 * Draws a QR code as an SVG element, built with DOM calls so no text is parsed as markup.
 */

import { encode } from 'uqr';

/**
 * A QR code's dark modules.
 */
export interface QrPath {
  /**
   * The SVG path of the dark modules, one unit per module.
   */
  readonly path: string;
  /**
   * The code's width in modules, the quiet zone included.
   */
  readonly size: number;
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const QUIET_ZONE = 4;

/**
 * Draws a QR code.
 *
 * @param text - What the code holds.
 * @param label - The code's accessible name.
 * @returns The SVG element. It throws when the text is too long for a QR code.
 */
export function drawQr(text: string, label: string): SVGSVGElement {
  const { path, size } = getQrPath(text);
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('viewBox', `0 0 ${String(size)} ${String(size)}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.classList.add('qr');
  const background = document.createElementNS(SVG_NAMESPACE, 'rect');
  background.setAttribute('width', String(size));
  background.setAttribute('height', String(size));
  background.setAttribute('fill', '#ffffff');
  const modules = document.createElementNS(SVG_NAMESPACE, 'path');
  modules.setAttribute('d', path);
  modules.setAttribute('fill', '#000000');
  svg.append(background, modules);
  return svg;
}

/**
 * Describes the dark modules of a QR code as one SVG path.
 *
 * @param text - What the code holds.
 * @returns The path and the code's width in modules, the quiet zone included.
 */
export function getQrPath(text: string): QrPath {
  const { data } = encode(text, { border: QUIET_ZONE, ecc: 'L' });
  const parts: string[] = [];

  for (const [y, row] of data.entries()) {
    for (const [x, isDark] of row.entries()) {
      if (isDark) {
        parts.push(`M${String(x)} ${String(y)}h1v1h-1z`);
      }
    }
  }

  return { path: parts.join(''), size: data.length };
}

import { Font } from '@react-pdf/renderer';

let hyphenationRegistered = false;

/**
 * Registers safe chunked breaking only for unusually long unbroken tokens
 * (such as long IDs, URLs, or compound names > 22 chars) so table cells
 * never horizontally overflow while preserving normal words intact.
 */
export function ensurePdfTypographyConfigured(): void {
  if (hyphenationRegistered) return;
  hyphenationRegistered = true;

  Font.registerHyphenationCallback((word: string) => {
    if (!word || word.length <= 26) {
      return [word];
    }
    const chunks: string[] = [];
    for (let i = 0; i < word.length; i += 20) {
      chunks.push(word.slice(i, i + 20));
    }
    return chunks;
  });
}

export const PDF_FONTS = {
  regular: 'Helvetica',
  bold: 'Helvetica-Bold',
  oblique: 'Helvetica-Oblique',
  mono: 'Courier',
  monoBold: 'Courier-Bold',
} as const;

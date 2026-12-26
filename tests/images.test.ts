import { describe, expect, it } from 'vitest';
import { imageDataUrl, sniffImageMime } from '../shared/images';

describe('shared image helpers', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const gif = new TextEncoder().encode('GIF89a......');
  const webp = new TextEncoder().encode('RIFF....WEBPVP8 ');

  it('identifies supported images by magic bytes', () => {
    expect(sniffImageMime(png)).toBe('image/png');
    expect(sniffImageMime(jpeg)).toBe('image/jpeg');
    expect(sniffImageMime(gif)).toBe('image/gif');
    expect(sniffImageMime(webp)).toBe('image/webp');
  });

  it('rejects text, SVG and truncated headers', () => {
    expect(sniffImageMime(new TextEncoder().encode('<svg></svg>'))).toBeNull();
    expect(sniffImageMime(new TextEncoder().encode('not an image'))).toBeNull();
    expect(sniffImageMime(Uint8Array.from([0x89, 0x50, 0x4e]))).toBeNull();
  });

  it('builds a data URL for persisted image attachments', () => {
    expect(imageDataUrl({ mimeType: 'image/png', data: 'AAAA' })).toBe(
      'data:image/png;base64,AAAA',
    );
  });
});

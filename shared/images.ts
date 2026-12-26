import type { ImageMimeType, MessageImage } from './types';

export const IMAGE_MIME_TYPES: readonly ImageMimeType[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

export const MAX_IMAGES_PER_MESSAGE = 4;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGES_TOTAL_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 20_000;
export const MAX_MESSAGE_BODY_BYTES = 32 * 1024 * 1024;

export function isImageMimeType(value: unknown): value is ImageMimeType {
  return typeof value === 'string' && (IMAGE_MIME_TYPES as readonly string[]).includes(value);
}

function asciiMatches(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

/** Identify the supported raster formats by their leading bytes. */
export function sniffImageMime(bytes: Uint8Array): ImageMimeType | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (asciiMatches(bytes, 0, 'GIF87a') || asciiMatches(bytes, 0, 'GIF89a')) return 'image/gif';
  if (bytes.length >= 12 && asciiMatches(bytes, 0, 'RIFF') && asciiMatches(bytes, 8, 'WEBP')) {
    return 'image/webp';
  }
  return null;
}

export function imageDataUrl(image: Pick<MessageImage, 'mimeType' | 'data'>): string {
  return `data:${image.mimeType};base64,${image.data}`;
}

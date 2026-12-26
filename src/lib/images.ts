import {
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGES_TOTAL_BYTES,
  isImageMimeType,
  sniffImageMime,
} from '../../shared/images';
import type { ImageMimeType, MessageImage } from '../../shared/types';

const EXTENSION_BY_MIME: Record<ImageMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function safeName(rawName: string, mimeType: ImageMimeType): string {
  const cleaned = rawName
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || `粘贴的图片.${EXTENSION_BY_MIME[mimeType]}`;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取图片文件，请重试。'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      if (!result.startsWith('data:') || comma < 0) {
        reject(new Error('无法读取图片文件，请重试。'));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

async function decodeDimensions(file: File): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const dimensions = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return dimensions;
    } catch {
      // Fall through to the HTMLImageElement path for formats the bitmap
      // decoder refuses but the browser can still render.
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const dimensions = { width: image.naturalWidth, height: image.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(dimensions);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('无法解码图片，请确认文件没有损坏。'));
    };
    image.src = url;
  });
}

export async function fileToMessageImage(file: File): Promise<MessageImage> {
  const declaredType = file.type.toLowerCase();
  if (!isImageMimeType(declaredType)) {
    throw new Error('只支持 PNG、JPEG、WebP 或 GIF 图片。');
  }
  if (file.size === 0) throw new Error('图片文件是空的。');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('单张图片不能超过 8 MB。');

  const data = await readAsBase64(file);
  let prefixBytes: Uint8Array;
  try {
    const binary = atob(data.slice(0, 64));
    prefixBytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    throw new Error('图片数据无法读取，请重新复制或选择图片。');
  }
  if (sniffImageMime(prefixBytes) !== declaredType) {
    throw new Error('图片内容与格式不匹配，请使用 PNG、JPEG、WebP 或 GIF。');
  }

  const { width, height } = await decodeDimensions(file);
  if (width <= 0 || height <= 0 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    throw new Error('图片尺寸超出支持范围。');
  }

  return {
    mimeType: declaredType,
    data,
    width,
    height,
    sizeBytes: file.size,
    name: safeName(file.name, declaredType),
  };
}

export function totalImageBytes(images: MessageImage[]): number {
  return images.reduce((sum, image) => sum + image.sizeBytes, 0);
}

export { MAX_IMAGES_TOTAL_BYTES };

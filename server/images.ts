import { Buffer } from 'node:buffer';
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGES_PER_MESSAGE,
  MAX_IMAGES_TOTAL_BYTES,
  isImageMimeType,
  sniffImageMime,
} from '../shared/images';
import type { MessageImage } from '../shared/types';
import { AppError } from './errors';

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_BASE64_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

function invalid(message: string): AppError {
  return new AppError('VALIDATION_ERROR', 400, message);
}

export function parseMessageImages(value: unknown): MessageImage[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid('images 必须是图片数组。');
  if (value.length > MAX_IMAGES_PER_MESSAGE) {
    throw invalid(`每条消息最多添加 ${MAX_IMAGES_PER_MESSAGE} 张图片。`);
  }

  let totalBytes = 0;
  const images: MessageImage[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const raw: unknown = value[index];
    const label = `第 ${index + 1} 张图片`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw invalid(`${label}的数据格式不正确。`);
    }
    const record = raw as Record<string, unknown>;
    if (!isImageMimeType(record.mimeType)) {
      throw invalid(`${label}格式不受支持，只支持 PNG、JPEG、WebP 或 GIF。`);
    }
    const mimeType = record.mimeType;
    if (typeof record.data !== 'string' || record.data.length === 0) {
      throw invalid(`${label}缺少图片数据。`);
    }
    if (record.data.startsWith('data:')) {
      throw invalid(`${label}的 data 必须是不带 data: 前缀的 base64。`);
    }
    if (record.data.length > MAX_BASE64_CHARS) {
      throw invalid(`${label}过大，单张图片不能超过 8 MB。`);
    }
    if (record.data.length % 4 !== 0 || !BASE64_PATTERN.test(record.data)) {
      throw invalid(`${label}的 base64 数据无效。`);
    }
    let bytes: Buffer;
    try {
      bytes = Buffer.from(record.data, 'base64');
    } catch {
      throw invalid(`${label}的 base64 数据无效。`);
    }
    if (bytes.length === 0) throw invalid(`${label}的图片数据为空。`);
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw invalid(`${label}过大，单张图片不能超过 8 MB。`);
    }
    if (sniffImageMime(bytes) !== mimeType) {
      throw invalid(`${label}内容与声明的格式不一致。`);
    }
    totalBytes += bytes.length;
    if (totalBytes > MAX_IMAGES_TOTAL_BYTES) {
      throw invalid('图片附件总大小不能超过 20 MB。');
    }
    const width = record.width;
    const height = record.height;
    if (
      typeof width !== 'number' ||
      !Number.isInteger(width) ||
      typeof height !== 'number' ||
      !Number.isInteger(height) ||
      width <= 0 ||
      height <= 0 ||
      width > MAX_IMAGE_DIMENSION ||
      height > MAX_IMAGE_DIMENSION
    ) {
      throw invalid(`${label}的像素尺寸无效。`);
    }
    let name: string | undefined;
    if (typeof record.name === 'string') {
      const cleaned = record.name
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
      if (cleaned) name = cleaned;
    }
    images.push({
      mimeType,
      data: record.data,
      width,
      height,
      sizeBytes: bytes.length,
      ...(name ? { name } : {}),
    });
  }
  return images;
}

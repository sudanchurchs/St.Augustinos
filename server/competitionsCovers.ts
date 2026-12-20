import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CompetitionPart } from '../src/types/competitions.ts';

const COVERS_DIR = path.resolve(process.cwd(), 'data', 'competition-covers');
const MAX_COVER_BYTES = 6 * 1024 * 1024; // 6 MB decoded max
const SAFE_COVER_FILENAME_RE = /^[a-z0-9_-]{6,90}\.(jpg|png|webp)$/i;
const LOCAL_COVER_URL_RE = /^\/api\/competitions\/covers\/([a-z0-9_-]{6,90}\.(jpg|png|webp))$/i;

export type AllowedCoverExt = 'jpg' | 'png' | 'webp';

export interface DecodedCoverImage {
  buffer: Buffer;
  ext: AllowedCoverExt;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

function ensureCoversDir(): void {
  if (!fs.existsSync(COVERS_DIR)) {
    fs.mkdirSync(COVERS_DIR, { recursive: true });
  }
}

export function getCoverMimeTypeFromExt(ext: string): 'image/jpeg' | 'image/png' | 'image/webp' {
  const lower = ext.toLowerCase();
  if (lower === 'png') return 'image/png';
  if (lower === 'webp') return 'image/webp';
  return 'image/jpeg';
}

export function detectImageTypeFromMagicBytes(
  buffer: Buffer
): { ext: AllowedCoverExt; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' } | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  return null;
}

export function decodeAndValidateCoverDataUrl(
  dataUrl: string
): { ok: true; image: DecodedCoverImage } | { ok: false; error: string } {
  const raw = String(dataUrl ?? '').trim();
  const match = raw.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return {
      ok: false,
      error: 'صيغة الصورة غير مدعومة. يرجى اختيار صورة JPG أو PNG أو WebP.',
    };
  }
  const base64Clean = match[2].replace(/\s+/g, '');
  if (!base64Clean) {
    return { ok: false, error: 'ملف الصورة فارغ.' };
  }
  const estimatedBytes = Math.floor((base64Clean.length * 3) / 4);
  if (estimatedBytes > MAX_COVER_BYTES) {
    return {
      ok: false,
      error: 'حجم الصورة كبير جداً. الحد الأقصى المسموح به هو 6 ميجابايت.',
    };
  }
  const buffer = Buffer.from(base64Clean, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_COVER_BYTES) {
    return {
      ok: false,
      error: 'حجم الصورة غير صالح أو يتجاوز الحد المسموح (6 ميجابايت).',
    };
  }
  const detected = detectImageTypeFromMagicBytes(buffer);
  if (!detected) {
    return {
      ok: false,
      error: 'تعذر التحقق من صحة ملف الصورة. تأكد من رفع صورة JPG أو PNG أو WebP حقيقية.',
    };
  }
  return {
    ok: true,
    image: {
      buffer,
      ext: detected.ext,
      mimeType: detected.mimeType,
    },
  };
}

export function isValidCoverImageUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return true;
  if (LOCAL_COVER_URL_RE.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    return true;
  } catch {
    return false;
  }
}

export function extractLocalCoverFileName(coverImageUrl?: string | null): string | null {
  if (!coverImageUrl) return null;
  const match = String(coverImageUrl).trim().match(LOCAL_COVER_URL_RE);
  return match ? match[1] : null;
}

export function resolveCoverFilePath(fileName: string): string | null {
  const clean = String(fileName ?? '').trim();
  if (!SAFE_COVER_FILENAME_RE.test(clean)) return null;
  const resolved = path.resolve(COVERS_DIR, clean);
  if (!resolved.startsWith(COVERS_DIR + path.sep)) return null;
  return resolved;
}

export function saveCompetitionCoverImage(
  dataUrl: string,
  hint?: string
): { ok: true; fileName: string; publicUrl: string; mimeType: string } | { ok: false; error: string } {
  const decoded = decodeAndValidateCoverDataUrl(dataUrl);
  if (!decoded.ok) return decoded;
  ensureCoversDir();

  const safeHint = String(hint || 'cover')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || 'cover';
  const rand = crypto.randomBytes(5).toString('hex');
  const fileName = `${safeHint}-${Date.now()}-${rand}.${decoded.image.ext}`;
  const targetPath = resolveCoverFilePath(fileName);
  if (!targetPath) {
    return { ok: false, error: 'تعذر حفظ ملف الصورة.' };
  }
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, decoded.image.buffer);
  fs.renameSync(tmpPath, targetPath);

  return {
    ok: true,
    fileName,
    publicUrl: `/api/competitions/covers/${fileName}`,
    mimeType: decoded.image.mimeType,
  };
}

export function deleteCoverFileIfUnreferenced(
  coverImageUrl: string | undefined | null,
  remainingCompetitions: CompetitionPart[]
): void {
  const fileName = extractLocalCoverFileName(coverImageUrl);
  if (!fileName) return;
  const stillUsed = remainingCompetitions.some(
    (c) => extractLocalCoverFileName(c.coverImageUrl) === fileName
  );
  if (stillUsed) return;
  const filePath = resolveCoverFilePath(fileName);
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore cleanup errors silently
  }
}

export function escapeHtmlAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface CompetitionOgMeta {
  title: string;
  description: string;
  url: string;
  imageUrl: string | null;
  imageMimeType?: string;
}

/**
 * Replaces the page's <title>, description, OpenGraph, and Twitter Card meta tags
 * with competition-specific values so WhatsApp / Telegram / Facebook / X display
 * the competition's uploaded cover image and title as the rich link preview.
 */
export function injectCompetitionOgMeta(html: string, meta: CompetitionOgMeta): string {
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);
  const safeUrl = escapeHtmlAttr(meta.url);
  const safeImg = meta.imageUrl ? escapeHtmlAttr(meta.imageUrl) : null;
  const safeImgType = escapeHtmlAttr(meta.imageMimeType || 'image/jpeg');

  let out = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);

  const replaceMeta = (attr: 'name' | 'property', key: string, content: string) => {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<meta\\s+[^>]*${attr}=["']${escapedKey}["'][^>]*>`, 'i');
    const tag = `<meta ${attr}="${key}" content="${content}" />`;
    if (re.test(out)) {
      out = out.replace(re, tag);
    } else {
      out = out.replace(/<\/head>/i, `    ${tag}\n  </head>`);
    }
  };

  replaceMeta('name', 'description', safeDesc);
  replaceMeta('property', 'og:type', 'website');
  replaceMeta('property', 'og:site_name', 'أسرة القديس اغسطينوس للشباب الجامعي و الخريجين');
  replaceMeta('property', 'og:title', safeTitle);
  replaceMeta('property', 'og:description', safeDesc);
  replaceMeta('property', 'og:url', safeUrl);

  if (safeImg) {
    replaceMeta('property', 'og:image', safeImg);
    replaceMeta('property', 'og:image:secure_url', safeImg);
    replaceMeta('property', 'og:image:type', safeImgType);
    replaceMeta('property', 'og:image:alt', safeTitle);
    // Remove square fallback width/height so social apps respect the uploaded cover's true aspect ratio
    out = out
      .replace(/\s*<meta\s+[^>]*property=["']og:image:width["'][^>]*>\s*/gi, '\n')
      .replace(/\s*<meta\s+[^>]*property=["']og:image:height["'][^>]*>\s*/gi, '\n');
    replaceMeta('name', 'twitter:card', 'summary_large_image');
    replaceMeta('name', 'twitter:image', safeImg);
  }

  replaceMeta('name', 'twitter:title', safeTitle);
  replaceMeta('name', 'twitter:description', safeDesc);

  return out;
}

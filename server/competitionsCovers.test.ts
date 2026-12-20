import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import {
  decodeAndValidateCoverDataUrl,
  detectImageTypeFromMagicBytes,
  escapeHtmlAttr,
  extractLocalCoverFileName,
  injectCompetitionOgMeta,
  isValidCoverImageUrl,
  resolveCoverFilePath,
  saveCompetitionCoverImage,
} from './competitionsCovers.ts';
import { formatCompetitionPreviewTitle } from '../src/utils/competitionsShared.ts';

// Minimal valid 1x1 PNG bytes
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BYTES.toString('base64')}`;

// Minimal JPEG header bytes (12+ bytes)
const FAKE_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

// Minimal WebP header bytes
const FAKE_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, // RIFF
  0x24, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, // WEBP
]);

describe('competitionsCovers validation & security', () => {
  it('detects JPEG, PNG, and WebP from magic bytes and rejects non-images', () => {
    assert.deepEqual(detectImageTypeFromMagicBytes(FAKE_JPEG_BYTES), {
      ext: 'jpg',
      mimeType: 'image/jpeg',
    });
    assert.deepEqual(detectImageTypeFromMagicBytes(TINY_PNG_BYTES), {
      ext: 'png',
      mimeType: 'image/png',
    });
    assert.deepEqual(detectImageTypeFromMagicBytes(FAKE_WEBP_BYTES), {
      ext: 'webp',
      mimeType: 'image/webp',
    });
    assert.equal(detectImageTypeFromMagicBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
    assert.equal(detectImageTypeFromMagicBytes(Buffer.from('plain text bytes')), null);
    assert.equal(detectImageTypeFromMagicBytes(Buffer.from([0x89, 0x50])), null);
  });

  it('accepts valid image data URLs and rejects spoofed MIME or SVG', () => {
    const ok = decodeAndValidateCoverDataUrl(TINY_PNG_DATA_URL);
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.image.ext, 'png');
      assert.equal(ok.image.mimeType, 'image/png');
    }

    const spoofed = decodeAndValidateCoverDataUrl(
      `data:image/png;base64,${Buffer.from('not-actually-a-png-file-12345').toString('base64')}`
    );
    assert.equal(spoofed.ok, false);

    const svg = decodeAndValidateCoverDataUrl(
      `data:image/svg+xml;base64,${Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64')}`
    );
    assert.equal(svg.ok, false);
  });

  it('validates coverImageUrl strictly (local cover or safe HTTPS only)', () => {
    assert.equal(isValidCoverImageUrl(''), true);
    assert.equal(isValidCoverImageUrl('/api/competitions/covers/matthew-1-1734000000-abcdef1234.jpg'), true);
    assert.equal(isValidCoverImageUrl('https://cdn.example.org/cover.webp'), true);
    assert.equal(isValidCoverImageUrl('javascript:alert(1)'), false);
    assert.equal(isValidCoverImageUrl('data:image/png;base64,AAAA'), false);
    assert.equal(isValidCoverImageUrl('http://example.com/cover.jpg'), false);
    assert.equal(isValidCoverImageUrl('https://localhost/cover.jpg'), false);
    assert.equal(isValidCoverImageUrl('https://user:pass@example.com/cover.jpg'), false);
  });

  it('prevents path traversal in resolveCoverFilePath and extracts safe filenames', () => {
    const validName = 'matthew-1-1734000000-abcdef1234.png';
    const resolved = resolveCoverFilePath(validName);
    assert.ok(resolved && resolved.endsWith(validName));
    assert.equal(extractLocalCoverFileName(`/api/competitions/covers/${validName}`), validName);
    assert.equal(extractLocalCoverFileName('https://example.com/cover.png'), null);

    assert.equal(resolveCoverFilePath('../package.json'), null);
    assert.equal(resolveCoverFilePath('../../etc/passwd.jpg'), null);
    assert.equal(resolveCoverFilePath('matthew-1.svg'), null);
    assert.equal(resolveCoverFilePath('a/b/c.jpg'), null);
  });

  it('saves and removes a real cover file safely on disk', () => {
    const saved = saveCompetitionCoverImage(TINY_PNG_DATA_URL, 'Unit Test Cover!');
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    const diskPath = resolveCoverFilePath(saved.fileName);
    assert.ok(diskPath && fs.existsSync(diskPath));
    // Clean up test file immediately
    fs.unlinkSync(diskPath);
  });

  it('escapes HTML attributes and injects dynamic OG/Twitter preview tags cleanly', () => {
    const sampleHtml = `<!doctype html>
<html>
  <head>
    <title>Default Title</title>
    <meta name="description" content="Default desc" />
    <meta property="og:title" content="Default OG" />
    <meta property="og:description" content="Default OG desc" />
    <meta property="og:image" content="https://example.com/default.jpg" />
    <meta property="og:image:secure_url" content="https://example.com/default.jpg" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="600" />
    <meta property="og:image:height" content="600" />
    <meta property="og:image:alt" content="Default alt" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="Default Tw" />
    <meta name="twitter:description" content="Default Tw desc" />
    <meta name="twitter:image" content="https://example.com/default.jpg" />
  </head>
  <body></body>
</html>`;

    assert.equal(escapeHtmlAttr('A "B" <script>&\''), 'A &quot;B&quot; &lt;script&gt;&amp;&#39;');

    const injected = injectCompetitionOgMeta(sampleHtml, {
      title: 'مسابقة متى 1 "<script>"',
      description: 'وصف المسابقة التجريبية',
      url: 'https://app.example.com/competitions/matthew-1',
      imageUrl: 'https://app.example.com/api/competitions/covers/matthew-1-123456-abcdef1234.png',
      imageMimeType: 'image/png',
    });

    assert.match(injected, /<title>مسابقة متى 1 &quot;&lt;script&gt;&quot;<\/title>/);
    assert.match(injected, /<meta property="og:image" content="https:\/\/app\.example\.com\/api\/competitions\/covers\/matthew-1-123456-abcdef1234\.png" \/>/);
    assert.match(injected, /<meta property="og:image:secure_url" content="https:\/\/app\.example\.com\/api\/competitions\/covers\/matthew-1-123456-abcdef1234\.png" \/>/);
    assert.match(injected, /<meta property="og:image:type" content="image\/png" \/>/);
    assert.match(injected, /<meta name="twitter:card" content="summary_large_image" \/>/);
    assert.match(injected, /<meta name="twitter:image" content="https:\/\/app\.example\.com\/api\/competitions\/covers\/matthew-1-123456-abcdef1234\.png" \/>/);
    assert.doesNotMatch(injected, /property="og:image:width"/);
    assert.doesNotMatch(injected, /property="og:image:height"/);
    assert.doesNotMatch(injected, /<script>/);
  });

  it('formats competition page preview link text with name, part, and family suffix', () => {
    assert.equal(
      formatCompetitionPreviewTitle({
        title: 'انجيل متى الجزء (3)',
        seriesTitle: 'إنجيل متى',
        partNumber: 3,
      }),
      'مسابقة انجيل متى الجزء (3) - أسرة القديس اغسطينوس للشباب الجامعي و الخريجين'
    );

    assert.equal(
      formatCompetitionPreviewTitle({
        title: 'إنجيل متى - الجزء الثالث (ج3)',
        seriesTitle: 'إنجيل متى',
        partNumber: 3,
      }),
      'مسابقة إنجيل متى - الجزء الثالث (ج3) - أسرة القديس اغسطينوس للشباب الجامعي و الخريجين'
    );

    assert.equal(
      formatCompetitionPreviewTitle({
        title: 'مسابقة إنجيل يوحنا الجزء (1)',
        seriesTitle: 'إنجيل يوحنا',
        partNumber: 1,
      }),
      'مسابقة إنجيل يوحنا الجزء (1) - أسرة القديس اغسطينوس للشباب الجامعي و الخريجين'
    );

    assert.equal(
      formatCompetitionPreviewTitle({
        title: 'الأصحاحات 1 إلى 5',
        seriesTitle: 'إنجيل لوقا',
        partNumber: 2,
      }),
      'مسابقة إنجيل لوقا — الأصحاحات 1 إلى 5 الجزء (2) - أسرة القديس اغسطينوس للشباب الجامعي و الخريجين'
    );
  });
});

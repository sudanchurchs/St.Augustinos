import JSZip from 'jszip';
import type { SmartImportExtractionResult } from '../types/competitions';
import {
  extractStructuredQuestionsFromLines,
  type StructuredQuizLine,
} from './smartImportShared';

/**
 * Decodes common XML entities found in Word OOXML (`word/document.xml`).
 */
function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i');
  const m = tag.match(re);
  return m ? decodeXmlEntities(m[1]) : null;
}

function isHeadingStyleId(styleId: string, headingStyleIds: Set<string>): boolean {
  if (!styleId) return false;
  if (headingStyleIds.has(styleId)) return true;
  const low = styleId.toLowerCase();
  return (
    low === 'title' ||
    low === 'subtitle' ||
    /^heading\d*$/.test(low) ||
    /^toc\d*$/.test(low) ||
    low.includes('title') ||
    low.includes('heading')
  );
}

/**
 * Checks whether a Word `<w:color>` hex string is a distinct non-black / non-default color.
 */
function isDistinctAnswerColor(hexRaw: string | null): boolean {
  if (!hexRaw) return false;
  const hex = hexRaw.replace(/^#/, '').trim().toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(hex)) return false;
  if (hex === '000000' || hex === 'FFFFFF' || hex === '111111' || hex === '222222' || hex === '333333') {
    return false;
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // Dark neutral grays are normal body text, not answer highlights
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC < 30 && maxC < 100) return false;
  return true;
}

/**
 * Reads `word/styles.xml` (if present) to collect styleIds corresponding to headings/titles.
 */
function parseHeadingStyleIds(stylesXml: string | null): Set<string> {
  const out = new Set<string>(['Title', 'Subtitle', 'Heading1', 'Heading2', 'Heading3', 'Heading4', 'Heading5', 'Heading6']);
  if (!stylesXml) return out;
  const styleBlockRe = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/gi;
  let m: RegExpExecArray | null;
  while ((m = styleBlockRe.exec(stylesXml)) !== null) {
    const attrs = m[1];
    const inner = m[2];
    const styleId = getAttr(attrs, 'w:styleId');
    if (!styleId) continue;
    const nameMatch = inner.match(/<w:name\b[^>]*w:val="([^"]*)"/i);
    const nameVal = (nameMatch?.[1] || '').toLowerCase();
    if (
      /^(title|subtitle|heading|toc|عنوان)/.test(nameVal) ||
      nameVal.includes('heading') ||
      nameVal.includes('title')
    ) {
      out.add(styleId);
    }
  }
  return out;
}

interface NumberingDef {
  abstractNumId: string;
  levels: Map<number, { fmt: string; lvlText: string }>;
}

/**
 * Reads `word/numbering.xml` (if present) to reconstruct Word auto-numbered lists (1., أ), a), etc.).
 */
function parseNumberingDefs(numberingXml: string | null): Map<string, Map<number, { fmt: string; lvlText: string }>> {
  const result = new Map<string, Map<number, { fmt: string; lvlText: string }>>();
  if (!numberingXml) return result;

  const abstractMap = new Map<string, NumberingDef['levels']>();
  const absRe = /<w:abstractNum\b([^>]*)>([\s\S]*?)<\/w:abstractNum>/gi;
  let m: RegExpExecArray | null;
  while ((m = absRe.exec(numberingXml)) !== null) {
    const absId = getAttr(m[1], 'w:abstractNumId');
    if (!absId) continue;
    const levels = new Map<number, { fmt: string; lvlText: string }>();
    const lvlRe = /<w:lvl\b([^>]*)>([\s\S]*?)<\/w:lvl>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = lvlRe.exec(m[2])) !== null) {
      const ilvl = Number(getAttr(lm[1], 'w:ilvl') ?? 0);
      const fmtMatch = lm[2].match(/<w:numFmt\b[^>]*w:val="([^"]*)"/i);
      const txtMatch = lm[2].match(/<w:lvlText\b[^>]*w:val="([^"]*)"/i);
      levels.set(ilvl, {
        fmt: (fmtMatch?.[1] || 'decimal').toLowerCase(),
        lvlText: decodeXmlEntities(txtMatch?.[1] || `%${ilvl + 1}.`),
      });
    }
    abstractMap.set(absId, levels);
  }

  const numRe = /<w:num\b([^>]*)>([\s\S]*?)<\/w:num>/gi;
  while ((m = numRe.exec(numberingXml)) !== null) {
    const numId = getAttr(m[1], 'w:numId');
    if (!numId) continue;
    const absRef = m[2].match(/<w:abstractNumId\b[^>]*w:val="([^"]*)"/i);
    if (!absRef) continue;
    const levels = abstractMap.get(absRef[1]);
    if (levels) result.set(numId, levels);
  }
  return result;
}

const ARABIC_ABJAD_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
const ENGLISH_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function formatListCounter(counter: number, fmt: string, lvlText: string): string {
  if (fmt === 'bullet') return '- ';
  let token = String(counter);
  if (fmt === 'arabicabjad' || fmt === 'arabicalpha') {
    token = ARABIC_ABJAD_LETTERS[counter - 1] || String(counter);
  } else if (fmt === 'lowerletter') {
    token = ENGLISH_LETTERS[counter - 1] || String(counter);
  } else if (fmt === 'upperletter') {
    token = (ENGLISH_LETTERS[counter - 1] || String(counter)).toUpperCase();
  }
  if (lvlText && /%\d+/.test(lvlText)) {
    return `${lvlText.replace(/%\d+/g, token)} `;
  }
  return `${token}) `;
}

/**
 * Extracts a single `<w:p>` paragraph along with rich formatting hints
 * (heading style, bold, highlight, underline, distinct text color, inline highlighted spans).
 */
function parseParagraphXml(
  pXml: string,
  headingStyleIds: Set<string>,
  numberingDefs: Map<string, Map<number, { fmt: string; lvlText: string }>>,
  listCounters: Map<string, number>
): StructuredQuizLine | null {
  const pPrMatch = pXml.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/i);
  const pPr = pPrMatch ? pPrMatch[1] : '';

  const pStyleMatch = pPr.match(/<w:pStyle\b[^>]*w:val="([^"]*)"/i);
  const styleId = pStyleMatch ? pStyleMatch[1] : '';
  const isHeading = isHeadingStyleId(styleId, headingStyleIds);

  const jcMatch = pPr.match(/<w:jc\b[^>]*w:val="([^"]*)"/i);
  const isCenter = Boolean(jcMatch && jcMatch[1].toLowerCase() === 'center');

  // Auto-numbering prefix reconstruction (`<w:numPr>`)
  let autoPrefix = '';
  const numPrMatch = pPr.match(/<w:numPr\b[^>]*>([\s\S]*?)<\/w:numPr>/i);
  if (numPrMatch) {
    const ilvlMatch = numPrMatch[1].match(/<w:ilvl\b[^>]*w:val="([^"]*)"/i);
    const numIdMatch = numPrMatch[1].match(/<w:numId\b[^>]*w:val="([^"]*)"/i);
    const numId = numIdMatch?.[1] || '';
    const ilvl = Number(ilvlMatch?.[1] ?? 0);
    if (numId && numId !== '0') {
      const levels = numberingDefs.get(numId);
      const lvlDef = levels?.get(ilvl);
      if (lvlDef) {
        const counterKey = `${numId}:${ilvl}`;
        const nextCount = (listCounters.get(counterKey) || 0) + 1;
        listCounters.set(counterKey, nextCount);
        // Reset deeper levels when an outer level increments
        for (const k of Array.from(listCounters.keys())) {
          const [kn, kl] = k.split(':');
          if (kn === numId && Number(kl) > ilvl) {
            listCounters.delete(k);
          }
        }
        autoPrefix = formatListCounter(nextCount, lvlDef.fmt, lvlDef.lvlText);
      }
    }
  }

  let totalChars = 0;
  let boldChars = 0;
  let highlightChars = 0;
  let underlineChars = 0;
  let distinctColorChars = 0;
  const inlineCorrectTexts: string[] = [];
  const pieces: string[] = [];

  // Walk `<w:r>` runs and inline `<w:br/>` / `<w:tab/>` in order
  const tokenRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = tokenRe.exec(pXml)) !== null) {
    const full = rm[0];
    if (full.startsWith('<w:br')) {
      pieces.push('\n');
      continue;
    }
    if (full.startsWith('<w:tab')) {
      pieces.push('   ');
      continue;
    }

    const rInner = rm[1] || '';
    const rPrMatch = rInner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i);
    const rPr = rPrMatch ? rPrMatch[1] : '';

    // Extract text & tabs inside this run
    let runText = '';
    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(rInner)) !== null) {
      if (tm[0].startsWith('<w:tab')) runText += '   ';
      else if (tm[0].startsWith('<w:br')) runText += '\n';
      else runText += decodeXmlEntities(tm[1] || '');
    }

    if (!runText) continue;
    pieces.push(runText);

    const trimmedLen = runText.replace(/\s+/g, '').length;
    if (trimmedLen === 0) continue;
    totalChars += trimmedLen;

    const isRunBold =
      /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/i.test(rPr) &&
      !/<w:b\s+w:val="(?:0|false|off)"/i.test(rPr);
    const isRunHighlight =
      /<w:highlight\b[^>]*w:val="(?!none)[^"]+"/i.test(rPr) ||
      /<w:shd\b[^>]*w:fill="(?!auto|FFFFFF|ffffff|000000)[0-9A-Fa-f]{6}"/i.test(rPr);
    const isRunUnderline =
      /<w:u\b[^>]*w:val="(?!none)[^"]+"/i.test(rPr);
    const colorMatch = rPr.match(/<w:color\b[^>]*w:val="([^"]*)"/i);
    const isRunDistinctColor = isDistinctAnswerColor(colorMatch?.[1] ?? null);

    if (isRunBold) boldChars += trimmedLen;
    if (isRunHighlight) highlightChars += trimmedLen;
    if (isRunUnderline) underlineChars += trimmedLen;
    if (isRunDistinctColor) distinctColorChars += trimmedLen;

    if (isRunHighlight || isRunDistinctColor || isRunUnderline) {
      const cleanedSpan = runText.trim();
      if (cleanedSpan.length >= 1) inlineCorrectTexts.push(cleanedSpan);
    }
  }

  let fullText = pieces.join('');
  if (!fullText.replace(/\s+/g, '').trim()) return null;

  // Don't double-prefix if the paragraph already starts with a number or Arabic option letter
  if (
    autoPrefix &&
    !/^\s*(?:[0-9٠-٩]{1,3}\s*[\).:\-–—\/]|[أاإآابجدهو]\s*[\).:\-–—\/]|[\(\[]\s*[أابجدهو]\s*[\)\]])/.test(
      fullText
    )
  ) {
    fullText = `${autoPrefix}${fullText}`;
  }

  const ratio = (n: number) => (totalChars > 0 ? n / totalChars : 0);

  return {
    text: fullText,
    isHeading,
    isCenter,
    isBold: ratio(boldChars) >= 0.75,
    isHighlight: ratio(highlightChars) >= 0.5,
    isUnderline: ratio(underlineChars) >= 0.65,
    hasDistinctColor: ratio(distinctColorChars) >= 0.5,
    inlineCorrectTexts: inlineCorrectTexts.length > 0 ? inlineCorrectTexts : undefined,
  };
}

/**
 * Walks direct top-level elements inside `<w:body>` (paragraphs and tables) in document order.
 */
function extractBodyLines(
  documentXml: string,
  headingStyleIds: Set<string>,
  numberingDefs: Map<string, Map<number, { fmt: string; lvlText: string }>>
): StructuredQuizLine[] {
  const bodyMatch = documentXml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/i);
  const body = bodyMatch ? bodyMatch[1] : documentXml;
  const lines: StructuredQuizLine[] = [];
  const listCounters = new Map<string, number>();

  let pos = 0;
  let tableCounter = 0;

  while (pos < body.length) {
    const nextP = body.indexOf('<w:p', pos);
    const nextTbl = body.indexOf('<w:tbl', pos);

    if (nextP === -1 && nextTbl === -1) break;

    const pickTable = nextTbl !== -1 && (nextP === -1 || nextTbl < nextP);
    if (pickTable) {
      // Ensure tag name is strictly `<w:tbl` followed by space, `>`, or `/`
      const after = body[nextTbl + 6];
      if (after !== '>' && after !== ' ' && after !== '\n' && after !== '\t' && after !== '/') {
        pos = nextTbl + 6;
        continue;
      }
      const tblEnd = findBalancedTagEnd(body, nextTbl, 'w:tbl');
      if (tblEnd === -1) break;
      const tblXml = body.slice(nextTbl, tblEnd);
      pos = tblEnd;

      const tIdx = tableCounter++;
      const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/gi;
      let trMatch: RegExpExecArray | null;
      while ((trMatch = trRe.exec(tblXml)) !== null) {
        const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/gi;
        const cells: string[] = [];
        let tcMatch: RegExpExecArray | null;
        while ((tcMatch = tcRe.exec(trMatch[1])) !== null) {
          const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
          const cellParagraphs: string[] = [];
          let pm: RegExpExecArray | null;
          while ((pm = pRe.exec(tcMatch[1])) !== null) {
            const cellTextPieces: string[] = [];
            const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
            let tm: RegExpExecArray | null;
            while ((tm = tRe.exec(pm[1])) !== null) {
              cellTextPieces.push(decodeXmlEntities(tm[1] || ''));
            }
            const pText = cellTextPieces.join('').replace(/\s+/g, ' ').trim();
            if (pText) cellParagraphs.push(pText);
          }
          if (cellParagraphs.length > 0) {
            cells.push(cellParagraphs.join(' '));
          } else {
            cells.push('');
          }
        }
        if (cells.some((c) => c.length > 0)) {
          lines.push({ text: cells.join(' | '), tableIndex: tIdx, tableCells: cells });
        }
      }
    } else {
      const after = body[nextP + 4];
      if (after !== '>' && after !== ' ' && after !== '\n' && after !== '\t' && after !== '/') {
        pos = nextP + 4;
        continue;
      }
      const pEnd = findBalancedTagEnd(body, nextP, 'w:p');
      if (pEnd === -1) break;
      const pXml = body.slice(nextP, pEnd);
      pos = pEnd;

      const parsed = parseParagraphXml(pXml, headingStyleIds, numberingDefs, listCounters);
      if (!parsed) continue;

      // If a Word paragraph contains soft line breaks (`<w:br/>`), split it into individual lines
      if (parsed.text.includes('\n')) {
        const subLines = parsed.text.split(/\r?\n/);
        for (const sub of subLines) {
          if (!sub.trim()) continue;
          lines.push({ ...parsed, text: sub });
        }
      } else {
        lines.push(parsed);
      }
    }
  }

  return lines;
}

function findBalancedTagEnd(xml: string, startIdx: number, tagName: string): number {
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  let depth = 0;
  let i = startIdx;

  while (i < xml.length) {
    const nextOpen = xml.indexOf(openToken, i);
    const nextClose = xml.indexOf(closeToken, i);

    if (nextClose === -1) return -1;

    if (nextOpen !== -1 && nextOpen < nextClose) {
      const after = xml[nextOpen + openToken.length];
      if (after === '>' || after === ' ' || after === '\n' || after === '\t' || after === '/') {
        const tagEnd = xml.indexOf('>', nextOpen);
        if (tagEnd === -1) return -1;
        if (xml[tagEnd - 1] === '/') {
          // Self-closing tag
          if (depth === 0 && nextOpen === startIdx) {
            return tagEnd + 1;
          }
          i = tagEnd + 1;
          continue;
        }
        depth += 1;
        i = tagEnd + 1;
        continue;
      }
      i = nextOpen + openToken.length;
      continue;
    }

    depth -= 1;
    i = nextClose + closeToken.length;
    if (depth === 0) {
      return i;
    }
  }

  return -1;
}

function isLegacyDocBinary(bytes: Uint8Array, fileName: string): boolean {
  const isOleMagic =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  if (isOleMagic) return true;
  if (/\.doc$/i.test(fileName) && !/\.docx$/i.test(fileName)) return true;
  return false;
}

/**
 * Extracts structured competition questions directly from a Word `.docx` file's raw bytes.
 * Works identically in BOTH browsers (GitHub Pages) AND Node.js (Express server).
 * Automatically skips Word Title/Heading styles, reads Word auto-numbering, tables,
 * and detects bold/highlighted/colored correct answers.
 */
export async function extractQuestionsFromWordBytes(
  bytes: Uint8Array,
  fileName: string
): Promise<SmartImportExtractionResult> {
  if (!bytes || bytes.length === 0) {
    throw new Error('ملف Word فارغ أو غير صالح.');
  }

  if (isLegacyDocBinary(bytes, fileName)) {
    throw new Error(
      'هذا الملف بصيغة Word القديمة (.doc). يرجى فتحه في برنامج Word أو Google Docs وحفظه بصيغة (.docx) ثم رفعه هنا لضمان أعلى دقة استخراج.'
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error(
      'تعذر قراءة ملف Word. تأكد أن الملف بصيغة (.docx) سليمة وغير تالفة أو محمية بكلمة مرور.'
    );
  }

  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('ملف Word المحدد لا يحتوي على مستند نصي صالح (word/document.xml).');
  }

  const documentXml = await docFile.async('string');
  const stylesXml = (await zip.file('word/styles.xml')?.async('string')) ?? null;
  const numberingXml = (await zip.file('word/numbering.xml')?.async('string')) ?? null;

  const headingStyleIds = parseHeadingStyleIds(stylesXml);
  const numberingDefs = parseNumberingDefs(numberingXml);
  const lines = extractBodyLines(documentXml, headingStyleIds, numberingDefs);

  return extractStructuredQuestionsFromLines(lines, 'word_doc', fileName || 'competition.docx');
}

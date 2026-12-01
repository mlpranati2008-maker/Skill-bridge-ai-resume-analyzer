import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';
import { sanitizeExtractedText } from './textSanitizer.ts';

const execFileAsync = promisify(execFile);

export interface PdfExtractionError extends Error {
  code:
    | 'EMPTY_PDF'
    | 'PASSWORD_PROTECTED'
    | 'CORRUPTED_PDF'
    | 'NEEDS_OCR'
    | 'OCR_FAILED'
    | 'UNREADABLE_CONTENT';
  status: number;
  pageCount?: number;
  scannedPages?: number[];
}

function makePdfError(
  code: PdfExtractionError['code'],
  message: string,
  status = 422,
  extra?: { pageCount?: number; scannedPages?: number[] }
): PdfExtractionError {
  const err = new Error(message) as PdfExtractionError;
  err.code = code;
  err.status = status;
  if (extra?.pageCount !== undefined) err.pageCount = extra.pageCount;
  if (extra?.scannedPages) err.scannedPages = extra.scannedPages;
  return err;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function normalizeArtifacts(text: string): string {
  return sanitizeExtractedText(text);
}

function groupItemsIntoLines(items: PositionedTextItem[]): string[] {
  if (items.length === 0) return [];

  // Deduplicate overlapping identical strings (faux-bold layers in Canva/Figma PDFs)
  const deduped: PositionedTextItem[] = [];
  for (const item of items) {
    const isDuplicate = deduped.some(
      (existing) =>
        existing.str === item.str &&
        Math.abs(existing.x - item.x) < 2 &&
        Math.abs(existing.y - item.y) < 2
    );
    if (!isDuplicate) deduped.push(item);
  }

  // Sort top-to-bottom (higher Y first in PDF space), then left-to-right
  deduped.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
    return a.x - b.x;
  });

  const lines: PositionedTextItem[][] = [];
  for (const item of deduped) {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(lastLine[0].y - item.y) <= Math.max(4, item.h * 0.45)) {
      lastLine.push(item);
    } else {
      lines.push([item]);
    }
  }

  return lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    let result = '';
    for (let i = 0; i < line.length; i++) {
      const curr = line[i];
      if (i > 0) {
        const prev = line[i - 1];
        const gap = curr.x - (prev.x + prev.w);
        if (gap > 1.5 && !result.endsWith(' ') && !curr.str.startsWith(' ')) {
          result += ' ';
        }
      }
      result += curr.str;
    }
    return result.trim();
  }).filter(Boolean);
}

function reconstructPageReadingOrder(
  items: PositionedTextItem[],
  pageWidth: number
): string {
  if (items.length === 0) return '';

  // Detect two-column layout: check if items cleanly avoid a central gutter band
  // while both left and right halves hold substantial content
  const midStart = pageWidth * 0.34;
  const midEnd = pageWidth * 0.62;
  let bestSplitX: number | null = null;
  let minCrossings = Infinity;

  for (let candidateX = midStart; candidateX <= midEnd; candidateX += 12) {
    let crossings = 0;
    let leftCount = 0;
    let rightCount = 0;
    for (const it of items) {
      const leftEdge = it.x;
      const rightEdge = it.x + it.w;
      if (leftEdge < candidateX && rightEdge > candidateX + 4) {
        crossings++;
      } else if (rightEdge <= candidateX) {
        leftCount++;
      } else {
        rightCount++;
      }
    }
    if (leftCount >= 8 && rightCount >= 8 && crossings < minCrossings) {
      minCrossings = crossings;
      bestSplitX = candidateX;
    }
  }

  // Only treat as 2-column if very few items cross the gutter (e.g., top name banner only)
  if (bestSplitX !== null && minCrossings <= Math.max(3, Math.floor(items.length * 0.06))) {
    const splitX = bestSplitX;
    const bannerItems: PositionedTextItem[] = [];
    const leftItems: PositionedTextItem[] = [];
    const rightItems: PositionedTextItem[] = [];

    // Find lowest Y of any crossing header item so top header is read before columns
    const crossingItems = items.filter((it) => it.x < splitX && it.x + it.w > splitX + 4);
    const minHeaderY = crossingItems.length > 0 ? Math.min(...crossingItems.map((c) => c.y)) - 2 : Infinity;

    for (const it of items) {
      if (it.y >= minHeaderY && crossingItems.length > 0) {
        bannerItems.push(it);
      } else if (it.x + it.w <= splitX + 6) {
        leftItems.push(it);
      } else {
        rightItems.push(it);
      }
    }

    const bannerLines = groupItemsIntoLines(bannerItems);
    const leftLines = groupItemsIntoLines(leftItems);
    const rightLines = groupItemsIntoLines(rightItems);
    return [...bannerLines, ...leftLines, ...rightLines].join('\n');
  }

  return groupItemsIntoLines(items).join('\n');
}

function deduplicateRepeatedPageArtifacts(pagesText: string[]): string[] {
  if (pagesText.length <= 1) return pagesText;
  const lineCounts = new Map<string, number>();
  for (const page of pagesText) {
    const uniqueLines = new Set(
      page.split('\n').map((l) => l.trim()).filter((l) => l.length > 3 && l.length < 90)
    );
    for (const line of uniqueLines) {
      lineCounts.set(line, (lineCounts.get(line) || 0) + 1);
    }
  }

  return pagesText.map((page, pageIdx) => {
    const lines = page.split('\n');
    return lines
      .filter((line) => {
        const trimmed = line.trim();
        if (!trimmed) return true;
        if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(trimmed)) return false;
        const count = lineCounts.get(trimmed) || 0;
        // Keep the first occurrence on page 0, strip repeated running header/footer on later pages
        if (pageIdx > 0 && count >= pagesText.length && pagesText.length >= 2) {
          return false;
        }
        return true;
      })
      .join('\n');
  });
}

async function runServerOcrOnPages(
  pdfBuffer: Buffer,
  pageNumbers: number[]
): Promise<Map<number, string>> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-ocr-'));
  const inputPdfPath = path.join(tempDir, 'resume.pdf');
  const outputPattern = path.join(tempDir, 'page-%03d.png');
  const pageOcrMap = new Map<number, string>();

  try {
    await fs.writeFile(inputPdfPath, pdfBuffer);

    // Render all pages once with Ghostscript at 200 DPI
    await execFileAsync(
      '/usr/bin/gs',
      [
        '-dSAFER',
        '-dBATCH',
        '-dNOPAUSE',
        '-sDEVICE=png16m',
        '-r200',
        `-sOutputFile=${outputPattern}`,
        inputPdfPath,
      ],
      { timeout: 45000 }
    );

    const worker = await createWorker('eng');
    try {
      for (const pageNum of pageNumbers) {
        const padded = String(pageNum).padStart(3, '0');
        const imgPath = path.join(tempDir, `page-${padded}.png`);
        try {
          await fs.access(imgPath);
        } catch {
          continue;
        }
        const {
          data: { text },
        } = await worker.recognize(imgPath);
        pageOcrMap.set(pageNum, normalizeArtifacts(text || ''));
      }
    } finally {
      await worker.terminate();
    }

    return pageOcrMap;
  } catch (err) {
    console.error('Server OCR pipeline error:', err);
    throw makePdfError(
      'OCR_FAILED',
      'We detected a scanned or image-based PDF, but optical character recognition could not process it. Please ensure the pages are clear and upright, or upload a higher-resolution PDF.',
      422
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export interface PdfExtractionResult {
  pageCount: number;
  extractedText: string;
  extractionMethod: 'text' | 'ocr' | 'hybrid';
  ocrPages: number[];
}

export async function extractTextFromPdfBuffer(
  buffer: Buffer,
  options: { allowOcr: boolean }
): Promise<PdfExtractionResult> {
  if (!buffer || buffer.length === 0) {
    throw makePdfError(
      'EMPTY_PDF',
      'The uploaded PDF file is empty (0 bytes). Please upload a valid resume PDF.',
      400
    );
  }

  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      disableFontFace: true,
      verbosity: 0,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: unknown) {
    const name = (err as { name?: string })?.name || '';
    const msg = err instanceof Error ? err.message : String(err);

    if (name === 'PasswordException' || /password/i.test(msg)) {
      throw makePdfError(
        'PASSWORD_PROTECTED',
        'This PDF is password-protected. Please remove the password lock or export an unlocked PDF copy and upload again.',
        422
      );
    }

    throw makePdfError(
      'CORRUPTED_PDF',
      'This PDF file appears corrupted or uses an invalid structure. Try opening it and saving/printing as a new PDF, then upload again.',
      422
    );
  }

  try {
    const numPages = pdfDoc.numPages;
    if (numPages === 0) {
      throw makePdfError(
        'EMPTY_PDF',
        'This PDF contains zero pages. Please upload a valid resume PDF.',
        422
      );
    }

    const perPageTexts: string[] = [];
    const scannedPages: number[] = [];

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.0 });
      const textContent = await page.getTextContent();

      const positioned: PositionedTextItem[] = [];
      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        if (!str || !str.trim()) continue;
        const tx = item.transform || [1, 0, 0, 1, 0, 0];
        positioned.push({
          str,
          x: Number(tx[4] || 0),
          y: Number(tx[5] || 0),
          w: Math.max(0, Number(item.width || 0)),
          h: Math.abs(Number(tx[3] || 10)),
        });
      }

      const orderedPageText = normalizeArtifacts(
        reconstructPageReadingOrder(positioned, viewport.width)
      );
      const alnumCount = (orderedPageText.match(/[a-zA-Z0-9]/g) || []).length;

      if (alnumCount < 25) {
        scannedPages.push(pageNum);
        perPageTexts.push('');
      } else {
        perPageTexts.push(orderedPageText);
      }
    }

    // If any page lacks selectable text, notify caller or run OCR
    if (scannedPages.length > 0 && !options.allowOcr) {
      throw makePdfError(
        'NEEDS_OCR',
        `Scanned or image-only content detected on ${scannedPages.length} of ${numPages} page(s).`,
        202,
        { pageCount: numPages, scannedPages }
      );
    }

    let extractionMethod: 'text' | 'ocr' | 'hybrid' = 'text';
    if (scannedPages.length > 0) {
      const ocrResults = await runServerOcrOnPages(buffer, scannedPages);
      for (const pageNum of scannedPages) {
        const ocrText = ocrResults.get(pageNum) || '';
        perPageTexts[pageNum - 1] = ocrText;
      }
      extractionMethod = scannedPages.length === numPages ? 'ocr' : 'hybrid';
    }

    const dedupedPages = deduplicateRepeatedPageArtifacts(perPageTexts);
    const combined = normalizeArtifacts(dedupedPages.filter(Boolean).join('\n\n'));
    const totalAlnum = (combined.match(/[a-zA-Z0-9]/g) || []).length;

    if (combined.length < 25 || totalAlnum < 20) {
      throw makePdfError(
        'UNREADABLE_CONTENT',
        'No readable text was found in this PDF, even after OCR scanning. Please verify the PDF is not blank or blurry, or paste your resume text directly.',
        422
      );
    }

    return {
      pageCount: numPages,
      extractedText: combined.slice(0, 24000),
      extractionMethod,
      ocrPages: scannedPages,
    };
  } finally {
    await pdfDoc.cleanup().catch(() => {});
  }
}

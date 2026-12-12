import { execFile } from "node:child_process";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  canonicalizeUrl,
  cleanTextEncoding,
  detectLanguage,
  parseDateSafe,
} from "../../normalization/normalize.js";
import { safeFetch, type SafeFetchOptions } from "../security.js";
import type {
  ExtractedPdfPage,
  FetchResult,
  RawDocument,
  SourceAdapter,
  SourceConfig,
  ValidationResult,
} from "../types.js";

const execFileAsync = promisify(execFile);

export const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

export interface PdfExtractionPayload {
  readonly ok: boolean;
  readonly error?: string;
  readonly totalPages?: number;
  readonly metadata?: {
    readonly title?: string | null;
    readonly author?: string | null;
    readonly creationDate?: string | null;
  };
  readonly ocrAvailable?: boolean;
  readonly ocrPages?: readonly number[];
  readonly unreadablePages?: readonly number[];
  readonly pages?: ReadonlyArray<{
    readonly pageNumber: number;
    readonly sectionHeading: string | null;
    readonly textContent: string;
    readonly tables: unknown[];
    readonly isOcr: boolean;
    readonly extractionQuality: string;
  }>;
}

export function isPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // %PDF-
}

export function validatePdfUpload(params: {
  filename: string;
  mimeType?: string;
  bytes: Uint8Array;
  maxBytes?: number;
}): { ok: boolean; error?: string } {
  const maxBytes = params.maxBytes ?? MAX_PDF_BYTES;
  if (params.bytes.byteLength === 0) {
    return { ok: false, error: "Uploaded PDF is empty" };
  }
  if (params.bytes.byteLength > maxBytes) {
    return { ok: false, error: `PDF exceeds maximum allowed size (${maxBytes} bytes)` };
  }
  const lowerName = params.filename.toLowerCase();
  if (!lowerName.endsWith(".pdf")) {
    return { ok: false, error: `Invalid file extension for PDF upload: ${params.filename}` };
  }
  if (params.mimeType && !params.mimeType.toLowerCase().includes("pdf") && params.mimeType !== "application/octet-stream") {
    return { ok: false, error: `MIME type (${params.mimeType}) disagrees with .pdf extension` };
  }
  if (!isPdfMagicBytes(params.bytes)) {
    return { ok: false, error: "File magic bytes do not match PDF signature (%PDF-); extension/content mismatch" };
  }
  return { ok: true };
}

export async function runPythonPdfExtractor(pdfFilePath: string): Promise<PdfExtractionPayload> {
  const scriptPath = resolve(process.cwd(), "scripts", "pdf_extract.py");
  const pythonCmd = process.env.PYTHON_BIN || "python";

  const { stdout } = await execFileAsync(pythonCmd, [scriptPath, pdfFilePath], {
    timeout: 30_000,
    maxBuffer: 10 * 1024 * 1024,
  });

  const parsed = JSON.parse(stdout) as PdfExtractionPayload;
  return parsed;
}

export async function extractPdfFromBuffer(params: {
  bytes: Uint8Array;
  filename: string;
  sourceId: string;
  originalUrl: string;
  canonicalUrl?: string;
  titleOverride?: string;
  mimeType?: string;
}): Promise<RawDocument> {
  const validation = validatePdfUpload({
    filename: params.filename,
    mimeType: params.mimeType,
    bytes: params.bytes,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const tempDir = join(tmpdir(), "signalbrief-pdf");
  mkdirSync(tempDir, { recursive: true });
  const safeBase = params.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  const tmpFile = join(tempDir, `${Date.now()}-${safeBase}`);
  writeFileSync(tmpFile, params.bytes);

  try {
    const extracted = await runPythonPdfExtractor(tmpFile);
    if (!extracted.ok || !extracted.pages) {
      throw new Error(extracted.error || "PDF extraction failed");
    }

    const pages: ExtractedPdfPage[] = extracted.pages.map((p) => ({
      pageNumber: p.pageNumber,
      sectionHeading: p.sectionHeading,
      textContent: cleanTextEncoding(p.textContent).text,
      tables: p.tables ?? [],
      isOcr: p.isOcr,
      extractionQuality: p.extractionQuality,
    }));

    const combinedText = pages
      .filter((p) => p.textContent.length > 0)
      .map((p) => `[Page ${p.pageNumber}${p.sectionHeading ? ` — ${p.sectionHeading}` : ""}]\n${p.textContent}`)
      .join("\n\n");

    const title = cleanTextEncoding(
      params.titleOverride || extracted.metadata?.title || params.filename,
    ).text;
    const author = extracted.metadata?.author ? cleanTextEncoding(extracted.metadata.author).text : null;
    const publishedAt = parseDateSafe(extracted.metadata?.creationDate ?? null);
    const lang = detectLanguage(`${title}\n${combinedText}`);

    const unreadable = extracted.unreadablePages ?? [];
    const ocrPages = extracted.ocrPages ?? [];

    let extractionStatus: RawDocument["extractionStatus"] = "success";
    let extractionQuality: RawDocument["extractionQuality"] = "high";

    if (combinedText.length === 0) {
      extractionStatus = unreadable.length > 0 ? "scanned_no_text" : "empty";
      extractionQuality = "unavailable";
    } else if (ocrPages.length > 0) {
      extractionStatus = unreadable.length > 0 ? "partial" : "success";
      extractionQuality = "ocr_imperfect";
    } else if (unreadable.length > 0) {
      extractionStatus = "partial";
      extractionQuality = "medium";
    }

    return {
      sourceId: params.sourceId,
      originalUrl: params.originalUrl,
      canonicalUrl: params.canonicalUrl ?? params.originalUrl,
      title,
      bodyText: combinedText,
      originalLanguage: lang.language === "unknown" ? "en" : lang.language,
      author,
      publishedAt,
      fetchedAt: new Date().toISOString(),
      contentType: "application/pdf",
      extractionStatus,
      extractionQuality,
      isPaywalled: false,
      metadata: {
        filename: params.filename,
        totalPages: extracted.totalPages ?? pages.length,
        ocrAvailable: extracted.ocrAvailable ?? false,
        ocrPages,
        unreadablePages: unreadable,
        pdfMetadata: extracted.metadata ?? {},
      },
      pages,
    };
  } finally {
    try {
      unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

export class PdfAdapter implements SourceAdapter {
  readonly type = "pdf";
  private readonly fetchOptions: SafeFetchOptions;

  constructor(fetchOptions: SafeFetchOptions = {}) {
    this.fetchOptions = fetchOptions;
  }

  async validate(config: SourceConfig): Promise<ValidationResult> {
    const errors: string[] = [];
    try {
      const u = new URL(config.url);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        errors.push("PDF URL must use http or https");
      }
    } catch {
      errors.push("Invalid PDF URL");
    }
    return { valid: errors.length === 0, errors };
  }

  async fetch(config: SourceConfig): Promise<FetchResult> {
    try {
      const res = await safeFetch(config.url, {
        ...this.fetchOptions,
        maxBytes: MAX_PDF_BYTES,
      });

      if (res.status < 200 || res.status >= 300) {
        return {
          ok: false,
          notModified: false,
          httpStatus: res.status,
          documents: [],
          error: `HTTP ${res.status} fetching PDF`,
        };
      }

      const contentType = res.headers.get("content-type") ?? undefined;
      const doc = await extractPdfFromBuffer({
        bytes: res.body,
        filename: res.finalUrl.split("/").pop()?.split("?")[0] || "document.pdf",
        sourceId: config.id,
        originalUrl: config.url,
        canonicalUrl: canonicalizeUrl(res.finalUrl),
        mimeType: contentType,
      });

      return {
        ok: true,
        notModified: false,
        httpStatus: res.status,
        documents: [doc],
      };
    } catch (error) {
      return {
        ok: false,
        notModified: false,
        documents: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

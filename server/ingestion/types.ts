export interface SourceConfig {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly sourceType: string;
  readonly url: string;
  readonly feedUrl?: string | null;
  readonly language?: string;
  readonly etag?: string | null;
  readonly lastModified?: string | null;
  readonly lastCursor?: string | null;
  readonly pollIntervalMinutes?: number;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export interface ExtractedPdfPage {
  readonly pageNumber: number;
  readonly sectionHeading: string | null;
  readonly textContent: string;
  readonly tables: unknown[];
  readonly isOcr: boolean;
  readonly extractionQuality: string;
}

export interface RawDocument {
  readonly sourceId: string;
  readonly originalUrl: string;
  readonly canonicalUrl: string;
  readonly title: string;
  readonly bodyText: string;
  readonly originalLanguage: string;
  readonly author: string | null;
  readonly publishedAt: string | null;
  readonly fetchedAt: string;
  readonly contentType: string;
  readonly extractionStatus: "success" | "partial" | "paywalled" | "scanned_no_text" | "empty" | "failed";
  readonly extractionQuality: "high" | "medium" | "low" | "ocr_imperfect" | "unavailable";
  readonly isPaywalled: boolean;
  readonly isUserSupplied?: boolean;
  readonly metadata: Record<string, unknown>;
  readonly pages?: readonly ExtractedPdfPage[];
}

export interface FetchResult {
  readonly ok: boolean;
  readonly notModified: boolean;
  readonly httpStatus?: number;
  readonly etag?: string | null;
  readonly lastModified?: string | null;
  readonly nextCursor?: string | null;
  readonly documents: readonly RawDocument[];
  readonly error?: string;
}

export interface SourceAdapter {
  readonly type: string;
  validate(config: SourceConfig): Promise<ValidationResult>;
  fetch(config: SourceConfig, cursor?: string): Promise<FetchResult>;
}

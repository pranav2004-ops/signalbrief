"""
SignalBrief PDF page extraction and optional OCR helper using PyMuPDF (fitz).
Reads a local PDF path passed as argv[1] and emits structured JSON to stdout.
Never performs network requests; handles scanned/image-only pages gracefully.
"""
import json
import os
import re
import sys

def extract_pdf(pdf_path: str) -> dict:
    try:
        import fitz  # PyMuPDF
    except ImportError as exc:
        return {
            "ok": False,
            "error": f"PyMuPDF (fitz) is not installed: {exc}",
            "pages": [],
        }

    if not os.path.isfile(pdf_path):
        return {"ok": False, "error": f"File not found: {pdf_path}", "pages": []}

    doc = fitz.open(pdf_path)
    pages_out = []
    unreadable_pages = []
    ocr_pages = []

    tesseract_cmd = os.environ.get("TESSERACT_PATH", "").strip()
    ocr_available = False
    pytesseract = None
    if tesseract_cmd and os.path.isfile(tesseract_cmd):
        try:
            import pytesseract as _pt
            from PIL import Image
            _pt.pytesseract.tesseract_cmd = tesseract_cmd
            pytesseract = _pt
            ocr_available = True
        except Exception:
            ocr_available = False

    for idx in range(len(doc)):
        page = doc[idx]
        page_num = idx + 1
        raw_text = page.get_text("text") or ""
        text = raw_text.strip()
        is_ocr = False
        quality = "high"

        # Extract tables if PyMuPDF find_tables is available
        tables = []
        try:
            tab_finder = page.find_tables()
            for tab in tab_finder.tables:
                extracted_rows = tab.extract()
                if extracted_rows:
                    tables.append(extracted_rows)
        except Exception:
            tables = []

        if len(text) < 20:
            # Potentially scanned or image-only page
            images = page.get_images(full=True)
            if images and ocr_available and pytesseract is not None:
                try:
                    pix = page.get_pixmap(dpi=200)
                    from PIL import Image
                    import io
                    img = Image.open(io.BytesIO(pix.tobytes("png")))
                    ocr_text = (pytesseract.image_to_string(img) or "").strip()
                    if ocr_text:
                        text = ocr_text
                        is_ocr = True
                        quality = "ocr_imperfect"
                        ocr_pages.append(page_num)
                except Exception:
                    quality = "unreadable_scanned"
                    unreadable_pages.append(page_num)
            else:
                if images:
                    quality = "scanned_no_text"
                    unreadable_pages.append(page_num)
                elif not text:
                    quality = "empty"
                    unreadable_pages.append(page_num)

        # Heuristic first heading extraction
        heading = None
        for line in text.splitlines():
            clean_line = line.strip()
            if 4 <= len(clean_line) <= 120 and (
                re.match(r"^(section|clause|chapter|annex|part|\d+\.\d+)", clean_line, re.I)
                or clean_line.isupper()
            ):
                heading = clean_line
                break

        pages_out.append(
            {
                "pageNumber": page_num,
                "sectionHeading": heading,
                "textContent": text,
                "tables": tables,
                "isOcr": is_ocr,
                "extractionQuality": quality,
            }
        )

    metadata = doc.metadata or {}
    total_pages = len(doc)
    doc.close()

    return {
        "ok": True,
        "totalPages": total_pages,
        "metadata": {
            "title": metadata.get("title") or None,
            "author": metadata.get("author") or None,
            "creationDate": metadata.get("creationDate") or None,
        },
        "ocrAvailable": ocr_available,
        "ocrPages": ocr_pages,
        "unreadablePages": unreadable_pages,
        "pages": pages_out,
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Usage: pdf_extract.py <path>"}))
        sys.exit(1)
    result = extract_pdf(sys.argv[1])
    print(json.dumps(result, ensure_ascii=False))

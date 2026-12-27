"""Read a bounded resume from stdin. Only plain text crosses the process boundary."""
import io
import json
import sys
import zipfile


def extract(data, kind):
    if not data:
        return {"error": "This file is empty."}
    if kind == 'pdf' and data.startswith(b'%PDF-'):
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data), strict=True)
        if reader.is_encrypted:
            return {"error": "Unlock the PDF before uploading it."}
        if len(reader.pages) > 12:
            return {"error": "Use a PDF with at most 12 pages."}
        text = '\n'.join(page.extract_text() for page in reader.pages)
        if not text.strip():
            return {"error": "No selectable text. For scanned PDFs, use a searchable PDF."}
    elif kind == 'docx' and data.startswith(b'PK\x03\x04'):
        from lxml import etree
        with zipfile.ZipFile(io.BytesIO(data)) as doc:
            if len(doc.infolist()) > 1000 or '[Content_Types].xml' not in doc.namelist():
                raise ValueError()
            if any(name.lower().endswith('vbaproject.bin') for name in doc.namelist()):
                raise ValueError()
            info = doc.getinfo('word/document.xml')
            if info.file_size > 4_000_000:
                raise ValueError()
            xml = doc.read(info)
        parser = etree.XMLParser(resolve_entities=False, load_dtd=False, no_network=True, huge_tree=False)
        root = etree.fromstring(xml, parser)
        if root.getroottree().docinfo.doctype or etree.QName(root).localname != 'document':
            raise ValueError()
        text = '\n'.join(''.join(t.text or '' for t in p.iter('{*}t')) for p in root.iter('{*}p'))
    else:
        raise ValueError()
    text = '\n'.join(' '.join(line.split()) for line in text.splitlines() if line.strip())
    if not text:
        return {"error": "No readable text was found. Upload a document with selectable text."}
    return {"text": text[:15000], "truncated": len(text) > 15000}


if __name__ == '__main__':
    try:
        result = extract(sys.stdin.buffer.read(5 * 1024 * 1024 + 1), sys.argv[1])
    except ImportError:
        result = {"error": "Local parser unavailable. Install the resume dependencies."}
    except Exception:
        result = {"error": "Cannot read this file. Check the format."}
    print(json.dumps(result, ensure_ascii=True))

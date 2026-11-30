import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ImportProgressEvent, ImportReport, SlideRecord } from '../types/pharma';

// Bundle PDF.js worker locally with Vite (zero external CDN requests)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function generateId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function stripExt(name: string): string {
  return name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export async function createThumbnailFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxWidth = 480,
): Promise<Blob> {
  const scale = Math.min(1, maxWidth / sourceCanvas.width);
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = w;
  thumbCanvas.height = h;
  const ctx = thumbCanvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
  }
  return await new Promise<Blob>((resolve, reject) => {
    thumbCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Thumbnail generation failed'))),
      'image/webp',
      0.82,
    );
  });
}

async function createThumbnailFromImageBlob(blob: Blob): Promise<{
  thumbnailBlob: Blob;
  width: number;
  height: number;
}> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image file.'));
      el.src = url;
    });

    const width = img.naturalWidth || 1920;
    const height = img.naturalHeight || 1200;
    const scale = Math.min(1, 480 / width);
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = Math.max(1, Math.round(width * scale));
    thumbCanvas.height = Math.max(1, Math.round(height * scale));
    const ctx = thumbCanvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
    }

    const thumbnailBlob = await new Promise<Blob>((resolve, reject) => {
      thumbCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode thumbnail'))),
        'image/webp',
        0.82,
      );
    });

    return { thumbnailBlob, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function importImageFile(
  file: File,
  productId: string,
  sortOrder: number,
): Promise<SlideRecord> {
  const { thumbnailBlob, width, height } = await createThumbnailFromImageBlob(file);
  return {
    id: generateId('slide'),
    productId,
    sortOrder,
    title: stripExt(file.name) || `Slide ${sortOrder + 1}`,
    sourceType: 'image',
    originalFileName: file.name,
    mimeType: file.type || 'image/png',
    width,
    height,
    imageBlob: file.slice(0, file.size, file.type || 'image/png'),
    thumbnailBlob,
    createdAt: new Date().toISOString(),
  };
}

async function importPdfFile(
  file: File,
  productId: string,
  startingSortOrder: number,
  onProgress?: (ev: ImportProgressEvent) => void,
): Promise<SlideRecord[]> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const baseTitle = stripExt(file.name) || 'PDF Document';
  const slides: SlideRecord[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    onProgress?.({
      fileName: file.name,
      stage: `Rendering PDF page ${pageNum} of ${pdf.numPages}`,
      current: pageNum,
      total: pdf.numPages,
    });

    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    // Target crisp 1920px wide tablet rendering while avoiding excessive RAM usage
    const targetScale = Math.min(2.4, Math.max(1.25, 1920 / Math.max(baseViewport.width, 1)));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      page.cleanup();
      continue;
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const imageBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Failed to render PDF page ${pageNum}`))),
        'image/webp',
        0.92,
      );
    });
    const thumbnailBlob = await createThumbnailFromCanvas(canvas, 480);

    slides.push({
      id: generateId('slide'),
      productId,
      sortOrder: startingSortOrder + (pageNum - 1),
      title: pdf.numPages === 1 ? baseTitle : `${baseTitle} — Page ${pageNum}`,
      sourceType: 'pdf-page',
      originalFileName: file.name,
      mimeType: 'image/webp',
      width: canvas.width,
      height: canvas.height,
      imageBlob,
      thumbnailBlob,
      createdAt: new Date().toISOString(),
    });

    // Release page & canvas memory immediately for tablet stability
    page.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }

  await pdf.cleanup();
  await loadingTask.destroy();
  return slides;
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const all = root.getElementsByTagName('*');
  const result: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) {
      result.push(all[i]);
    }
  }
  return result;
}

function getFirstByLocalName(root: Document | Element, localName: string): Element | null {
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) {
      return all[i];
    }
  }
  return null;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${line} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

const STANDARD_FONTS = new Set([
  'arial',
  'calibri',
  'helvetica',
  'manrope',
  'hanken grotesk',
  'sans-serif',
  'serif',
  'times new roman',
  'verdana',
  'georgia',
  'segoe ui',
  'tahoma',
  'trebuchet ms',
  'cambria',
  'candara',
  'corbel',
  '+mj-lt',
  '+mn-lt',
]);

async function importPptxFile(
  file: File,
  productId: string,
  startingSortOrder: number,
  onProgress?: (ev: ImportProgressEvent) => void,
): Promise<{ slides: SlideRecord[]; warnings: { fileName: string; slideIndex?: number; message: string }[] }> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const parser = new DOMParser();
  const warnings: { fileName: string; slideIndex?: number; message: string }[] = [];

  const presXmlText = await zip.file('ppt/presentation.xml')?.async('text');
  const presRelsText = await zip.file('ppt/_rels/presentation.xml.rels')?.async('text');
  if (!presXmlText || !presRelsText) {
    throw new Error('Invalid PPTX archive: missing presentation.xml or relationships.');
  }

  const presDoc = parser.parseFromString(presXmlText, 'application/xml');
  const relsDoc = parser.parseFromString(presRelsText, 'application/xml');

  // Slide size in EMUs (default 16:9 -> 12192000 x 6858000)
  const sldSzEl = getFirstByLocalName(presDoc, 'sldSz');
  const slideCx = Number(sldSzEl?.getAttribute('cx')) || 12192000;
  const slideCy = Number(sldSzEl?.getAttribute('cy')) || 6858000;

  // Map rId -> target slide path
  const relMap = new Map<string, string>();
  for (const rel of getElementsByLocalName(relsDoc, 'Relationship')) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (id && target) {
      relMap.set(id, target.startsWith('/') ? target.slice(1) : `ppt/${target.replace(/^(\.\.\/)+/, '')}`);
    }
  }

  // Exact slide order from ppt/presentation.xml (never alphabetical)
  const sldIdEls = getElementsByLocalName(presDoc, 'sldId');
  const orderedSlidePaths: string[] = [];
  for (const el of sldIdEls) {
    const rId =
      el.getAttribute('r:id') ||
      el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    if (rId && relMap.has(rId)) {
      orderedSlidePaths.push(relMap.get(rId)!);
    }
  }

  if (orderedSlidePaths.length === 0) {
    throw new Error('No slides found inside the PPTX presentation.');
  }

  const canvasW = 1920;
  const canvasH = Math.max(720, Math.round((canvasW * slideCy) / slideCx));
  const scaleX = canvasW / slideCx;
  const scaleY = canvasH / slideCy;
  const baseTitle = stripExt(file.name) || 'Presentation';
  const slides: SlideRecord[] = [];

  for (let i = 0; i < orderedSlidePaths.length; i++) {
    const slidePath = orderedSlidePaths[i];
    const slideNum = i + 1;
    onProgress?.({
      fileName: file.name,
      stage: `Converting PPTX slide ${slideNum} of ${orderedSlidePaths.length} offline`,
      current: slideNum,
      total: orderedSlidePaths.length,
    });

    const slideXmlText = await zip.file(slidePath)?.async('text');
    if (!slideXmlText) continue;

    const slideDoc = parser.parseFromString(slideXmlText, 'application/xml');
    const slideWarnings: string[] = [];

    // Identify unsupported PPTX features explicitly
    if (getElementsByLocalName(slideDoc, 'timing').length > 0) {
      slideWarnings.push('PowerPoint animations detected and flattened to static high-res slide.');
    }
    if (getElementsByLocalName(slideDoc, 'transition').length > 0) {
      slideWarnings.push('Slide transition effect replaced with smooth horizontal swipe.');
    }
    if (
      getElementsByLocalName(slideDoc, 'videoFile').length > 0 ||
      getElementsByLocalName(slideDoc, 'audioFile').length > 0
    ) {
      slideWarnings.push('Embedded audio/video is unsupported in offline static slide conversion.');
    }
    if (getElementsByLocalName(slideDoc, 'relIds').length > 0) {
      slideWarnings.push('SmartArt diagram detected; verify layout fidelity or pre-export via PDF/PNG.');
    }

    // Detect custom non-standard fonts
    const customFonts = new Set<string>();
    for (const latin of getElementsByLocalName(slideDoc, 'latin')) {
      const typeface = latin.getAttribute('typeface');
      if (typeface && !STANDARD_FONTS.has(typeface.toLowerCase())) {
        customFonts.add(typeface);
      }
    }
    if (customFonts.size > 0) {
      slideWarnings.push(
        `Custom font(s) substituted with clinical sans-serif: ${Array.from(customFonts).slice(0, 3).join(', ')}.`,
      );
    }

    // Load slide relationships for embedded images
    const slideFileName = slidePath.split('/').pop()!;
    const slideRelsPath = `ppt/slides/_rels/${slideFileName}.rels`;
    const slideRelsText = await zip.file(slideRelsPath)?.async('text');
    const slideRelMap = new Map<string, string>();
    if (slideRelsText) {
      const sRelDoc = parser.parseFromString(slideRelsText, 'application/xml');
      for (const rel of getElementsByLocalName(sRelDoc, 'Relationship')) {
        const id = rel.getAttribute('Id');
        const target = rel.getAttribute('Target');
        if (id && target) {
          const normalized = target.replace(/^(\.\.\/)+/, 'ppt/');
          slideRelMap.set(id, normalized.startsWith('ppt/') ? normalized : `ppt/slides/${normalized}`);
        }
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d')!;

    // Background fill detection
    let bgHex = '#ffffff';
    const bgEl = getFirstByLocalName(slideDoc, 'bg');
    if (bgEl) {
      const srgb = getFirstByLocalName(bgEl, 'srgbClr');
      const val = srgb?.getAttribute('val');
      if (val && /^[0-9a-fA-F]{6}$/.test(val)) {
        bgHex = `#${val}`;
      }
    }
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Draw subtle clinical header accent strip when background is white
    if (bgHex.toLowerCase() === '#ffffff') {
      ctx.fillStyle = '#064e3b';
      ctx.fillRect(0, 0, canvasW, 10);
    }

    // 1. Render embedded pictures (p:pic) at their native EMU coordinates
    const pics = getElementsByLocalName(slideDoc, 'pic');
    for (const pic of pics) {
      const blip = getFirstByLocalName(pic, 'blip');
      const embedId =
        blip?.getAttribute('r:embed') ||
        blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
      const mediaPath = embedId ? slideRelMap.get(embedId) : null;
      const mediaFile = mediaPath ? zip.file(mediaPath) : null;
      if (!mediaFile) continue;

      const xfrm = getFirstByLocalName(pic, 'xfrm');
      const off = xfrm ? getFirstByLocalName(xfrm, 'off') : null;
      const ext = xfrm ? getFirstByLocalName(xfrm, 'ext') : null;

      const x = (Number(off?.getAttribute('x')) || 0) * scaleX;
      const y = (Number(off?.getAttribute('y')) || 0) * scaleY;
      const w = (Number(ext?.getAttribute('cx')) || slideCx * 0.5) * scaleX;
      const h = (Number(ext?.getAttribute('cy')) || slideCy * 0.5) * scaleY;

      try {
        const mediaBlob = await mediaFile.async('blob');
        const imgUrl = URL.createObjectURL(mediaBlob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Image decode failed'));
            el.src = imgUrl;
          });
          ctx.drawImage(img, x, y, w, h);
        } finally {
          URL.revokeObjectURL(imgUrl);
        }
      } catch {
        slideWarnings.push('One embedded graphic could not be decoded and was skipped.');
      }
    }

    // 2. Render text shapes (p:sp) in z-order
    let extractedSlideTitle = '';
    const shapes = getElementsByLocalName(slideDoc, 'sp');
    let fallbackCursorY = 120;

    for (const sp of shapes) {
      const txBody = getFirstByLocalName(sp, 'txBody');
      if (!txBody) continue;

      const xfrm = getFirstByLocalName(sp, 'xfrm');
      const off = xfrm ? getFirstByLocalName(xfrm, 'off') : null;
      const ext = xfrm ? getFirstByLocalName(xfrm, 'ext') : null;

      const hasCoords = Boolean(off && ext);
      const boxX = hasCoords ? Number(off!.getAttribute('x')) * scaleX : 110;
      const boxY = hasCoords ? Number(off!.getAttribute('y')) * scaleY : fallbackCursorY;
      const boxW = hasCoords ? Math.max(200, Number(ext!.getAttribute('cx')) * scaleX) : canvasW - 220;
      const boxH = hasCoords ? Number(ext!.getAttribute('cy')) * scaleY : 260;

      // Optional solid shape fill
      const spPr = getFirstByLocalName(sp, 'spPr');
      const solidFill = spPr ? getFirstByLocalName(spPr, 'solidFill') : null;
      const fillClr = solidFill ? getFirstByLocalName(solidFill, 'srgbClr')?.getAttribute('val') : null;
      if (fillClr && /^[0-9a-fA-F]{6}$/.test(fillClr) && hasCoords) {
        ctx.fillStyle = `#${fillClr}`;
        ctx.fillRect(boxX, boxY, boxW, boxH);
      }

      const phEl = getFirstByLocalName(sp, 'ph');
      const phType = phEl?.getAttribute('type') ?? '';
      const isTitlePlaceholder = phType === 'title' || phType === 'ctrTitle';

      const paragraphs = getElementsByLocalName(txBody, 'p');
      let cursorY = boxY + 12;

      for (const p of paragraphs) {
        const runs = getElementsByLocalName(p, 'r');
        const fullText = runs
          .map((r) => getFirstByLocalName(r, 't')?.textContent ?? '')
          .join('')
          .trim();
        if (!fullText) {
          cursorY += 20;
          continue;
        }

        if (!extractedSlideTitle && (isTitlePlaceholder || fullText.length <= 72)) {
          extractedSlideTitle = fullText;
        }

        // Determine font size & color from first run
        const firstRPr = runs[0] ? getFirstByLocalName(runs[0], 'rPr') : null;
        const szAttr = Number(firstRPr?.getAttribute('sz')); // hundredths of a point
        const ptSize = szAttr ? szAttr / 100 : isTitlePlaceholder ? 36 : 22;
        const pxSize = Math.max(22, Math.min(84, Math.round(ptSize * (canvasW / 960))));
        const isBold = isTitlePlaceholder || firstRPr?.getAttribute('b') === '1';

        const rClr = firstRPr ? getFirstByLocalName(firstRPr, 'srgbClr')?.getAttribute('val') : null;
        const isDarkBg = bgHex.toLowerCase() !== '#ffffff' && bgHex.toLowerCase() !== '#f7f9fb';
        const textColor =
          rClr && /^[0-9a-fA-F]{6}$/.test(rClr)
            ? `#${rClr}`
            : isTitlePlaceholder
              ? isDarkBg
                ? '#ffffff'
                : '#064e3b'
              : isDarkBg
                ? '#f1f5f9'
                : '#191c1e';

        ctx.fillStyle = textColor;
        ctx.font = `${isBold ? '700' : '400'} ${pxSize}px Manrope, "Hanken Grotesk", sans-serif`;
        ctx.textBaseline = 'top';

        const lines = wrapCanvasText(ctx, fullText, boxW - 24);
        for (const line of lines) {
          ctx.fillText(line, boxX + 12, cursorY);
          cursorY += Math.round(pxSize * 1.35);
        }
        cursorY += 10;
      }

      if (!hasCoords) {
        fallbackCursorY = Math.max(fallbackCursorY + 120, cursorY + 24);
      }
    }

    // 3. Render simple tables (a:tbl) if present
    const tables = getElementsByLocalName(slideDoc, 'tbl');
    for (const tbl of tables) {
      const rows = getElementsByLocalName(tbl, 'tr');
      if (rows.length === 0) continue;
      const tblX = 110;
      let tblY = Math.max(240, fallbackCursorY);
      const tblW = canvasW - 220;
      const rowH = 68;
      rows.slice(0, 8).forEach((row, rIdx) => {
        const cells = getElementsByLocalName(row, 'tc');
        const colW = tblW / Math.max(1, cells.length);
        cells.forEach((cell, cIdx) => {
          ctx.fillStyle = rIdx === 0 ? '#064e3b' : rIdx % 2 === 0 ? '#f2f4f6' : '#ffffff';
          ctx.fillRect(tblX + cIdx * colW, tblY, colW, rowH);
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(tblX + cIdx * colW, tblY, colW, rowH);
          const cellText = getElementsByLocalName(cell, 't')
            .map((t) => t.textContent ?? '')
            .join(' ')
            .trim();
          ctx.fillStyle = rIdx === 0 ? '#ffffff' : '#191c1e';
          ctx.font = `${rIdx === 0 ? '700' : '400'} 22px "Hanken Grotesk", sans-serif`;
          ctx.textBaseline = 'middle';
          ctx.fillText(cellText.slice(0, 38), tblX + cIdx * colW + 16, tblY + rowH / 2);
        });
        tblY += rowH;
      });
    }

    // Slide number footer
    ctx.fillStyle = '#64748b';
    ctx.font = '600 18px "Hanken Grotesk", sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Pharma Detailing · ${baseTitle}`, 64, canvasH - 28);
    ctx.textAlign = 'right';
    ctx.fillText(`Slide ${slideNum} / ${orderedSlidePaths.length}`, canvasW - 64, canvasH - 28);
    ctx.textAlign = 'left';

    const imageBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Failed to render PPTX slide ${slideNum}`))),
        'image/webp',
        0.92,
      );
    });
    const thumbnailBlob = await createThumbnailFromCanvas(canvas, 480);

    slides.push({
      id: generateId('slide'),
      productId,
      sortOrder: startingSortOrder + i,
      title: extractedSlideTitle || `${baseTitle} — Slide ${slideNum}`,
      sourceType: 'pptx-slide',
      originalFileName: file.name,
      mimeType: 'image/webp',
      width: canvasW,
      height: canvasH,
      imageBlob,
      thumbnailBlob,
      warnings: slideWarnings.length > 0 ? slideWarnings : undefined,
      createdAt: new Date().toISOString(),
    });

    for (const msg of slideWarnings) {
      warnings.push({ fileName: file.name, slideIndex: slideNum, message: msg });
    }

    canvas.width = 0;
    canvas.height = 0;
  }

  return { slides, warnings };
}

export async function importMediaFilesOffline(
  files: FileList | File[],
  productId: string,
  startingSortOrder: number,
  onProgress?: (ev: ImportProgressEvent) => void,
): Promise<ImportReport> {
  const fileArray = Array.from(files);
  const slidesAdded: SlideRecord[] = [];
  const warnings: { fileName: string; slideIndex?: number; message: string }[] = [];
  let nextSortOrder = startingSortOrder;

  for (const file of fileArray) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isImage =
      ['jpg', 'jpeg', 'png', 'webp'].includes(ext) || file.type.startsWith('image/');
    const isPdf = ext === 'pdf' || file.type === 'application/pdf';
    const isPptx =
      ext === 'pptx' ||
      file.type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

    if (isImage) {
      onProgress?.({
        fileName: file.name,
        stage: 'Processing high-resolution image locally',
        current: 1,
        total: 1,
      });
      const slide = await importImageFile(file, productId, nextSortOrder);
      slidesAdded.push(slide);
      nextSortOrder += 1;
    } else if (isPdf) {
      const pdfSlides = await importPdfFile(file, productId, nextSortOrder, onProgress);
      slidesAdded.push(...pdfSlides);
      nextSortOrder += pdfSlides.length;
    } else if (isPptx) {
      const result = await importPptxFile(file, productId, nextSortOrder, onProgress);
      slidesAdded.push(...result.slides);
      warnings.push(...result.warnings);
      nextSortOrder += result.slides.length;
    } else {
      warnings.push({
        fileName: file.name,
        message: `Unsupported format (.${ext || 'unknown'}). Supported formats: JPG, JPEG, PNG, WEBP, PDF, PPTX.`,
      });
    }
  }

  return { slidesAdded, warnings };
}

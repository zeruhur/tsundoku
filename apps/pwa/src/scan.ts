import { h } from './dom';

/**
 * Barcode scanning (SPEC 7.6): the camera through `getUserMedia`, decoded
 * with `BarcodeDetector` where the browser has it, otherwise with ZXing,
 * loaded only then. A scanned ISBN goes through the same lookup as
 * `tsdku add --isbn`.
 */

/**
 * The ISBN-13 in a scanned book barcode: an EAN-13 starting with 978 or 979
 * with a valid check digit. A 2 or 5 digit add-on (the price, on some
 * books) is dropped. Anything else is not an ISBN.
 */
export function isbnFromBarcode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const ean = digits.length === 15 || digits.length === 18 ? digits.slice(0, 13) : digits;
  if (ean.length !== 13 || !/^97[89]/.test(ean)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(ean[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(ean[12]) ? ean : null;
}

/** One decode attempt on the current video frame: the raw text, or null. */
type Decoder = (video: HTMLVideoElement) => Promise<string | null>;

interface NativeDetector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: { new (opts: { formats: string[] }): NativeDetector; getSupportedFormats(): Promise<string[]> };
  }
}

async function nativeDecoder(): Promise<Decoder | null> {
  const BD = window.BarcodeDetector;
  if (!BD) return null;
  try {
    if (!(await BD.getSupportedFormats()).includes('ean_13')) return null;
    const detector = new BD({ formats: ['ean_13'] });
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

async function zxingDecoder(): Promise<Decoder> {
  const { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatOneDReader, RGBLuminanceSource } = await import('@zxing/library');
  const hints = new Map<number, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]],
    [DecodeHintType.TRY_HARDER, true],
  ]);
  const reader = new MultiFormatOneDReader(hints as never);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (video) => {
    const w = video.videoWidth;
    const hgt = video.videoHeight;
    if (!w || !hgt) return null;
    // A band across the middle of the frame, where the barcode is aimed.
    const top = Math.floor(hgt * 0.3);
    const bandH = Math.floor(hgt * 0.4);
    canvas.width = w;
    canvas.height = bandH;
    ctx.drawImage(video, 0, top, w, bandH, 0, 0, w, bandH);
    const rgba = ctx.getImageData(0, 0, w, bandH).data;
    const lum = new Uint8ClampedArray(w * bandH);
    for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = (rgba[i]! * 77 + rgba[i + 1]! * 150 + rgba[i + 2]! * 29) >> 8;
    try {
      return reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, w, bandH))), hints as never).getText();
    } catch {
      return null; // nothing found in this frame
    }
  };
}

/** True when the browser can open a camera at all. */
export function canScan(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

/**
 * Opens the camera in an overlay and resolves with the first ISBN read, or
 * null when the user closes it. Barcodes that are not ISBNs are ignored.
 */
export function scanIsbn(): Promise<string | null> {
  return new Promise((resolve) => {
    const video = h('video', { class: 'scan-video', playsinline: true, muted: true, autoplay: true });
    const status = h('p', { class: 'scan-status', role: 'status' }, 'Starting the camera...');
    let stream: MediaStream | null = null;
    let done = false;
    const finish = (isbn: string | null) => {
      if (done) return;
      done = true;
      stream?.getTracks().forEach((t) => t.stop());
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      resolve(isbn);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(null);
    };
    const overlay = h(
      'div',
      { class: 'scan-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Scan a barcode' },
      h('div', { class: 'scan-frame' }, video, h('div', { class: 'scan-aim', 'aria-hidden': 'true' })),
      status,
      h('button', { type: 'button', class: 'button', onclick: () => finish(null) }, 'Close'),
    );
    document.body.append(overlay);
    document.addEventListener('keydown', onKey);

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      } catch (e) {
        status.textContent = e instanceof DOMException && e.name === 'NotAllowedError' ? 'The camera was not allowed. Type the ISBN instead.' : 'No camera available. Type the ISBN instead.';
        return;
      }
      if (done) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      const decode = (await nativeDecoder()) ?? (await zxingDecoder());
      status.textContent = 'Aim at the barcode on the back cover.';
      let lastOther = '';
      while (!done) {
        const raw = await decode(video).catch(() => null);
        if (raw) {
          const isbn = isbnFromBarcode(raw);
          if (isbn) return finish(isbn);
          if (raw !== lastOther) {
            lastOther = raw;
            status.textContent = `${raw} is not an ISBN: look for the barcode that starts with 978 or 979.`;
          }
        }
        await new Promise((r) => setTimeout(r, 150));
      }
    })();
  });
}

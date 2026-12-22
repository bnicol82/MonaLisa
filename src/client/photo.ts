/** Phone photos made small enough to send: at most 1280 px on the long side, a JPEG under ~400 KB. */

export interface ShrunkPhoto {
  data: string;
  width: number;
  height: number;
}

const MAX_BYTES = 400_000;

/**
 * Open a picked file as an image (browsers apply the camera's rotation when decoding).
 * `keep` holds on to it for redrawing (the meme maker); otherwise it's released once drawn.
 */
export async function loadImage(file: File, keep = false): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('empty image');
    return img;
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  } finally {
    if (!keep) setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

const bytesOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

export async function shrinkPhoto(file: File, maxSide = 1280): Promise<ShrunkPhoto> {
  const img = await loadImage(file);
  let side = maxSide;
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    for (const quality of [0.85, 0.75, 0.65]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (bytesOf(data) <= MAX_BYTES) return { data, width, height };
    }
    side = Math.round(side * 0.75);
  }
  throw new Error('That photo is too large to send.');
}

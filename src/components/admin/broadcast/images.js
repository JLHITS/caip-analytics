// Gets a picture ready to email: Outlook can't show WebP, and pictures straight
// from a phone or a large screen are far too big. Redrawing it also drops
// hidden details such as where a photo was taken.
export const ACCEPTED_IMAGES = 'image/png,image/jpeg,image/webp,image/gif';
const MAX_BYTES = 900_000;
const MAX_WIDTH = 1200; // twice the widest the email shows it, so it stays sharp
const MAX_HEIGHT = 3000;
const SHARP_PNG_BYTES = 500_000;

const toBlob = (canvas, type, quality) => new Promise((resolve) => { canvas.toBlob(resolve, type, quality); });

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

function draw(bitmap, scale, background) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function prepareImage(file) {
  const name = file.name || 'Pasted picture';
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`We can’t open ${name}. Use a PNG, JPEG, WebP or GIF.`);
  }
  try {
    if (file.type === 'image/gif') {
      if (file.size > MAX_BYTES) throw new Error(`${name} is too big. Keep moving pictures under 900 KB.`);
      return { name, data: await toBase64(file) };
    }
    let scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
    // Screenshots stay sharpest as PNG, so that's used while it's small enough.
    if (file.type !== 'image/jpeg') {
      const png = await toBlob(draw(bitmap, scale), 'image/png');
      if (png && png.size <= SHARP_PNG_BYTES) return { name, data: await toBase64(png) };
    }
    for (let attempt = 0; attempt < 4; attempt += 1, scale *= 0.75) {
      const canvas = draw(bitmap, scale, '#ffffff');
      for (const quality of [0.9, 0.8, 0.68]) {
        const jpeg = await toBlob(canvas, 'image/jpeg', quality);
        if (jpeg && jpeg.size <= MAX_BYTES) return { name, data: await toBase64(jpeg) };
      }
    }
    throw new Error(`${name} is too big to email. Try a smaller picture.`);
  } finally {
    bitmap.close();
  }
}

/** Checks a web address really is a picture, and how big it is. */
export const measureImage = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve({ naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight });
  image.onerror = () => reject(new Error('We couldn’t load a picture from that address. It needs to be the address of the picture itself, not the page it’s on.'));
  image.src = src;
});

// Makes phone photos small enough to upload quickly: at most 1920 px on the
// long side, saved as JPEG. Small pictures are kept as they are.
const MAX_SIDE = 1920;
const KEEP_BELOW = 400 * 1024;

export async function shrinkPicture(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choose a picture (JPG, PNG or WebP).');
  if (file.type === 'image/gif' || (file.size <= KEEP_BELOW && /jpe?g|png|webp/.test(file.type))) return file;
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { return file; }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob || blob.size >= file.size) return file;
  return new File([blob], file.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg', { type: 'image/jpeg' });
}

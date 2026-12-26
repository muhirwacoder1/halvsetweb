export type MediaKind = 'avatar' | 'voice';
const allowed = {
  avatar: ['image/jpeg', 'image/png', 'image/webp'],
  voice: ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/x-m4a'],
};
export function validateMedia(kind: MediaKind, contentType: string, size: number) {
  const type = contentType.split(';')[0].trim().toLowerCase();
  const limit = kind === 'avatar' ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
  if (!allowed[kind].includes(type)) throw new Error('This file type is not supported.');
  if (!Number.isSafeInteger(size) || size <= 0 || size > limit) throw new Error(`Choose a file smaller than ${limit / 1024 / 1024} MB.`);
  return { contentType: type, size };
}

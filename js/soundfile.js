// Recognises a recording by its first bytes, because names and types of files are often missing or wrong.
export function soundType(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, 16)), kind = head.slice(8, 12);
  if (head.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2)) return 'audio/mpeg';
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (head.startsWith('RIFF') && kind === 'WAVE') return 'audio/wav';
  if (head.startsWith('OggS')) return 'audio/ogg';
  if (head.startsWith('fLaC')) return 'audio/flac';
  if (head.startsWith('caff')) return 'audio/x-caf';
  if (head.startsWith('FORM') && kind.startsWith('AIF')) return 'audio/aiff';
  if (head.startsWith('\x1aE\xdf\xa3')) return 'video/webm';
  // The same box holds sound, video and the iPhone's photos.
  if (head.slice(4, 8) === 'ftyp' && !/^(hei|hev|mif|msf|avi[fs])/.test(kind)) return kind.startsWith('M4A') ? 'audio/mp4' : kind.startsWith('qt') ? 'video/quicktime' : 'video/mp4';
  return null;
}

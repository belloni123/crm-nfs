import { execFile } from 'node:child_process';
import { evolution } from './channel';

export function mediaType(b: Buffer) {
  const prefix = b.toString('latin1', 0, 12);
  if (prefix.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (prefix.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (prefix.startsWith('RIFF') && prefix.endsWith('WEBP')) return 'image/webp';
  if (prefix.startsWith('RIFF') && prefix.endsWith('WAVE')) return 'audio/wav';
  if (prefix.startsWith('OggS')) return 'audio/ogg';
  if (prefix.startsWith('\x1aE\xdf\xa3')) return 'audio/webm';
  if (prefix.slice(4, 8) === 'ftyp') return 'audio/mp4';
  if (prefix.startsWith('ID3') || (b[0] === 255 && (b[1] & 224) === 224)) return 'audio/mpeg';
  if (prefix.startsWith('%PDF-')) return 'application/pdf';
  return '';
}
export async function voiceNote(input: Buffer) {
  if (!['audio/webm', 'audio/mp4', 'audio/ogg'].includes(mediaType(input))) throw Error('Formato inválido');
  return new Promise<Buffer>((resolve, reject) => {
    const job = execFile(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'pipe',
        '-format_whitelist',
        'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,ogg',
        '-i',
        'pipe:0',
        '-map',
        '0:a:0',
        '-vn',
        '-map_metadata',
        '-1',
        '-ac',
        '1',
        '-ar',
        '48000',
        '-c:a',
        'libopus',
        '-b:a',
        '40k',
        '-f',
        'ogg',
        'pipe:1',
      ],
      {
        encoding: 'buffer',
        timeout: 15000,
        maxBuffer: 5242880,
        killSignal: 'SIGKILL',
        env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH },
      },
      (err, out) => (err || out.length < 200 ? reject(Error('Áudio inválido')) : resolve(out)),
    );
    job.stdin?.on('error', reject);
    job.stdin?.end(input);
  });
}

export async function messageMedia(
  m: { mediaUrl: string | null; remoteId: string | null; messageType: string },
  instanceName: string,
) {
  let data = m.mediaUrl?.startsWith('data:') ? m.mediaUrl.split(',')[1] : null;
  if (!data && m.remoteId) {
    const r = await evolution('/chat/getBase64FromMediaMessage/' + encodeURIComponent(instanceName), {
      message: { key: { id: m.remoteId } },
      convertToMp4: false,
    });
    if (!r.ok || typeof r.data?.base64 !== 'string') return null;
    data = r.data.base64.replace(/^data:[^,]+,/, '');
  }
  if (!data || data.length > 24 * 1024 * 1024) return null;
  const bytes = Buffer.from(data, 'base64'),
    type = mediaType(bytes);
  if (!type || !type.startsWith(m.messageType.toLowerCase() + '/')) return null;
  return { bytes, type };
}

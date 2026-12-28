import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
function exec(command: string, args: string[], input?: Buffer) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      command,
      args,
      {
        timeout: 60000,
        maxBuffer: 512000,
        killSignal: 'SIGKILL',
        env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, HOME: process.env.HOME },
      },
      (err, out) => (err ? reject(err) : resolve(out.trim())),
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(input);
  });
}
let active = false;
export async function transcribeLocal(bytes: Buffer) {
  const model = process.env.SELLER_WHISPER_MODEL;
  if (!model || active) throw Error('indisponível');
  active = true;
  let dir = '';
  try {
    dir = await mkdtemp(join(tmpdir(), 'seller-'));
    const path = join(dir, 'clip.wav');
    await exec(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'pipe',
        '-i',
        'pipe:0',
        '-map',
        '0:a:0',
        '-vn',
        '-ar',
        '16000',
        '-ac',
        '1',
        '-t',
        '121',
        path,
      ],
      bytes,
    );
    const duration = Number(
      await exec('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]),
    );
    if (!duration || duration > 120) throw Error('duration');
    return await exec('whisper-cli', ['-m', model, '-l', 'pt', '-nt', '-np', '-f', path]);
  } finally {
    active = false;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
export async function transcribeApi(bytes: Buffer, type: string, key: string) {
  const ext: Record<string, string> = {
    'audio/ogg': 'ogg',
    'audio/webm': 'webm',
    'audio/mp4': 'm4a',
    'audio/wav': 'wav',
    'audio/mpeg': 'mp3',
  };
  if (!ext[type]) throw Error('format');
  const body = new FormData();
  body.append('file', new Blob([new Uint8Array(bytes)], { type }), 'voz.' + ext[type]);
  body.append('language', 'pt');
  body.append('model', 'gpt-4o-mini-transcribe');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + key },
    body,
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw Error('api');
  const text = (await res.json()).text;
  if (typeof text !== 'string') throw Error('transcription');
  return text.trim();
}

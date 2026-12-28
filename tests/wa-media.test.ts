import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaType, messageMedia } from '../lib/wa-media';

test('mídia salva usa o conteúdo local e recusa tipo divergente', async () => {
  const bytes = Buffer.from('OggS fixture');
  const m = {
    remoteId: null,
    mediaUrl: 'data:audio/ogg;base64,' + bytes.toString('base64'),
    messageType: 'AUDIO',
  };
  assert.deepEqual((await messageMedia(m, 'demo'))?.bytes, bytes);
  assert.equal(await messageMedia({ ...m, messageType: 'IMAGE' }, 'demo'), null);
  assert.equal(mediaType(Buffer.from('<svg/>')), '');
});
test('anexo antigo é consultado pelo ID na instância, sem seguir URL do webhook', async (t) => {
  const bytes = Buffer.from('OggS fixture');
  const m = { remoteId: 'example', mediaUrl: 'https://expired.invalid/media.enc', messageType: 'AUDIO' };
  const native = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = native;
  });
  Object.assign(process.env, {
    EVOLUTION_API_URL: 'https://provider.invalid',
    EVOLUTION_API_KEY: 'test',
    EVOLUTION_WEBHOOK_SECRET: 'test',
    NEXTAUTH_URL: 'https://crm.invalid',
  });
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, 'https://provider.invalid/chat/getBase64FromMediaMessage/demo');
    assert.equal(JSON.parse(String(opts?.body)).message.key.id, m.remoteId);
    return Response.json({ base64: bytes.toString('base64') });
  };
  assert.equal((await messageMedia(m, 'demo'))?.type, 'audio/ogg');
  globalThis.fetch = async () => new Response(null, { status: 404 });
  assert.equal(await messageMedia(m, 'demo'), null);
});

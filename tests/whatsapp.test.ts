import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, statusFor } from '../lib/channel';
import { localGuide, askWolf } from '../lib/wolf';

test('recibos atrasados não regridem uma leitura ou inventam entrega', () => {
  assert.equal(advance('READ', 'DELIVERED'), 'READ');
  assert.equal(statusFor(2), 'ACCEPTED');
  assert.equal(statusFor('DELIVERY_ACK'), 'DELIVERED');
  assert.equal(statusFor('PENDING'), null);
});
test('guias locais separam objeção, próximo passo e orientação', () => {
  const result = localGuide('Achei caro');
  assert.match(result.message, /valor/i);
  assert.doesNotMatch(result.message, /desconto|investigue/i);
  assert.match(localGuide('Preciso falar com minha sócia').message, /juntos/);
  assert.equal(localGuide('Não me mande mais mensagens').message, '');
});
test('falha do provedor não se transforma em rascunho', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('invalid', { status: 401 }));
  await assert.rejects(askWolf('test', 'test', {}));
});

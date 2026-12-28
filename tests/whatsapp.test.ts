import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, statusFor } from '../lib/channel';
import { localGuide, personalPrompt, providers } from '../lib/wolf';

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
test('IA pessoal usa destinos fixos e sem dados de contato no endereço', () => {
  assert.deepEqual(Object.values(providers), [
    'https://chatgpt.com/',
    'https://claude.ai/new',
    'https://muse.ai/',
  ]);
  assert.doesNotMatch(personalPrompt('Oi!'), /Mensagem recebida/);
  const sample = personalPrompt(
    'Ligue (11) 91234-5678',
    'a@example.com +55 11 99999-1111 https://example.com/c/abc sk-abc123',
  );
  assert.doesNotMatch(sample, /example|91234|99999|abc123/);
  assert.match(sample, /Meu rascunho — Ligue \[telefone\]/);
  assert.match(sample, /\[e-mail\]/);
  assert.match(personalPrompt('Vou conferir.', 'Achei caro'), /Mensagem recebida — Achei caro/);
  assert.match(personalPrompt('Vou conferir.'), /Meu rascunho — Vou conferir./);
  assert.match(sample, /Mensagem recebida/);
});

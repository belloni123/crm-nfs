import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guide, actions, type Goal } from '../lib/coach';
import { answerWithAI } from '../lib/seller';
import { transcribeApi } from '../lib/coach-audio';
const msg = 'Está caro, quero falar com minha sócia.';
test('sete caminhos e estratégia privada separada da resposta', () => {
  assert.equal(Object.keys(actions).length, 7);
  for (const goal of Object.keys(actions) as Goal[]) {
    const x = guide(msg, goal, 'vc pode confirmar R$ 900?', false);
    assert.ok(x.task && x.privateTip);
    assert.equal(!!x.message, goal !== 'profile');
    assert.ok(!x.message.includes(x.privateTip));
    if (goal !== 'profile')
      assert.notEqual(x.message, guide(msg, goal, 'vc pode confirmar R$ 900?', true).message);
  }
  assert.match(guide(msg, 'reply', '', false).message, /sócia/);
  assert.match(
    guide(msg, 'rewrite', 'vc pode confirmar R\$ 900?', false).message,
    /Você pode confirmar R\$ 900/,
  );
  assert.doesNotMatch(guide('Contato 11912345678', 'profile', '', false).privateTip, /11912345678/);
});
test('OpenAI manual distingue metas, filtra contatos e preserva a separação de campos', async (t) => {
  let message = 'Quer conversar sobre o investimento?';
  const mock = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(String(init.body));
    assert.equal(body.store, false);
    assert.equal(JSON.parse(body.input).historico.length, 12);
    assert.doesNotMatch(body.input, /privado@example.com/);
    assert.match(body.instructions, /SPIN/);
    const text = JSON.stringify({
      atender: true,
      indice: -1,
      trecho: '',
      mensagem: message,
      dica: 'Investigue.',
      tarefa: 'Revisar',
    });
    return Response.json({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    });
  });
  const ask = (goal: Goal) =>
    answerWithAI('simulated', msg, [], Array(16).fill('privado@example.com'), {
      goal,
      draft: '',
      alternate: false,
    });
  assert.equal((await ask('profile'))?.text, '');
  assert.equal((await ask('objection'))?.text, message);
  message = 'Custa R$ 2.000';
  assert.equal(await ask('reply'), null);
  assert.equal(mock.mock.callCount(), 3);
});
test('transcrição só envia o arquivo solicitado e pede português', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    const form = init.body as FormData;
    assert.equal(form.get('language'), 'pt');
    assert.equal((form.get('file') as File).name, 'voz.ogg');
    return Response.json({ text: 'Preciso pensar.' });
  });
  assert.equal(await transcribeApi(Buffer.from('OggS'), 'audio/ogg', 'simulated'), 'Preciso pensar.');
  await assert.rejects(transcribeApi(Buffer.from('file'), 'application/pdf', 'simulated'));
});

test('curiosidade sobre o público do CRM não indica uso nem decisão conjunta', async (t) => {
  const history = 'É um CRM para os sócios usarem nos negócios deles?';
  const reply = guide('Legal!', 'reply', '', false, history);
  assert.match(reply.message, /acompanham/);
  assert.doesNotMatch(reply.privateTip, /decisão compartilhada/i);
  assert.doesNotMatch(guide(history, 'reply', '', false).message, /avaliar.*juntos/);
  assert.match(guide('Vou consultar os sócios', 'reply', '', false).message, /juntos/);
  t.mock.method(globalThis, 'fetch', async (_url: string, opts: RequestInit) => {
    const payload = JSON.parse(String(opts.body));
    assert.equal(JSON.parse(payload.input).modeloDeAbordagem, reply.message);
    assert.match(payload.instructions, /Não presuma uso do produto/);
    return Response.json({ status: 'completed', output: [] });
  });
  await answerWithAI('simulated', 'Legal!', [], ['Cliente — ' + history, 'Vendedor — É isso!'], {
    goal: 'reply',
    alternate: false,
    draft: '',
  });
});

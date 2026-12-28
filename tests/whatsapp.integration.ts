import { changeLimit, getLimits } from '../app/actions/ai-limits';
// Execute via tsx somente em PostgreSQL local descartável com o esquema completo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma as db } from '../lib/prisma';
import { createOrUpdateDeduplicatedLead } from '../lib/leads';
import { POST } from '../app/api/webhooks/whatsapp/route';
import { sendWhatsAppMessage, manageChannel, getWhatsAppInstances } from '../app/actions/whatsapp';
import { suggest, confirmAction } from '../app/actions/wolf';
import { deleteStage, deletePipeline, updateStage } from '../app/actions/crm';

test('integração do atendimento em banco de teste', async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, 'localhost');
  assert.equal(url.pathname, '/crm_wolf_test');
  assert.match(url.searchParams.get('host') || '', /^\/tmp\/nfs-wolf-[\w-]+$/);
  const projectId = randomUUID(),
    instance = randomUUID(),
    userId = randomUUID();
  Object.assign(process.env, {
    CRM_TEST_MODE: 'true',
    CRM_TEST_USER_ID: userId,
    NEXTAUTH_URL: 'http://localhost:3000',
    EVOLUTION_API_URL: 'https://example.invalid',
    EVOLUTION_API_KEY: 'local',
    WEBHOOK_ENCRYPTION_KEY: randomUUID(),
  });
  await db.user.create({ data: { id: userId, email: userId + '@example.invalid', passwordHash: '-' } });
  await db.project.create({ data: { id: projectId, name: 'Teste' } });
  const channel = await db.whatsAppInstance.create({
    data: { projectId, name: 'Vendas', status: 'CONNECTED', instanceName: instance, token: 'private' },
  });
  const channels = await getWhatsAppInstances(projectId);
  assert.ok(!('token' in channels[0]));
  const emit = (event: string, data: object, token = 'test') =>
    POST(
      new Request('http://localhost', {
        method: 'POST',
        headers: { 'webhook-authorization': token },
        body: JSON.stringify({ instance, event, data }),
      }),
    );
  const key = { remoteJid: '5511999990000@s.whatsapp.net', id: randomUUID(), fromMe: false };
  const incoming = { key, message: { conversation: 'Achei caro' }, pushName: 'Maria' };
  delete process.env.EVOLUTION_WEBHOOK_SECRET;
  assert.equal((await emit('messages.upsert', incoming)).status, 503);
  process.env.EVOLUTION_WEBHOOK_SECRET = 'test';
  assert.equal((await emit('messages.upsert', incoming, 'bad')).status, 401);
  const events = await Promise.all([emit('messages.upsert', incoming), emit('MESSAGES_UPSERT', incoming)]);
  assert.deepEqual(
    events.map((e) => e.status),
    [200, 200],
  );
  assert.equal(await db.message.count({ where: { remoteId: key.id } }), 1);
  const msg = await db.message.findFirstOrThrow({ where: { remoteId: key.id } });
  const id = msg.conversationId;
  const lid = { ...key, id: randomUUID(), remoteJid: '700000000000000@lid' };
  await emit('messages.upsert', { ...incoming, key: lid });
  const other = await db.message.findFirstOrThrow({ where: { remoteId: lid.id } });
  assert.notEqual(id, other.conversationId);
  assert.equal(
    await sendWhatsAppMessage(projectId, other.conversationId, 'teste', randomUUID()),
    'UNVERIFIED',
  );
  let requests = 0;
  const accepted = randomUUID();
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return Response.json({ key: { id: accepted } });
  });
  await emit('messages.update', { keyId: accepted, status: 'READ' });
  const nonce = randomUUID();
  assert.equal(await sendWhatsAppMessage(projectId, id, 'teste', nonce), 'READ');
  await emit('messages.update', { keyId: accepted, status: 'DELIVERY_ACK' });
  await sendWhatsAppMessage(projectId, id, 'teste', nonce);
  assert.equal(requests, 1);
  assert.equal((await db.message.findFirstOrThrow({ where: { remoteId: accepted } })).status, 'READ');
  mock.mock.mockImplementation(async () => new Response('', { status: 401 }));
  assert.equal(await sendWhatsAppMessage(projectId, id, 'teste', randomUUID()), 'FAILED');
  mock.mock.mockImplementation(async () => {
    throw Error('timeout');
  });
  assert.equal(await sendWhatsAppMessage(projectId, id, 'teste', randomUUID()), 'UNKNOWN');
  await manageChannel(projectId, channel.id, 'archive');
  assert.equal(await sendWhatsAppMessage(projectId, id, 'teste', randomUUID()), 'BLOCKED');
  assert.equal(await db.conversation.count({ where: { instanceId: channel.id } }), 2);
  const archived = { ...key, id: randomUUID() };
  await emit('messages.upsert', { ...incoming, key: archived });
  await emit('connection.update', { state: 'open' });
  assert.equal(await db.message.count({ where: { remoteId: archived.id } }), 1);
  assert.equal((await getWhatsAppInstances(projectId))[0].status, 'ARCHIVED');
  const funnel = await db.pipeline.create({
    data: {
      name: 'Vendas',
      projectId,
      stages: { create: ['Início', 'Ganho', 'Perdido'].map((name, order) => ({ name, order })) },
    },
    include: { stages: { orderBy: { order: 'asc' } } },
  });
  await db.pipeline.create({ data: { name: 'Outro', projectId } });
  const reason = await db.lostStatus.create({ data: { projectId, reason: 'Teste' } });
  for (const stage of funnel.stages) {
    const email = randomUUID() + '@example.invalid';
    const lead = await db.lead.create({ data: { projectId, email, name: 'Exemplo' } });
    const before = await db.pipelineEntry.create({
      data: {
        leadId: lead.id,
        pipelineId: funnel.id,
        stageId: stage.id,
        status: stage.order === 2 ? 'LOST' : 'ACTIVE',
        lostStatusId: stage.order === 2 ? reason.id : null,
        value: 750,
      },
    });
    await createOrUpdateDeduplicatedLead(projectId, {
      email,
      name: 'Outra entrada',
      stageId: funnel.stages[0].id,
      value: 0,
    });
    assert.deepEqual(await db.pipelineEntry.findUnique({ where: { id: before.id } }), before);
    await assert.rejects(deleteStage(projectId, stage.id));
    if (stage.order === 1)
      await assert.rejects(updateStage(projectId, stage.id, { name: 'Negociando', color: '#fff', order: 1 }));
    await db.conversation.update({ where: { id }, data: { leadId: lead.id } });
  }
  await assert.rejects(deletePipeline(projectId, funnel.id));
  const chat = await db.conversation.findUniqueOrThrow({
    where: { id },
    include: { messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
  });
  const latest = chat.messages[0].id;
  const calls = mock.mock.callCount();
  assert.equal((await suggest(projectId, id, false, latest)).source, 'Guia local');
  assert.ok((await suggest(projectId, id, false, 'stale')).error);
  assert.equal(mock.mock.callCount(), calls);
  const op = randomUUID();
  for (let i = 0; i < 2; i++)
    assert.equal(
      await confirmAction(
        projectId,
        id,
        chat.leadId!,
        latest,
        'task',
        'Retorno',
        new Date(Date.now() + 60000).toISOString(),
        op,
      ),
      'OK',
    );
  assert.equal(await db.task.count({ where: { projectId } }), 1);
  process.env.CRM_TEST_USER_ROLE = 'USER';
  await assert.rejects(suggest(projectId, id, false, latest));
  await assert.rejects(manageChannel(projectId, channel.id, 'restore'));
  await db.$disconnect();
});

import {
  sellerState,
  saveSellerConfig,
  saveSource,
  readSource,
  simulateSeller,
  setAutomatic,
  pauseSeller,
  extractSource,
} from '../app/actions/seller';

test('Meu Vendedor isola projetos, exige teste e limita tentativas em concorrência', async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, 'localhost');
  assert.equal(url.pathname, '/crm_wolf_test');
  assert.match(url.searchParams.get('host') || '', /^\/tmp\/nfs-wolf-[\w-]+$/);
  Object.assign(process.env, {
    CRM_TEST_MODE: 'true',
    CRM_TEST_USER_ROLE: 'SUPERADMIN',
    WEBHOOK_ENCRYPTION_KEY: randomUUID(),
    EVOLUTION_WEBHOOK_SECRET: 'demo',
    EVOLUTION_API_URL: 'https://example.invalid',
    EVOLUTION_API_KEY: 'demo',
    NEXTAUTH_URL: 'https://example.invalid',
  });
  const projectId = randomUUID(),
    other = randomUUID(),
    instance = randomUUID();
  for (const id of [projectId, other]) await db.project.create({ data: { id, name: id } });
  const channel = await db.whatsAppInstance.create({
    data: { name: 'Teste', instanceName: instance, projectId, status: 'CONNECTED' },
  });
  const key = 'sk-' + randomUUID();
  const source = { title: 'Mentoria', kind: 'Preços', url: '', active: true, body: 'Mentoria por R$ 1.500.' };
  const data = new FormData();
  data.set('file', new File(['Mentoria em grupo'], 'Fonte.md'));
  assert.equal((await extractSource(projectId, data)).body, 'Mentoria em grupo');
  assert.equal(await saveSource(projectId, source), '');
  await saveSource(other, { ...source, body: 'privado de outra conta' });
  await saveSource(projectId, { ...source, body: 'inativa do cliente', active: false });
  const doc = (await sellerState(projectId)).sources.find((s) => s.active)!;
  await assert.rejects(readSource(other, doc.id));
  assert.ok(await saveSource(other, { ...source, id: doc.id, previous: doc.updatedAt.toISOString() }));
  const owner = randomUUID();
  await db.user.create({
    data: { id: owner, role: 'SUPERADMIN', email: owner + '@example.invalid', passwordHash: '-' },
  });
  process.env.CRM_AI_OWNER_ID = owner;
  const regular = process.env.CRM_TEST_USER_ID!;
  await assert.rejects(getLimits());
  await assert.rejects(changeLimit(projectId, 100, 10));
  process.env.CRM_TEST_USER_ID = owner;
  assert.equal(await changeLimit(projectId, 3, 10), true);
  assert.equal(await changeLimit(projectId, 50, 10), false);
  assert.equal((await getLimits()).projects.find((p) => p.id === other)?.limit, 10);
  process.env.CRM_TEST_USER_ID = regular;
  const payload = new FormData();
  payload.set('credential', key);
  assert.ok(await saveSellerConfig(other, payload, 10, channel.id));
  assert.equal(await saveSellerConfig(projectId, payload, 3, channel.id), '');
  const state = await sellerState(projectId);
  assert.ok(!JSON.stringify(state).includes(key));
  assert.ok(!(await db.wolfConfig.findUniqueOrThrow({ where: { projectId } })).credential.includes(key));
  assert.ok(await setAutomatic(projectId, true, state.policy!.version));
  let requests = 0,
    sent = 0;
  const mock = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, opts?: RequestInit) => {
    if (String(url).includes('api.groq.com') || String(url).includes('api.anthropic.com')) {
      const headers = new Headers(opts?.headers);
      const text = JSON.stringify({
        atender: true,
        indice: 0,
        trecho: source.body,
        mensagem: 'A mentoria custa R$ 1.500.',
      });
      assert.ok(!String(opts?.body).includes('privado de outra conta'));
      if (String(url).includes('api.groq.com')) {
        assert.equal(headers.get('authorization'), 'Bearer gsk_test_shared');
        return Response.json({ choices: [{ finish_reason: 'stop', message: { content: text } }] });
      }
      assert.equal(headers.get('x-api-key'), 'sk-ant-credential-for-test');
      return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
    }
    if (String(url).includes('api.openai.com')) {
      requests++;
      const body = String(opts?.body);
      assert.ok(!body.includes('privado de outra conta') && !body.includes('inativa do cliente'));
      assert.ok(body.includes('Mentoria por R$ 1.500.'));
      assert.equal(JSON.parse(body).store, false);
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  atender: true,
                  indice: 0,
                  trecho: source.body,
                  mensagem: 'A mentoria custa R$ 1.500.',
                }),
              },
            ],
          },
        ],
      });
    }
    assert.ok(String(url).includes('/sendText/' + instance));
    sent++;
    return Response.json({ key: { id: randomUUID() } });
  });
  const emit = async (
    num: string,
    content = 'Qual o preço da mentoria?',
    id = randomUUID(),
    stamp = Date.now(),
  ) =>
    POST(
      new Request('https://example.invalid', {
        method: 'POST',
        headers: { 'webhook-authorization': 'demo' },
        body: JSON.stringify({
          instance,
          event: 'messages.upsert',
          data: {
            messageTimestamp: stamp,
            key: { fromMe: false, id, remoteJid: num + '@s.whatsapp.net' },
            message: { conversation: content },
          },
        }),
      }),
    );
  await emit('5511999990001');
  assert.equal(requests, 0);
  assert.ok('text' in (await simulateSeller(projectId, 'Qual o preço da mentoria?', true)));
  assert.equal(sent, 0);
  assert.equal(await setAutomatic(projectId, true, state.policy!.version), '');
  await emit('5511999990001', 'SAIR');
  await emit('5511999990001');
  await emit('5511999990002', undefined, undefined, Date.now() - 900000);
  await emit('5511999990003', 'Quero um atendente');
  assert.equal(requests, 1);
  const blocked = await db.conversation.findFirstOrThrow({
    where: { instanceId: channel.id, whatsappId: '5511999990001' },
  });
  assert.equal(await pauseSeller(projectId, blocked.id, false), false);
  const id = randomUUID();
  await Promise.all([emit('5511999990004', undefined, id), emit('5511999990004', undefined, id)]);
  assert.equal(requests, 2);
  assert.equal(sent, 1);
  await Promise.all([emit('5511999990005'), emit('5511999990006')]);
  assert.equal(requests, 3);
  assert.equal(sent, 2);
  assert.equal((await sellerState(projectId)).used, 3);
  assert.equal(mock.mock.callCount(), 5);
  process.env.CRM_TEST_USER_ID = owner;
  assert.equal(await changeLimit(projectId, 5, 3), true);
  process.env.CRM_TEST_USER_ID = regular;
  const form = new FormData();
  form.set('provider', 'Claude');
  assert.ok(await saveSellerConfig(projectId, form, 5, ''));
  form.set('credential', 'sk-ant-credential-for-test');
  assert.equal(await saveSellerConfig(projectId, form, 5, ''), '');
  const ask = (p: 'OpenAI' | 'Claude' | 'Groq') =>
    simulateSeller(projectId, 'Qual o preço da mentoria?', true, p);
  assert.ok('error' in (await ask('OpenAI')));
  assert.ok('text' in (await ask('Claude')));
  form.delete('credential');
  form.set('provider', 'Groq');
  process.env.NOFRONT_GROQ_API_KEY = 'gsk_test_shared';
  assert.ok(await saveSellerConfig(projectId, form, 5, ''));
  form.set('consent', 'yes');
  assert.ok(await saveSellerConfig(projectId, form, 11, ''));
  assert.equal(await saveSellerConfig(projectId, form, 5, channel.id), '');
  assert.ok('error' in (await ask('Claude')));
  const attempts = await Promise.all([ask('Groq'), ask('Groq')]);
  assert.equal(attempts.filter((r) => 'text' in r).length, 1);
  assert.ok(attempts.some((r) => 'error' in r && r.error?.includes('Cota diária da equipe esgotada')));
  const updated = await sellerState(projectId);
  assert.equal(updated.policy?.enabled, false);
  assert.ok(await setAutomatic(projectId, true, updated.policy!.version));
  assert.equal(mock.mock.callCount(), 7);
  assert.equal(sent, 2);
  process.env.CRM_TEST_USER_ID = owner;
  assert.equal(await changeLimit(projectId, 0, 5), true);
  assert.ok('text' in (await ask('Groq')));
  assert.equal((await sellerState(projectId)).used, 5);
  process.env.CRM_TEST_USER_ID = regular;
  const paused = await ask('Groq');
  assert.ok('error' in paused && paused.error?.includes('pausada'));
  assert.ok(await saveSellerConfig(projectId, form, 10, channel.id));
  delete process.env.CRM_AI_OWNER_ID;
  delete process.env.NOFRONT_GROQ_API_KEY;
  await saveSource(projectId, {
    ...source,
    id: doc.id,
    previous: doc.updatedAt.toISOString(),
    active: false,
  });
  assert.equal((await sellerState(projectId)).policy?.enabled, false);
  process.env.CRM_TEST_USER_ROLE = 'USER';
  await assert.rejects(sellerState(projectId));
  await assert.rejects(saveSource(projectId, source));
  await db.$disconnect();
});

// Execute via tsx somente em PostgreSQL local descartável com o esquema completo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma as db } from '../lib/prisma';
import { createOrUpdateDeduplicatedLead } from '../lib/leads';
import { POST } from '../app/api/webhooks/whatsapp/route';
import { sendWhatsAppMessage, manageChannel, getWhatsAppInstances } from '../app/actions/whatsapp';
import { configureWolf, suggest, confirmAction } from '../app/actions/wolf';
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
  mock.mock.mockImplementation(async () =>
    Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({ message: 'Pronto', privateTip: 'Interna', task: 'Retornar' }),
            },
          ],
        },
      ],
    }),
  );
  const sk = 'sk-' + randomUUID();
  assert.match(await configureWolf(projectId, sk, 'gpt-test'), /aprovado/);
  assert.ok(!(await db.wolfConfig.findUniqueOrThrow({ where: { projectId } })).credential.includes(sk));
  assert.equal((await suggest(projectId, id, 'Responder', '', latest)).advice?.message, 'Pronto');
  assert.ok((await suggest(projectId, id, 'Responder', '', 'stale')).error);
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
  await assert.rejects(suggest(projectId, id, 'Responder', '', latest));
  await assert.rejects(manageChannel(projectId, channel.id, 'restore'));
  await db.$disconnect();
});

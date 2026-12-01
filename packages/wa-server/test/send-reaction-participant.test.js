// Tests for the optional group `participant` on reactions: DTO validation, the Baileys reaction key, and the wiring
// from controller to service to provider to adapter. Stubs only; all numbers and ids are fake.
const { test } = require('node:test');
const assert = require('node:assert');
require('reflect-metadata');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { SendReactionDto } = require('../dist/messages/dto/send-reaction.dto');
const { MessagesController } = require('../dist/messages/messages.controller');
const { MessagesService } = require('../dist/messages/messages.service');
const { BaileysProvider } = require('../dist/whatsapp/providers/baileys.provider');
const { BaileysAdapter } = require('../dist/whatsapp/baileys.adapter');

const TO = '15551230002@s.whatsapp.net';
const AUTHOR = '15551230001@s.whatsapp.net';
const LID = '123456789012345@lid';
const MSG = 'FAKE-MSG-7';

async function dtoErrors(extra) {
  return validate(plainToInstance(SendReactionDto, { to: TO, messageId: MSG, emoji: '👍', ...extra }));
}
async function participantErrors(participant) {
  return (await dtoErrors({ participant })).filter((e) => e.property === 'participant');
}

test('DTO: participant omitted or null, user jid, LID jid and a 20-digit LID are valid', async () => {
  assert.equal((await dtoErrors({})).length, 0);
  assert.equal((await participantErrors(null)).length, 0);
  assert.equal((await participantErrors(AUTHOR)).length, 0);
  assert.equal((await participantErrors(LID)).length, 0);
  assert.equal((await participantErrors('1'.repeat(20) + '@lid')).length, 0);
});

test('DTO: invalid participant jids are rejected', async () => {
  const bad = ['Helen', '+15551230001', '15551230001', '15551230001@g.us', 'abc@lid', `${AUTHOR} `, '', '1'.repeat(21) + '@lid', '1'.repeat(60) + '@s.whatsapp.net'];
  for (const jid of bad) {
    assert.equal((await participantErrors(jid)).length, 1, `should reject ${JSON.stringify(jid)}`);
  }
});

function stubAdapter() {
  const sent = [];
  const sock = {
    sendMessage: async (jid, content, options) => {
      sent.push({ jid, content, options });
      return { key: { id: 'FAKE-MSG-8' } };
    },
  };
  const adapter = Object.create(BaileysAdapter.prototype);
  adapter.messageCache = new Map();
  adapter.getSocket = () => sock;
  adapter.applyRandomDelay = async () => {};
  return { adapter, sent };
}

test('adapter: reaction key is unchanged when participant is omitted, undefined or null', async () => {
  const expected = { react: { text: '👍', key: { remoteJid: TO, id: MSG, fromMe: false } } };
  for (const extra of [[], [undefined], [null]]) {
    const { adapter, sent } = stubAdapter();
    const r = await adapter.sendReaction('s1', TO, MSG, '👍', false, ...extra);
    assert.deepStrictEqual(sent[0].content, expected, `participant ${JSON.stringify(extra)}`);
    assert.equal(sent[0].options, undefined);
    assert.deepStrictEqual(r, { messageId: 'FAKE-MSG-8', status: 'sent' });
  }
});

test('adapter: a group reaction puts the participant in the key', async () => {
  const { adapter, sent } = stubAdapter();
  await adapter.sendReaction('s1', TO, MSG, '👍', false, AUTHOR);
  assert.deepStrictEqual(sent[0].content, { react: { text: '👍', key: { remoteJid: TO, id: MSG, fromMe: false, participant: AUTHOR } } });
});

test('adapter: fromMe and participant both go in the key, and an empty emoji still removes', async () => {
  const { adapter, sent } = stubAdapter();
  await adapter.sendReaction('s1', TO, MSG, '', true, LID);
  assert.deepStrictEqual(sent[0].content, { react: { text: '', key: { remoteJid: TO, id: MSG, fromMe: true, participant: LID } } });
});

test('controller: passes body.participant to the service as the sixth argument', async () => {
  const calls = [];
  const service = { sendReaction: async (...args) => { calls.push(args); return { messageId: 'FAKE-MSG-9', status: 'sent' }; } };
  const controller = new MessagesController(service);
  await controller.sendReaction('s1', { to: TO, messageId: MSG, emoji: '👍', fromMe: false, participant: AUTHOR });
  await controller.sendReaction('s1', { to: TO, messageId: MSG, emoji: '👍' });
  assert.deepStrictEqual(calls[0], ['s1', TO, MSG, '👍', false, AUTHOR]);
  assert.deepStrictEqual(calls[1], ['s1', TO, MSG, '👍', undefined, undefined]);
});

function serviceWithProvider() {
  const seen = [];
  const routed = [];
  const provider = {
    sendReaction: async (...args) => {
      seen.push(args);
      return { messageId: 'FAKE-MSG-9', status: 'sent' };
    },
  };
  const service = Object.create(MessagesService.prototype);
  service.registry = { withFailover: async (sid, op) => { routed.push(sid); return op(provider); } };
  return { service, seen, routed };
}

test('service: passes participant to the provider, routed by session id', async () => {
  const { service, seen, routed } = serviceWithProvider();
  await service.sendReaction('s1', TO, MSG, '👍', false, AUTHOR);
  assert.deepStrictEqual(routed, ['s1']);
  assert.deepStrictEqual(seen, [['s1', TO, MSG, '👍', false, AUTHOR]]);
});

test('service: without participant the provider gets undefined, and fromMe defaults to false', async () => {
  const { service, seen } = serviceWithProvider();
  await service.sendReaction('s1', TO, MSG, '👍');
  assert.deepStrictEqual(seen, [['s1', TO, MSG, '👍', false, undefined]]);
});

test('baileys provider: forwards participant to the adapter', async () => {
  const calls = [];
  const provider = Object.create(BaileysProvider.prototype);
  provider.adapter = { sendReaction: async (...args) => { calls.push(args); return { messageId: 'FAKE-MSG-9', status: 'sent' }; } };
  await provider.sendReaction('s1', TO, MSG, '👍', false, AUTHOR);
  assert.deepStrictEqual(calls[0], ['s1', TO, MSG, '👍', false, AUTHOR]);
});

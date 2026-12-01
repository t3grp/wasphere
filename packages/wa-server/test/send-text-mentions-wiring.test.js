// Wiring tests for optional @-mentions: MessagesController passes the body to the service, MessagesService.sendText
// builds the provider options, and BaileysProvider.sendText forwards them to the adapter. Stubs only; all numbers
// and ids are fake.
const { test } = require('node:test');
const assert = require('node:assert');
require('reflect-metadata');
const { MessagesController } = require('../dist/messages/messages.controller');
const { MessagesService } = require('../dist/messages/messages.service');
const { BaileysProvider } = require('../dist/whatsapp/providers/baileys.provider');

const USER = '15551230001@s.whatsapp.net';
const TO = '15551230002@s.whatsapp.net';

function serviceWithProvider() {
  const seen = [];
  const routed = [];
  const provider = {
    sendText: async (sid, to, text, opts) => {
      seen.push({ sid, to, text, opts });
      return { messageId: 'FAKE-MSG-2', status: 'sent' };
    },
  };
  const service = Object.create(MessagesService.prototype);
  service.registry = { withFailover: async (sid, op) => { routed.push(sid); return op(provider); } };
  return { service, seen, routed };
}

test('controller: passes body.quotedId and body.mentions to the service', async () => {
  const calls = [];
  const service = { sendText: async (...args) => { calls.push(args); return { messageId: 'FAKE-MSG-4', status: 'sent' }; } };
  const controller = new MessagesController(service);
  await controller.sendText('s1', { to: TO, text: 'hi @Helen', quotedId: 'FAKE-Q-1', mentions: [USER] });
  assert.deepStrictEqual(calls[0], ['s1', TO, 'hi @Helen', 'FAKE-Q-1', [USER]]);
});

test('service: passes session, recipient and text through unchanged', async () => {
  const { service, seen, routed } = serviceWithProvider();
  await service.sendText('s1', TO, 'hi @Helen', 'FAKE-Q-1', [USER]);
  assert.deepStrictEqual(routed, ['s1']);
  assert.deepStrictEqual(seen,[{ sid: 's1', to: TO, text: 'hi @Helen', opts: { quotedMessageId: 'FAKE-Q-1', mentions: [USER] } }]);
});

test('service: without a quote or mentions the provider gets undefined options', async () => {
  const { service, seen } = serviceWithProvider();
  await service.sendText('s1', TO, 'hi');
  await service.sendText('s1', TO, 'hi', undefined, []);
  assert.deepStrictEqual(seen.map((s) => s.opts), [undefined, undefined]);
});

test('service: a quote alone gives quotedMessageId, as before', async () => {
  const { service, seen } = serviceWithProvider();
  await service.sendText('s1', TO, 'hi', 'FAKE-Q-1');
  assert.deepStrictEqual(seen[0].opts, { quotedMessageId: 'FAKE-Q-1' });
});

test('service: mentions alone give mentions', async () => {
  const { service, seen } = serviceWithProvider();
  await service.sendText('s1', TO, 'hi @Helen', undefined, [USER]);
  assert.deepStrictEqual(seen[0].opts, { mentions: [USER] });
});

test('service: a quote and mentions give both', async () => {
  const { service, seen } = serviceWithProvider();
  await service.sendText('s1', TO, 'hi @Helen', 'FAKE-Q-1', [USER]);
  assert.deepStrictEqual(seen[0].opts, { quotedMessageId: 'FAKE-Q-1', mentions: [USER] });
});

test('baileys provider: forwards a quote and mentions to the adapter', async () => {
  const calls = [];
  const provider = Object.create(BaileysProvider.prototype);
  provider.adapter = { sendText: async (...args) => { calls.push(args); return { messageId: 'FAKE-MSG-3', status: 'sent' }; } };
  await provider.sendText('s1', TO, 'hi', { quotedMessageId: 'FAKE-Q-1', mentions: [USER] });
  assert.deepStrictEqual(calls[0], ['s1', TO, 'hi', 'FAKE-Q-1', [USER]]);
});

test('baileys provider: no options gives the same adapter call as before', async () => {
  const calls = [];
  const provider = Object.create(BaileysProvider.prototype);
  provider.adapter = { sendText: async (...args) => { calls.push(args); return { messageId: 'FAKE-MSG-3', status: 'sent' }; } };
  await provider.sendText('s1', TO, 'hi');
  assert.deepStrictEqual(calls[0], ['s1', TO, 'hi', undefined, undefined]);
});

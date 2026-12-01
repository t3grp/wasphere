// Unit tests for optional @-mentions on sendText: DTO validation and the Baileys sendMessage payload.
// Stub socket only: no network, no WhatsApp connection. All numbers and ids are fake.
const { test } = require('node:test');
const assert = require('node:assert');
require('reflect-metadata');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { SendTextDto } = require('../dist/messages/dto/send-text.dto');
const { BaileysAdapter } = require('../dist/whatsapp/baileys.adapter');

const USER = '15551230001@s.whatsapp.net';
const LID = '123456789012345@lid';
const TO = '15551230002@s.whatsapp.net';

async function dtoErrors(extra) {
  return validate(plainToInstance(SendTextDto, { to: TO, text: 'hi', ...extra }));
}
async function mentionErrors(mentions) {
  return (await dtoErrors({ mentions })).filter((e) => e.property === 'mentions');
}

test('DTO: mentions omitted or empty is valid', async () => {
  assert.equal((await dtoErrors({})).length, 0);
  assert.equal((await mentionErrors([])).length, 0);
});

test('DTO: user and LID jids are valid, including a 20-digit user part', async () => {
  assert.equal((await mentionErrors([USER, LID, '1'.repeat(20) + '@lid'])).length, 0);
});

test('DTO: invalid jids are rejected', async () => {
  const bad = ['Helen', '+15551230001', '15551230001', '15551230001@g.us', '15551230001@c.us', 'abc@s.whatsapp.net', `${USER} `, '1'.repeat(60) + '@s.whatsapp.net', '1'.repeat(21) + '@lid'];
  for (const jid of bad) {
    assert.equal((await mentionErrors([USER, jid])).length, 1, `should reject ${JSON.stringify(jid)}`);
  }
});

test('DTO: at most 20 mentions', async () => {
  const twenty = Array.from({ length: 20 }, (_, i) => `1555123${String(1000 + i)}@s.whatsapp.net`);
  assert.equal((await mentionErrors(twenty)).length, 0);
  assert.equal((await mentionErrors([...twenty, USER])).length, 1);
});

test('DTO: mentions must be an array of strings', async () => {
  assert.equal((await mentionErrors(USER)).length, 1);
  assert.equal((await mentionErrors([42])).length, 1);
});

function stubAdapter() {
  const sent = [];
  const sock = {
    sendMessage: async (jid, content, options) => {
      sent.push({ jid, content, options });
      return { key: { id: 'FAKE-MSG-1' } };
    },
  };
  const adapter = Object.create(BaileysAdapter.prototype);
  adapter.messageCache = new Map();
  adapter.getSocket = () => sock;
  adapter.applyRandomDelay = async () => {};
  return { adapter, sent };
}

test('adapter: no mentions sends the same payload as before', async () => {
  for (const mentions of [undefined, []]) {
    const { adapter, sent } = stubAdapter();
    const r = await adapter.sendText('s1', TO, 'hi', undefined, mentions);
    assert.deepStrictEqual(sent[0].content, { text: 'hi' });
    assert.deepStrictEqual(sent[0].options, {});
    assert.deepStrictEqual(r, { messageId: 'FAKE-MSG-1', status: 'sent' });
  }
});

test('adapter: quoted reply without mentions keeps the same payload and options', async () => {
  const { adapter, sent } = stubAdapter();
  await adapter.sendText('s1', TO, 'hi', 'FAKE-QUOTE-1');
  assert.deepStrictEqual(sent[0].content, { text: 'hi' });
  assert.deepStrictEqual(sent[0].options, { quoted: { key: { id: 'FAKE-QUOTE-1' } } });
});

test('adapter: mentions are passed to sendMessage', async () => {
  const { adapter, sent } = stubAdapter();
  await adapter.sendText('s1', TO, 'hi @Helen', undefined, [USER, LID]);
  assert.equal(sent[0].jid, TO);
  assert.deepStrictEqual(sent[0].content, { text: 'hi @Helen', mentions: [USER, LID] });
  assert.deepStrictEqual(sent[0].options, {});
});

test('adapter: mentions and a quoted reply are both sent', async () => {
  const { adapter, sent } = stubAdapter();
  await adapter.sendText('s1', TO, 'hi @Helen', 'FAKE-QUOTE-1', [USER]);
  assert.deepStrictEqual(sent[0].content, { text: 'hi @Helen', mentions: [USER] });
  assert.deepStrictEqual(sent[0].options, { quoted: { key: { id: 'FAKE-QUOTE-1' } } });
});

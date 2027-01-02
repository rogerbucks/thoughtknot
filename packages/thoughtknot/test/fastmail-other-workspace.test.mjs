// The mailbox is set once, for all workspaces (#3967). Its name can name a client, so another workspace is not told it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { testFastmailConnection } from '../src/connection-test.mjs';

const NAME = 'Mango client mail';

function askWith({ list, hidesWords }) {
  const appSettings = {
    hidesWords,
    getSettings: () => ({ fastmailMailbox: NAME }),
    getSecret: () => 'made-up',
    listSecretStatus: () => ({ secrets: {} }),
  };
  const fetchImpl = async (url, { method = 'GET' } = {}) => {
    const session = {
      apiUrl: 'https://api.fastmail.com/jmap/api/',
      primaryAccounts: { 'urn:ietf:params:jmap:mail': 'u1' },
    };
    const answer = method === 'POST' ? { methodResponses: [['Mailbox/get', { list }, 'mb0']] } : session;
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return testFastmailConnection({ appSettings, fetchImpl });
}

test('another workspace hears whether the mailbox is there, and not what it is called', async () => {
  for (const list of [[{ id: 'm1', name: NAME }], []]) {
    const isThere = list.length > 0;
    const first = await askWith({ list });
    assert.equal(first.ok, isThere);
    assert.match(first.message, /Mango/);
    const other = await askWith({ list, hidesWords: true });
    assert.equal(other.ok, isThere);
    assert.equal(other.details.mailboxFound, isThere);
    assert.doesNotMatch(JSON.stringify(other), /Mango/);
  }
});

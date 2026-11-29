import assert from 'node:assert/strict';
import { test } from 'node:test';
import { login } from './api.js';

test('login posts credentials and returns the authenticated user', async (t) => {
  const user = { uid: 1, username: 'alice' };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ user }));

  assert.deepEqual(await login('alice', 'example-password'), { user });
  assert.equal(fetch.mock.callCount(), 1);

  const [path, options] = fetch.mock.calls[0].arguments;
  assert.equal(path, '/api/login');
  assert.equal(options.method, 'POST');
  assert.equal(new Headers(options.headers).get('Content-Type'), 'application/json');
  assert.deepEqual(JSON.parse(options.body), {
    username: 'alice',
    password: 'example-password',
  });
});

test('login surfaces the server error for invalid credentials', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'wrong username or password' }, { status: 401 }),
  );

  await assert.rejects(login('alice', 'wrong-password'), {
    message: 'wrong username or password',
    status: 401,
  });
});

test('login rejects when the server is unreachable', async (t) => {
  const error = new TypeError('Failed to fetch');
  t.mock.method(globalThis, 'fetch', async () => {
    throw error;
  });

  await assert.rejects(login('alice', 'example-password'), error);
});

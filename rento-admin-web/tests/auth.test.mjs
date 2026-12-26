import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AdminSession, earlyRefreshMs } from '../src/auth.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function setup() {
  const data = new Map();
  const storage = {
    setItem: (key, value) => data.set(key, value),
    getItem: key => data.get(key) ?? null,
    removeItem: key => data.delete(key),
  };
  const session = new AdminSession(storage);
  const user = { userId: '1', role: 'ADMIN', email: 'admin@example.invalid' };
  const login = {
    user,
    accessToken: 'access',
    expiresAt: new Date(Date.now() + 900000).toISOString(),
    refreshToken: 'refresh',
  };
  const calls = [];
  const responses = [];
  globalThis.fetch = async (path, options) => {
    calls.push({ path, ...options });
    const response = responses.shift();
    return typeof response === 'number'
      ? new Response(null, { status: response })
      : Response.json(response);
  };
  return { session, storage, data, user, login, calls, responses };
}

test('login verifies the identity, restores once across concurrent refreshes and revokes on logout', async () => {
  const { session, storage, data, user, login, calls, responses } = setup();
  responses.push(
    login,
    user,
    { ...login, refreshToken: 'replacement' },
    user,
    204,
  );
  const admin = await session.login(' admin@example.invalid ', 'test');
  assert.equal(admin.refreshAt, Date.parse(login.expiresAt) - earlyRefreshMs);
  assert.equal(calls[0].path, '/api/v1/auth/admin/login');
  assert.equal(calls[1].headers.get('Authorization'), 'Bearer access');
  assert.deepEqual([...data.values()], ['refresh']);
  const restored = new AdminSession(storage);
  await Promise.all([restored.refresh(), restored.refresh()]);
  await restored.logout();
  assert.deepEqual(
    calls.slice(2).map(c => c.path),
    ['/api/v1/auth/refresh', '/api/v1/auth/me', '/api/v1/auth/logout'],
  );
  assert.deepEqual(JSON.parse(calls.at(-1).body), {
    refreshToken: 'replacement',
  });
  assert.equal(data.size, 0);
});

test('rejects unauthorized, mismatched and non-admin responses', async () => {
  const { session, user, login, responses } = setup();
  const dealer = { ...user, role: 'DEALER' };
  for (const reply of [
    [401],
    [403],
    [{ ...login, user: dealer }],
    [login, dealer],
    [login, { ...user, userId: '2' }],
  ]) {
    responses.push(...reply);
    await assert.rejects(session.login(user.email, 'test'));
    assert.equal(session.hasSession(), false);
  }
});

test('transient failure allows retry, invalid refresh clears the tab', async () => {
  const { session, user, login, responses } = setup();
  responses.push(login, user, 503, 401);
  await session.login(user.email, 'test');
  await assert.rejects(session.refresh(), { retryable: true });
  assert.ok(session.hasSession());
  await assert.rejects(session.refresh(), { retryable: false });
  assert.equal(session.hasSession(), false);
});

test('a late refresh cannot undo logout, even when server revocation fails', async () => {
  const { session, user, login, responses } = setup();
  responses.push(login, user, login, 503, user);
  await session.login(user.email, 'test');
  const pending = session.refresh();
  await Promise.all([
    assert.rejects(session.logout()),
    assert.rejects(pending),
  ]);
  assert.equal(session.hasSession(), false);
});

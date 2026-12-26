import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  decide,
  decisionBody,
  listRequests,
  lastUpdate,
  pendingCount,
  overview,
  dealerPage,
  fleetPage,
  queuePage,
  submittedAt,
  StaleRequest,
} from '../src/requests.ts';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
const session = { authorization: () => 'Bearer test' };
const submitted = {
  id: 'dealer-1',
  status: 'SUBMITTED',
  version: 4,
  address: {},
  reviewHistory: [],
};
const reviewing = { ...submitted, status: 'UNDER_REVIEW', version: 5 };
function respond(...results) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options });
    const result = results.shift();
    return typeof result === 'number'
      ? new Response(null, { status: result })
      : Response.json(result);
  };
  return calls;
}
test('queue requests only the selected status and page, rejects unexpected drafts', async () => {
  const page = { items: [submitted], page: 0, totalPages: 1, totalItems: 1 };
  const calls = respond(page, {
    ...page,
    items: [{ ...submitted, status: 'DRAFT' }],
  });
  await listRequests(session, 'SUBMITTED', 0);
  assert.equal(
    calls[0].url,
    '/api/v1/admin/dealer-applications?status=SUBMITTED&page=0&size=10',
  );
  assert.equal(calls[0].headers.get('Authorization'), 'Bearer test');
  await assert.rejects(listRequests(session, 'UNDER_REVIEW', 0));
});
test('submission date uses the last submission, including resubmissions', () => {
  const item = {
    reviewHistory: [
      { decision: 'SUBMITTED', occurredAt: '2026-12-21T00:00:00Z' },
      { decision: 'REVIEW_STARTED', occurredAt: '2026-12-22T00:00:00Z' },
      { decision: 'SUBMITTED', occurredAt: '2026-12-18T00:00:00Z' },
    ],
  };
  assert.match(submittedAt(item), /21 Dec 2026/);
  assert.equal(submittedAt(submitted), 'Unavailable');
});
test('decline and corrections require meaningful input', () => {
  assert.throws(() => decisionBody('reject', '  ', ''));
  assert.throws(() => decisionBody('request-changes', 'Mismatch', '   '));
  assert.throws(() =>
    decisionBody('request-changes', 'Mismatch', 'x'.repeat(501)),
  );
  assert.deepEqual(
    decisionBody('request-changes', ' Mismatch ', ' Name \n\n Address '),
    { reason: 'Mismatch', requestedChanges: ['Name', 'Address'] },
  );
});
test('a stale version stops the operation before any mutation', async () => {
  const calls = respond({ ...submitted, version: 8 });
  await assert.rejects(
    decide(session, submitted, 'approve', '', ''),
    StaleRequest,
  );
  assert.deepEqual(
    calls.map((c) => c.method),
    ['GET'],
  );
});
test('a review conflict prevents a follow-up decision', async () => {
  const calls = respond(submitted, 409);
  await assert.rejects(
    decide(session, submitted, 'approve', '', ''),
    StaleRequest,
  );
  assert.equal(calls.length, 2);
  assert.ok(calls[1].url.endsWith('/start-review'));
});
test('an unexpected decision response cannot confirm success', async () => {
  const calls = respond(reviewing, { ...reviewing, version: 6 });
  await assert.rejects(
    decide(session, reviewing, 'reject', 'Mismatch', ''),
    StaleRequest,
  );
  assert.equal(calls.length, 2);
  assert.ok(calls[1].url.endsWith('/reject'));
  assert.ok(calls[1].headers.get('Idempotency-Key'));
});

function paginatedApi(statuses) {
  const all = statuses.map((status, i) => ({
    ...submitted,
    id: String(i),
    status,
  }));
  globalThis.fetch = async (path) => {
    const query = new URL(path, 'http://localhost').searchParams;
    const status = query.get('status');
    const page = Number(query.get('page'));
    const size = Number(query.get('size'));
    const rows = all.filter((item) => !status || item.status === status);
    return Response.json({
      items: rows.slice(page * size, (page + 1) * size),
      page,
      totalPages: Math.ceil(rows.length / size),
      totalItems: rows.length,
    });
  };
}

test('dashboard counts only submitted and under-review applications', async () => {
  paginatedApi(['DRAFT', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED']);
  const signal = new AbortController().signal;
  assert.equal(await pendingCount(session, signal), 0);
  assert.equal(
    (await queuePage(session, 'needs-review', 0, signal)).totalPages,
    0,
  );
  paginatedApi(['SUBMITTED', 'DRAFT', 'UNDER_REVIEW', 'UNDER_REVIEW']);
  assert.equal(await pendingCount(session, signal), 3);
});

test('combined queue preserves each request once across status and page boundaries', async () => {
  for (const count of [0, 5, 10, 12, 20]) {
    paginatedApi([
      ...Array(count).fill('SUBMITTED'),
      ...Array(19).fill('UNDER_REVIEW'),
      'DRAFT',
      'REJECTED',
    ]);
    const ids = [];
    for (let i = 0; i < Math.ceil((count + 19) / 10); i++) {
      const data = await queuePage(
        session,
        'needs-review',
        i,
        new AbortController().signal,
      );
      assert.equal(data.totalItems, count + 19);
      ids.push(...data.items.map((item) => item.id));
    }
    assert.deepEqual(
      ids,
      Array.from({ length: count + 19 }, (_, i) => String(i)),
    );
  }
});

test('all requests excludes drafts before pagination and keeps resolved rows in place', async () => {
  const statuses = [
    ...Array(48).fill('DRAFT'),
    ...Array(10).fill('APPROVED'),
    'CHANGES_REQUESTED',
    'REJECTED',
    'UNDER_REVIEW',
    'SUBMITTED',
  ];
  const second = () =>
    queuePage(session, 'all', 1, new AbortController().signal);
  paginatedApi(statuses);
  const before = await second();
  assert.equal(before.totalItems, 14);
  assert.deepEqual(
    before.items.map((item) => item.status),
    statuses.slice(-4),
  );
  statuses[statuses.length - 1] = 'APPROVED';
  paginatedApi(statuses);
  const after = await second();
  assert.deepEqual(
    after.items.map((item) => item.id),
    before.items.map((item) => item.id),
  );
  assert.equal(after.items.at(-1).status, 'APPROVED');
});

test('last update uses latest history event unless an edit timestamp is available', () => {
  const item = {
    reviewHistory: [
      { occurredAt: '2026-12-21T00:00:00Z' },
      { occurredAt: '2026-12-22T00:00:00Z' },
    ],
  };
  assert.match(lastUpdate(item), /22 Dec 2026/);
  assert.match(
    lastUpdate({ ...item, updatedAt: '2026-12-23T00:00:00Z' }),
    /23 Dec 2026/,
  );
  assert.equal(lastUpdate(submitted), 'Unavailable');
});

test('overview excludes drafts, combines both review statuses and uses API totals', async () => {
  const page = (totalItems, items = []) => ({
    page: 0,
    totalItems,
    totalPages: 1,
    items,
  });
  respond(
    page(13, [{ ...submitted, status: 'DRAFT' }, submitted]),
    page(1),
    page(2),
    page(1),
    page(3),
    page(5),
    page(1),
  );
  const data = await overview(session, new AbortController().signal);
  assert.equal(data.total, 12);
  assert.equal(data.pending, 3);
  assert.equal(data.totals.APPROVED, 5);
  assert.deepEqual(data.recent, [submitted]);
});

test('dealer search and fleet pagination use the authenticated admin routes', async () => {
  const calls = respond(
    { items: [], totalItems: 0 },
    { dealer: { id: 'abc' }, fleet: [] },
  );
  const signal = new AbortController().signal;
  await dealerPage(session, undefined, 1, 'City & Co', true, signal);
  await dealerPage(session, 'abc', 2, '', false, signal);
  assert.equal(
    calls[0].url,
    '/api/v1/admin/dealer-applications/directory?page=1&size=10&search=City+%26+Co&approved=true',
  );
  assert.equal(
    calls[1].url,
    '/api/v1/admin/dealer-applications/directory/abc?page=2&size=10',
  );
  assert.ok(
    calls.every((c) => c.headers.get('Authorization') === 'Bearer test'),
  );
});

test('fleet search preserves dealer links, pagination and status filters', async () => {
  const vehicle = {
    id: 'one',
    registrationNumber: 'TEST001',
    status: 'RENTED',
  };
  const result = { items: [{ vehicle, dealerId: 'dealer1' }], totalItems: 11 };
  const calls = respond(result, result, 403);
  const signal = new AbortController().signal;
  assert.deepEqual(
    await fleetPage(session, 1, 'A & B', 'RENTED', signal),
    result,
  );
  assert.equal(
    calls[0].url,
    '/api/v1/admin/dealer-applications/directory/fleet?page=1&size=10&search=A+%26+B&status=RENTED',
  );
  assert.equal(calls[0].headers.get('Authorization'), 'Bearer test');
  await assert.rejects(
    fleetPage(session, 0, '', 'AVAILABLE', signal),
    /Unexpected fleet/,
  );
  await assert.rejects(fleetPage(session, 0, '', '', signal), /Access denied/);
});

import { openCloud } from '../src/server/cloud.js';
import assert from 'node:assert/strict';

const host = process.env.STARTRAIL_CLOUD_SSH;
const client = openCloud(host, { acceptance: true });
const phase = process.argv[2];
const marker = '断点验收-' + process.argv[3];
try {
  assert.deepEqual(await client.health(), { ok: true, protocol: 1 });
  let db = await client.workspace({});
  const send = async (action) =>
    (db = await client.workspace({ ...action, project: db.p?.id, rev: db.rev }));
  const batch = (data) =>
    send({
      type: 'import',
      batch: { jobId: db.plan.next.id, query: db.plan.next.query, posts: [], ...data },
    });
  if (phase === 'prepare') {
    await send({
      type: 'new',
      text: marker,
      options: {
        market: '日本',
        direction: '美妆',
        quantity: '50',
        platforms: ['Instagram', 'TikTok'],
      },
    });
    assert.equal(db.plan.next.platform, 'Instagram');
    await batch({ cursor: marker });
    assert.equal(db.plan.next.cursor, marker);
    await batch({ status: 'blocked' });
    assert.equal(db.plan.next.platform, 'TikTok');
    console.log('PASS isolated 50-item project, Instagram checkpoint and platform switch', db.rev);
  } else if (phase === 'verify') {
    assert.equal(db.p.goal, 50);
    assert.equal(db.plan.next.platform, 'TikTok');
    assert.equal(db.p.authCheckpoints[0].cursor, marker);
    const ticket = db.plan.next.ticket,
      rev = db.rev;
    await send({ type: 'account.resume', platform: 'Instagram' });
    assert.equal(db.plan.next.ticket, ticket);
    await assert.rejects(client.workspace({ type: 'chat', text: '继续', project: db.p.id, rev }), {
      status: 409,
    });
    await batch({ done: true });
    assert.equal(db.plan.next.platform, 'Instagram');
    assert.equal(db.plan.next.cursor, marker);
    await send({ type: 'chat', text: '额度用尽' });
    assert.equal(db.plan.status, 'quota');
    console.log(
      'PASS persisted after restart, stale write rejected, outstanding receipt preserved, resumed cursor and quota stop',
      db.rev,
    );
  } else throw Error('Specify prepare or verify');
} finally {
  client.close();
}

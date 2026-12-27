import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueueFullError, createQueue } from '../src/queue.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('queue membatasi jumlah task aktif dan menjalankan sisanya berurutan', async () => {
  const queue = createQueue({ concurrency: 2, maxPending: 2 });
  const jobs = [deferred(), deferred(), deferred()];
  let started = 0;
  const tasks = jobs.map((job) =>
    queue.run(async () => {
      started++;
      return job.promise;
    }),
  );

  await tick();
  assert.equal(started, 2);
  assert.deepEqual(queue.stats(), { active: 2, pending: 1 });

  jobs[0].resolve('a');
  assert.equal(await tasks[0], 'a');
  await tick();
  assert.equal(started, 3);
  assert.deepEqual(queue.stats(), { active: 2, pending: 0 });

  jobs[1].resolve('b');
  jobs[2].resolve('c');
  assert.deepEqual(await Promise.all(tasks), ['a', 'b', 'c']);
  assert.deepEqual(queue.stats(), { active: 0, pending: 0 });
});

test('queue menolak task saat antrean penuh', async () => {
  const queue = createQueue({ concurrency: 1, maxPending: 1 });
  const first = deferred();
  const second = deferred();
  const task1 = queue.run(() => first.promise);
  const task2 = queue.run(() => second.promise);

  await assert.rejects(queue.run(async () => 'too many'), QueueFullError);
  assert.deepEqual(queue.stats(), { active: 1, pending: 1 });

  first.resolve('one');
  assert.equal(await task1, 'one');
  await tick();
  assert.deepEqual(queue.stats(), { active: 1, pending: 0 });

  second.resolve('two');
  assert.equal(await task2, 'two');
  await tick();
  assert.deepEqual(queue.stats(), { active: 0, pending: 0 });
});

test('task yang gagal meneruskan error dan tidak mengunci slot', async () => {
  const queue = createQueue({ concurrency: 1 });
  await assert.rejects(
    queue.run(async () => {
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal(await queue.run(async () => 42), 42);
  await tick();
  assert.deepEqual(queue.stats(), { active: 0, pending: 0 });
});

test('createQueue memvalidasi opsi', () => {
  assert.throws(() => createQueue({ concurrency: 0 }), /concurrency/);
  assert.throws(() => createQueue({ maxPending: -1 }), /maxPending/);
});

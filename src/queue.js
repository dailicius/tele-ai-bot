export class QueueFullError extends Error {
  constructor() {
    super('Antrean penuh');
    this.name = 'QueueFullError';
  }
}

export function createQueue({ concurrency = 2, maxPending = 20 } = {}) {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('concurrency harus bilangan bulat >= 1');
  }
  if (!Number.isInteger(maxPending) || maxPending < 0) {
    throw new Error('maxPending harus bilangan bulat >= 0');
  }

  let active = 0;
  const waiting = [];

  function start(job) {
    active++;
    Promise.resolve()
      .then(job.task)
      .then(job.resolve, job.reject)
      .finally(() => {
        active--;
        drain();
      });
  }

  function drain() {
    while (active < concurrency && waiting.length > 0) {
      start(waiting.shift());
    }
  }

  return {
    run(task) {
      return new Promise((resolve, reject) => {
        if (active < concurrency && waiting.length === 0) {
          start({ task, resolve, reject });
        } else if (waiting.length >= maxPending) {
          reject(new QueueFullError());
        } else {
          waiting.push({ task, resolve, reject });
        }
      });
    },
    stats() {
      return { active, pending: waiting.length };
    },
  };
}

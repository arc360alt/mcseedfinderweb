// A pool of engine workers with a priority queue. Map tiles nearest the centre of the view go
// first; when the world changes, queued work for the old world is dropped.

const WORKER_URL = new URL('./engine-worker.js', import.meta.url);

class Worker1 {
  constructor(pool) {
    this.pool = pool;
    this.busy = null;
    this.w = new Worker(WORKER_URL);
    this.w.onmessage = ({ data }) => this.pool._done(this, data);
    this.w.onerror = (e) => this.pool._crash(this, e);
  }
}

export class EnginePool {
  constructor({ size } = {}) {
    const cores = navigator.hardwareConcurrency || 4;
    this.size = size ?? Math.max(2, Math.min(12, cores - 1));
    this.workers = [];
    this.queue = [];
    this.pending = new Map();
    this.nextId = 1;
    this.module = null;
    this.listeners = new Set();
  }

  async init(wasmUrl = new URL('../engine.wasm', import.meta.url)) {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`could not load the engine (${res.status})`);
    this.module = await (WebAssembly.compileStreaming
      ? WebAssembly.compileStreaming(res).catch(async () => WebAssembly.compile(await (await fetch(wasmUrl)).arrayBuffer()))
      : WebAssembly.compile(await res.arrayBuffer()));
    const infos = await Promise.all(Array.from({ length: this.size }, () => this._spawn()));
    return infos[0];
  }

  _spawn() {
    const wk = new Worker1(this);
    this.workers.push(wk);
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject, worker: wk });
      wk.busy = id;
      wk.w.postMessage({ id, op: 'init', args: { module: this.module } });
    });
  }

  /** Queue a job. `priority`: lower runs first. `tag` groups jobs for cancellation. */
  run(op, args, { priority = 0, tag = null, transfer = [] } = {}) {
    return new Promise((resolve, reject) => {
      const job = { id: this.nextId++, op, args, priority, tag, transfer, resolve, reject };
      this.queue.push(job);
      this._pump();
    });
  }

  /** Drop queued (not yet running) jobs whose tag matches `pred`. They reject with 'cancelled'. */
  cancel(pred) {
    const keep = [];
    for (const j of this.queue) {
      if (pred(j.tag)) j.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
      else keep.push(j);
    }
    this.queue = keep;
  }

  /** Re-rank queued jobs (e.g. by distance to the new view centre). */
  reprioritize(fn) {
    for (const j of this.queue) j.priority = fn(j);
  }

  get queued() { return this.queue.length; }
  get active() { return this.workers.filter((w) => w.busy).length; }

  onActivity(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  _notify() { for (const cb of this.listeners) cb(this.queued + this.active); }

  _pump() {
    if (!this.queue.length) { this._notify(); return; }
    for (const wk of this.workers) {
      if (wk.busy || !this.queue.length) continue;
      let best = 0;
      for (let i = 1; i < this.queue.length; i++) if (this.queue[i].priority < this.queue[best].priority) best = i;
      const job = this.queue.splice(best, 1)[0];
      wk.busy = job.id;
      this.pending.set(job.id, { resolve: job.resolve, reject: job.reject, worker: wk });
      wk.w.postMessage({ id: job.id, op: job.op, args: job.args }, job.transfer);
    }
    this._notify();
  }

  _done(wk, { id, ok, result, error, fatal }) {
    const p = this.pending.get(id);
    this.pending.delete(id);
    wk.busy = null;
    if (p) ok ? p.resolve(result) : p.reject(new Error(error));
    if (fatal) this._replace(wk);
    this._pump();
  }

  _crash(wk, e) {
    for (const [id, p] of this.pending) {
      if (p.worker === wk) { p.reject(new Error(e.message || 'worker crashed')); this.pending.delete(id); }
    }
    this._replace(wk);
  }

  _replace(wk) {
    wk.w.terminate();
    this.workers = this.workers.filter((w) => w !== wk);
    this._spawn().then(() => this._pump(), () => {});
  }

  terminate() {
    for (const wk of this.workers) wk.w.terminate();
    this.workers = [];
    for (const j of this.queue) j.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
    this.queue = [];
  }
}

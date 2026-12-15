/**
 * System CPU, memory, and macOS GPU telemetry samplers for the MCP App host.
 * Mirrors the root DeepSeek Harness CpuSampler / GpuSampler behavior cleanly.
 */
import * as os from 'node:os';
import process from 'node:process';
import { execFile } from 'node:child_process';

const CPU_HISTORY = 180; // 6 minutes at 2s

function round2(n) {
  return Math.round(n * 100) / 100;
}

function osCpuTimes() {
  let idle = 0;
  let total = 0;
  const cpus = os.cpus();
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total, cores: Math.max(1, cpus.length) };
}

export class CpuSampler {
  constructor() {
    this.prevOs = osCpuTimes();
    this.prevProc = process.cpuUsage();
    this.prevAt = Date.now();
    this.samples = [];
    this.now = null;
    this.sample();
  }

  sample() {
    const at = Date.now();
    const elapsed = Math.max(1, at - this.prevAt);
    const osNow = osCpuTimes();
    const osTotalDelta = osNow.total - this.prevOs.total;
    const osIdleDelta = osNow.idle - this.prevOs.idle;
    const sysPct = osTotalDelta > 0 ? 100 * (1 - osIdleDelta / osTotalDelta) : 0;

    const proc = process.cpuUsage(this.prevProc);
    const procMs = (proc.user + proc.system) / 1000;
    const { cores } = osNow;
    const procPct = ((procMs / elapsed) * 100) / cores;

    const mem = process.memoryUsage();
    const total = os.totalmem();
    const free = os.freemem();
    this.now = {
      at,
      sysPct: round2(sysPct),
      procPct: round2(procPct),
      procPctOfCore: round2((procMs / elapsed) * 100),
      cores,
      loadavg: os.loadavg().map(round2),
      memSys: { total, free, used: total - free },
      memProc: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal },
      procUptimeSec: Math.floor(process.uptime()),
      sysUptimeSec: Math.floor(os.uptime()),
      platform: `${os.type()} ${os.release()} (${os.arch()})`,
      node: process.version,
      pid: process.pid,
    };
    this.samples.push({ at, sysPct: this.now.sysPct, procPct: this.now.procPct, rss: mem.rss });
    if (this.samples.length > CPU_HISTORY) this.samples.splice(0, this.samples.length - CPU_HISTORY);
    this.prevOs = osNow;
    this.prevProc = process.cpuUsage();
    this.prevAt = at;
  }
}

export class GpuSampler {
  constructor() {
    this.now = null;
    this.samples = [];
    this.busy = false;
    this.disposed = false;
    this.info = null;
    this.sample();
  }

  dispose() {
    this.disposed = true;
  }

  sample() {
    if (process.platform !== 'darwin' || this.busy || this.disposed) return;
    this.busy = true;
    execFile(
      'ioreg',
      ['-r', '-c', 'IOAccelerator', '-l', '-w0'],
      { timeout: 5000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        this.busy = false;
        if (this.disposed || err || typeof stdout !== 'string') return;
        try {
          const stats = [...stdout.matchAll(/"PerformanceStatistics"\s*=\s*\{([^}]*)\}/g)]
            .map((m) => {
              const get = (key) => {
                const hit = new RegExp(`"${key}"\\s*=\\s*([0-9]+)`).exec(m[1]);
                return hit ? Number(hit[1]) : 0;
              };
              return {
                util: get('Device Utilization %'),
                renderer: get('Renderer Utilization %'),
                tiler: get('Tiler Utilization %'),
                memInUse: get('In use system memory'),
                memAlloc: get('Alloc system memory'),
              };
            })
            .filter((s) => s.memAlloc > 0 || s.util > 0);
          if (stats.length === 0) return;
          const best = stats.reduce((a, b) =>
            b.util > a.util || (b.util === a.util && b.memAlloc > a.memAlloc) ? b : a,
          );
          const at = Date.now();
          this.now = { at, ...best, name: this.info?.name ?? null, cores: this.info?.cores ?? null };
          this.samples.push({ at, util: best.util });
          if (this.samples.length > CPU_HISTORY) this.samples.splice(0, this.samples.length - CPU_HISTORY);
        } catch {
          // Keep last valid sample.
        }
      },
    );
    if (this.info === null) {
      this.info = {};
      execFile(
        'system_profiler',
        ['SPDisplaysDataType'],
        { timeout: 5000, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          if (this.disposed || err || typeof stdout !== 'string') return;
          const name = /Chipset Model:\s*(.+)/.exec(stdout)?.[1]?.trim() ?? null;
          const coresRaw = /Total Number of Cores:\s*([0-9]+)/.exec(stdout)?.[1];
          this.info = { name, cores: coresRaw ? Number(coresRaw) : null };
          if (this.now !== null) {
            this.now.name = name;
            this.now.cores = this.info.cores;
          }
        },
      );
    }
  }
}

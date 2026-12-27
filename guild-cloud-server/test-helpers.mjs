// Test helpers (not part of the server).
import net from 'node:net';

/**
 * Waits until `check` returns something truthy, and returns it. For things the
 * server does in its own time: a fixed sleep is too short on a busy CI runner.
 * A check that throws (a file not there yet) counts as "not yet".
 */
export const until = async (check, what = String(check), timeoutMs = 10000) => {
  const deadline = Date.now() + timeoutMs;
  let last;
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
      last = undefined;
    } catch (error) {
      last = error;
    }
    if (Date.now() > deadline) throw new Error(`Timed out after ${timeoutMs} ms waiting for: ${what}`, { cause: last });
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

const canListen = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });

/**
 * A free port for a server started in a child process. Not `listen(0)`: the
 * system hands that port out again, to a test file running at the same time or
 * to an outgoing connection, before the child listens on it (EADDRINUSE). It
 * never picks from below 32768 (Linux) or 49152 (Windows) by itself.
 */
export const freePort = async () => {
  for (let i = 0; i < 100; i += 1) {
    const port = 20000 + Math.floor(Math.random() * 12000);
    if (await canListen(port)) return port;
  }
  throw new Error('No free port between 20000 and 32000');
};

/** Stops a child process and waits until it is gone, so its folder can be deleted. */
export const stopChild = async (child) => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((resolve) => child.once('exit', resolve));
  child.kill();
  await gone;
};

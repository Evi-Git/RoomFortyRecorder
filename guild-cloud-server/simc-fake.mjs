// A stand-in for simc in the simc-runner / simc-queue tests. What it does comes
// from mode.json beside the copy that runs; each run is noted in calls.jsonl.
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(process.argv[1]);
const read = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(here, 'mode.json'), 'utf8'));
  } catch {
    return {};
  }
};
const mode = read();
const [inFile, outArg] = process.argv.slice(2);
const input = fs.readFileSync(inFile, 'utf8');
const names = [...new Set([...input.matchAll(/^profileset\."([^"]+)"/gm)].map((m) => m[1]))];
fs.appendFileSync(path.join(here, 'calls.jsonl'), `${JSON.stringify({ pid: process.pid, input, names, env: Object.keys(process.env) })}\n`);

// Runs until the test changes the mode.
while (read().hold) await new Promise((resolve) => setTimeout(resolve, 20));

// More than a pipe holds: it stalls unless the server reads it.
process.stdout.write('progress\n'.repeat(100000));
if (mode.flood) {
  fs.writeFileSync('flood.html', Buffer.alloc(mode.flood));
}
if (mode.hang || mode.flood || input.includes(`target_error=${mode.hangStage}\n`)) {
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 1000);
} else if (mode.crash) {
  process.stderr.write('Something broke\n');
  process.exitCode = 1;
} else {
  const unknown = names.find((n) => (mode.unknown ?? []).includes(Number(n.split('/')[3])));
  if (unknown) {
    process.stderr.write(`Error: Profileset '${unknown}': Player 'Baseline': no such item\n`);
    process.exitCode = 82;
  } else {
    const gain = (id) => mode.gains?.[id] ?? 1.02;
    fs.writeFileSync(
      outArg.slice('json2='.length),
      JSON.stringify({
        version: '1210-01',
        sim: {
          options: { fight_style: 'Patchwerk', max_time: 300, desired_targets: Number(/^desired_targets=(\d+)$/m.exec(input)?.[1] ?? 1) },
          players: [{ gear: mode.seen ?? {}, collected_data: { dps: { mean: 1000, mean_std_dev: 1 } } }],
          profilesets: { results: names.map((name) => ({ name, mean: 1000 * gain(name.split('/')[3]), mean_error: 2 })) },
        },
      }),
    );
  }
}

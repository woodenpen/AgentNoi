/** Offline regression suite for selective recomputation. Each text worker sums small integers
 * from its own assignment, handoffs and requested evidence. No provider or private profile. */
import assert from "node:assert/strict";
import { setImmediate as yieldTurn } from "node:timers/promises";
import { Store } from "../packages/core/src/store.ts";
import type { TeamModel } from "../packages/core/src/team-model.ts";
import {
  createWorkPlan,
  type TextAssignment,
  type WorkRun,
  workStatus,
} from "../packages/core/src/work-plan.ts";
import { reviseWork } from "../packages/core/src/work-revision.ts";
import { runWork } from "../packages/core/src/work-team.ts";

type Node = { base: number; needs: number[]; offer?: number; read?: number };
const key = (i: number) => `n${i}`;
function graph(seed: number) {
  let state = seed;
  const pick = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * n);
  };
  const size = 6 + pick(7);
  // Every graph has a fork, a join, a reader and a worker that ignores the same offer.
  const nodes: Node[] = [
    { base: 1, needs: [] },
    { base: 2, needs: [] },
    { base: 3, needs: [0] },
    { base: 4, needs: [1], offer: 0, read: 0 },
    { base: 5, needs: [1], offer: 0 },
    { base: 6, needs: [2, 3] },
  ];
  for (let n = 6; n < size; n++) {
    const needs = [...new Set(Array.from({ length: pick(4) }, () => pick(n)))];
    const offer = pick(n);
    const node: Node = { base: 1 + pick(31), needs };
    if (!needs.includes(offer) && pick(4)) {
      node.offer = offer;
      if (!pick(2)) node.read = offer;
    }
    nodes.push(node);
  }
  const order = nodes.map((_, i) => i);
  for (let i = size - 1; i > 0; i--) {
    const j = pick(i + 1),
      a = order[i],
      b = order[j];
    assert(a !== undefined && b !== undefined);
    order[i] = b;
    order[j] = a;
  }
  const change = pick(4) ? 0 : pick(size);
  const updated = nodes.map((node, i) =>
    i === change ? { ...node, base: node.base + 1 + pick(9) } : node,
  );
  return { nodes, order, change, updated };
}
// Independent oracle. It uses numeric indices only and never calls a scheduler or impact helper.
function oracle(nodes: Node[]) {
  const values: number[] = [];
  for (const node of nodes) {
    const parents = node.read === undefined ? node.needs : [...node.needs, node.read];
    let value = node.base;
    for (const index of parents) {
      const prior = values[index];
      assert(prior !== undefined);
      value += prior;
    }
    values.push(value);
  }
  return values.map(String);
}
function build(store: Store, nodes: Node[], order: number[]) {
  return createWorkPlan(store, {
    goal: "Compute the subtotals",
    steps: order.map((i) => {
      const node = nodes[i];
      assert(node);
      return {
        key: key(i),
        mode: "text",
        needs: node.needs.map(key),
        contextFrom: node.offer === undefined ? [] : [key(node.offer)],
        task: JSON.stringify({
          base: node.base,
          read: node.read === undefined ? undefined : key(node.read),
        }),
        deliverable: "Integer subtotal",
      };
    }),
  }).id;
}
const sorted = (run: WorkRun) =>
  run.steps.toSorted((a, b) => Number(a.key.slice(1)) - Number(b.key.slice(1)));
const outputs = (run: WorkRun) => sorted(run).map((s) => s.output);

async function execute(store: Store, id: string, width: number, maxCalls: number, seed: number) {
  let decisions = 0,
    generations = 0,
    reads = 0,
    rounds = 0;
  const model: TeamModel = {
    ref: "offline/subtotals",
    complete: async (_rules, raw, signal, format) => {
      signal.throwIfAborted();
      const packet = JSON.parse(raw) as TextAssignment;
      const current = packet.step.key;
      // Perturb the completion order without using a wall-clock threshold.
      if ((seed + Number(current.slice(1))) % 3 === 0) await yieldTurn();
      const { base, read } = JSON.parse(packet.step.task) as { base: number; read?: string };
      const evidence = packet.evidence?.find((e) => e.key === read);
      if (format?.name === "noi_context_choice") {
        decisions++;
        if (read && !evidence) {
          assert(packet.sources?.some((s) => s.key === read));
          return JSON.stringify({ source: read, missing: "subtotal" });
        }
        return JSON.stringify({ source: "", missing: "" });
      }
      generations++;
      const amendment = packet.amendments?.findLast((c) => c.step === current);
      let value = Number(amendment?.text ?? base);
      for (const input of packet.inputs) value += Number(input.output);
      if (read) {
        assert(evidence);
        value += Number(evidence.text);
      }
      assert(Number.isSafeInteger(value));
      return String(value);
    },
  };
  for (;;) {
    assert(++rounds <= 60, "No progress within sixty rounds");
    const before = decisions + generations;
    const run = await runWork(store, id, { model }, { width, maxCalls });
    const round = run.rounds?.at(-1);
    assert(round);
    assert(round.peak <= width);
    const calls = decisions + generations - before;
    assert.equal(round.decisions + round.generations, calls);
    assert(calls > 0 && calls <= maxCalls);
    reads += round.reads;
    if (workStatus(run) === "delivered") {
      assert.equal(round.state, "done");
      return { run, calls: decisions + generations, reads, generations, rounds };
    }
    assert.equal(round.state, "limited");
  }
}

const stats = {
  cases: 0,
  steps: 0,
  changedSteps: 0,
  initialCalls: 0,
  rerunCalls: 0,
  cleanCalls: 0,
  skippedGenerations: 0,
  savedCalls: 0,
  incrementalReads: 0,
  extraRounds: 0,
};
async function evaluate(seed: number, round: number) {
  const { nodes, order, change, updated } = graph(seed);
  const expected = oracle(updated),
    original = oracle(nodes);
  const changed = expected.map((n, i) => n !== original[i]);
  const target = updated[change];
  assert(target);
  const width = 1 + (round % 4),
    cap = 1 + (Math.floor(round / 4) % 4);
  const store = Store.open(":memory:");
  try {
    const id = build(store, nodes, order);
    const first = await execute(store, id, width, 60, seed);
    assert.deepEqual(outputs(first.run), original, "Initial result diverged from oracle");
    const revised = reviseWork(store, id, key(change), { text: String(target.base) });
    assert.deepEqual(
      sorted(revised).map((s) => s.state !== "done"),
      changed,
      "Wrong impact set",
    );
    const incremental = await execute(store, id, width, 60, seed);
    const stress = Store.open(":memory:");
    let limited: Awaited<ReturnType<typeof execute>>;
    try {
      // Same ID and source versions in a separate database. Resume from this snapshot with a tight budget.
      stress.workTeams.create(revised);
      limited = await execute(stress, id, width, cap, seed);
    } finally {
      stress.close();
    }
    assert.deepEqual(outputs(limited.run), expected, "Resuming lost a result");
    assert.equal(limited.calls, incremental.calls, "Resuming duplicated a logical call");
    assert.equal(limited.reads, incremental.reads, "Resuming duplicated a read");
    assert.equal(limited.generations, incremental.generations);
    const clean = await execute(store, build(store, updated, order), width, 60, seed);
    assert.deepEqual(outputs(incremental.run), expected, "Selective result diverged from oracle");
    assert.deepEqual(outputs(clean.run), expected, "Full recomputation diverged from oracle");
    assert.deepEqual(outputs(incremental.run), outputs(clean.run));
    const affected = changed.filter(Boolean).length;
    assert.equal(incremental.generations, affected);
    assert.equal(clean.generations, nodes.length);
    assert(incremental.calls <= clean.calls);
    assert.equal(
      incremental.reads,
      nodes.filter((s, i) => changed[i] && s.read !== undefined).length,
    );
    stats.cases++;
    stats.steps += nodes.length;
    stats.changedSteps += affected;
    stats.initialCalls += first.calls;
    stats.rerunCalls += incremental.calls;
    stats.cleanCalls += clean.calls;
    stats.skippedGenerations += clean.generations - incremental.generations;
    stats.savedCalls += clean.calls - incremental.calls;
    stats.incrementalReads += incremental.reads;
    stats.extraRounds += limited.rounds - 1;
  } finally {
    store.close();
  }
}

const flags = process.argv.slice(2);
const json = flags.includes("--json");
let start = 0,
  cases = 64;
for (let i = 0; i < flags.length; i++) {
  const flag = flags[i];
  if (flag === "--json") continue;
  if (flag !== "--start" && flag !== "--cases") throw Error("Use --start N, --cases N or --json.");
  const value = Number(flags[++i]);
  if (!Number.isSafeInteger(value) || value < 0) throw Error("Use a nonnegative integer.");
  if (flag === "--start") start = value;
  else cases = value;
}
if (start > 1_000_000 || cases < 1 || cases > 1024)
  throw Error("Choose start 0–1000000 and 1–1024 cases.");
for (let i = start; i < start + cases; i++) {
  try {
    await evaluate((2026 + Math.imul(i, 17189)) >>> 0, i);
  } catch (error) {
    console.error(`Reproduce with node scripts/noi-schedule-eval.ts --start ${i} --cases 1`);
    throw error;
  }
}
const report = {
  kind: "Offline deterministic graph regression",
  start,
  ...stats,
  boundedReplayMatched: true,
  callReductionPercent: Number(((100 * stats.savedCalls) / stats.cleanCalls).toFixed(2)),
};
if (json) console.log(JSON.stringify(report));
else {
  console.log(
    `${cases} generated graphs · every step matched the independent calculation and a clean run.`,
  );
  console.log(
    `Regenerated ${stats.changedSteps}/${stats.steps} steps after an edit. Reused ${stats.skippedGenerations}.`,
  );
  console.log(
    `Logical calls after the change: ${stats.rerunCalls} selective vs ${stats.cleanCalls} full. Initial calls excluded: ${stats.initialCalls}.`,
  );
  console.log(
    `${stats.extraRounds} resumptions. Scripted workers, no network. This does not measure model quality, tokens or price.`,
  );
}

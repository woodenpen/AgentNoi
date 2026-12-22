import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "@agentherd/core";
import { expect, it, vi } from "vitest";
import { LocalEmbedder } from "../src/embedder.ts";

const pipeline = vi.hoisted(() => vi.fn());
vi.mock("@huggingface/transformers", () => ({ env: {}, pipeline }));

it("E2E-NOI-LOCAL-RECALL uses keywords immediately and vectors once the background load finishes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noi-recall-"));
  const store = Store.open(":memory:");
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  const extract = vi.fn(async () => ({ tolist: () => [new Float32Array([1, 0])] }));
  pipeline.mockImplementation(async () => {
    await ready;
    return extract;
  });
  try {
    const embedder = new LocalEmbedder(dir);
    store.memory.write(
      [
        {
          op: "add",
          kind: "owner",
          abstract: "Use numbered checklists",
          evidence: "I prefer numbered checklists.",
        },
      ],
      { actor: "herder", source: "said" },
    );
    embedder.warm();
    const hits = await store.memory.searchHybrid("checklists", embedder);
    expect(hits[0]?.abstract).toBe("Use numbered checklists");
    expect(extract).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(pipeline).toHaveBeenCalledTimes(1));
    release();
    await vi.waitFor(async () => {
      expect(await embedder.embed(["checklists"])).toEqual([new Float32Array([1, 0])]);
    });
    expect(pipeline).toHaveBeenCalledTimes(1);
  } finally {
    release();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { progressList, type ProgressList } from "../shared/contracts.ts";

export type Entry = { workspaceId: string; list: ProgressList };

const entrySchema = z.object({ workspaceId: z.string(), list: progressList });

// A file unchanged this long goes at load: archived agents' lists and those of agents paseo deleted (no hook).
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

// Agent ids come from hooks and from client RPCs: the typeof check covers callers that skip the schema.
export const validId = (id: string): boolean => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);

export class ProgressStore {
  private readonly root: string;
  private readonly chains = new Map<string, Promise<void>>();

  constructor(root: string) {
    this.root = root;
  }

  private file(agentId: string, folder = this.root): string {
    return path.join(folder, `${agentId}.json`);
  }

  private get archived(): string {
    return path.join(this.root, "archived");
  }

  // One agent's writes and removes run in order, so an older write never lands after a newer one.
  private queue(agentId: string, job: () => Promise<void>): Promise<void> {
    const next = (this.chains.get(agentId) ?? Promise.resolve()).catch(() => {}).then(job);
    this.chains.set(agentId, next);
    const forget = () => {
      if (this.chains.get(agentId) === next) this.chains.delete(agentId);
    };
    next.then(forget, forget);
    return next;
  }

  async write(agentId: string, entry: Entry): Promise<void> {
    if (!validId(agentId)) throw new Error("session-progress: invalid agent id");
    const file = this.file(agentId);
    await this.queue(agentId, async () => {
      await mkdir(this.root, { recursive: true });
      // Through a temp file, so a crash mid-write never leaves half a list behind.
      await writeFile(`${file}.tmp`, JSON.stringify(entry));
      await rename(`${file}.tmp`, file);
    });
  }

  // An archived agent's list leaves the board but stays on disk: paseo unarchives an agent on its next prompt.
  async archive(agentId: string): Promise<void> {
    if (!validId(agentId)) return;
    await this.queue(agentId, async () => {
      await mkdir(this.archived, { recursive: true });
      await rename(this.file(agentId), this.file(agentId, this.archived)).catch((error: unknown) => {
        if (!missing(error)) throw error;
      });
    });
  }

  // Moves an archived list back and returns it; null when the agent has none.
  async restore(agentId: string): Promise<Entry | null> {
    if (!validId(agentId)) return null;
    let entry: Entry | null = null;
    await this.queue(agentId, async () => {
      const from = this.file(agentId, this.archived);
      let text: string;
      try {
        text = await readFile(from, "utf8");
      } catch (error) {
        if (missing(error)) return;
        throw error;
      }
      entry = entrySchema.parse(JSON.parse(text));
      await rename(from, this.file(agentId));
    });
    return entry;
  }

  // Deletes the folder's lists that are too old and returns the agent ids of the rest.
  private async fresh(folder: string, now: Date): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(folder);
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
    const ids: string[] = [];
    for (const name of names) {
      const agentId = name.slice(0, -".json".length);
      if (!name.endsWith(".json") || !validId(agentId)) continue;
      const file = path.join(folder, name);
      if (now.getTime() - (await stat(file)).mtimeMs > MAX_AGE_MS) await rm(file, { force: true });
      else ids.push(agentId);
    }
    return ids;
  }

  // Loads the lists of agents that are not archived.
  async load(now = new Date()): Promise<Map<string, Entry>> {
    await this.fresh(this.archived, now);
    const entries = new Map<string, Entry>();
    for (const agentId of await this.fresh(this.root, now)) {
      // A corrupt or foreign file costs only itself.
      try {
        entries.set(agentId, entrySchema.parse(JSON.parse(await readFile(this.file(agentId), "utf8"))));
      } catch (error) {
        console.error(`skipping ${agentId}.json`, error);
      }
    }
    return entries;
  }
}

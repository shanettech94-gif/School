/**
 * Lets one module ask "is this record still used anywhere?" without importing every module that might use it.
 * Each module that stores a reference registers a link at start-up; the owner checks the links before a delete
 * or a rename.
 */
export type RecordLink<Key> = {
  /** How one use is described, e.g. (n) => `${n} student${n === 1 ? "" : "s"}`. */
  describe: (count: number) => string;
  count: (key: Key) => Promise<number> | number;
};

export class RecordLinks<Key> {
  private readonly links: RecordLink<Key>[] = [];

  register(link: RecordLink<Key>) {
    this.links.push(link);
  }

  /** Descriptions of every place that still uses the record, e.g. ["3 students", "1 teacher"]. */
  async usages(key: Key) {
    const counts = await Promise.all(this.links.map(async (link) => ({ link, count: await link.count(key) })));
    return counts.filter(({ count }) => count > 0).map(({ link, count }) => link.describe(count));
  }
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export function listUsages(usages: string[]) {
  if (usages.length <= 1) return usages.join("");
  return `${usages.slice(0, -1).join(", ")} and ${usages[usages.length - 1]}`;
}

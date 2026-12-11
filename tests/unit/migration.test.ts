import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_BYTES, STORED_IMAGE_MAX_DIMENSION } from "../../src/config/limits";
import { LETTER_LIMITS } from "../../src/features/experience/types";
import { COLOR_MODES } from "../../src/features/particles/engine/types";

const dir = join(process.cwd(), "supabase/migrations");
const sql = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(join(dir, f), "utf8"))
  .join("\n");

/** The database must enforce exactly the limits the app shows and validates. */
describe("database migration matches the app's limits", () => {
  it("photos bucket: private, size limit = MAX_UPLOAD_BYTES, accepted types", () => {
    const m = sql.match(/insert into storage\.buckets[^;]*values \('photos', 'photos', (\w+), (\d+), array\[([^\]]+)\]\)/);
    expect(m).not.toBeNull();
    expect(m![1]).toBe("false");
    expect(Number(m![2])).toBe(MAX_UPLOAD_BYTES);
    expect(m![3]!.split(",").map((s) => s.trim().replace(/'/g, ""))).toEqual([...ACCEPTED_IMAGE_TYPES]);
  });

  it("letter limits", () => {
    expect(sql).toContain(`char_length(sender_name) <= ${LETTER_LIMITS.name}`);
    expect(sql).toContain(`char_length(btrim(recipient_name)) between 1 and ${LETTER_LIMITS.name}`);
    expect(sql).toContain(`char_length(title) <= ${LETTER_LIMITS.title}`);
    expect(sql).toContain(`char_length(btrim(body)) between 1 and ${LETTER_LIMITS.body}`);
    expect(sql).toContain(`char_length(final_message) <= ${LETTER_LIMITS.finalMessage}`);
    expect(sql).toContain(`auto_continue_seconds between ${LETTER_LIMITS.autoMin} and ${LETTER_LIMITS.autoMax}`);
  });

  it("colour modes and stored photo size", () => {
    expect(sql).toContain(`color_mode in (${COLOR_MODES.map((c) => `'${c}'`).join(", ")})`);
    expect(sql).toContain(`photo_width between 1 and ${STORED_IMAGE_MAX_DIMENSION}`);
    expect(sql).toContain(`photo_height between 1 and ${STORED_IMAGE_MAX_DIMENSION}`);
  });

  it("public roles are locked out of every table", () => {
    for (const table of ["experiences", "rate_limits"]) {
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
      expect(sql).toContain(`revoke all on table public.${table} from public, anon, authenticated;`);
      expect(sql).not.toMatch(new RegExp(`create policy[^;]*on public\\.${table}`, "i"));
    }
    expect(sql).not.toMatch(/create policy[^;]*on storage\.objects/i);
    expect(sql).not.toMatch(/grant [^;]* to (anon|authenticated)/i);
  });
});

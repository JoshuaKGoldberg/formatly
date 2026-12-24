import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resolveFormatter } from "./resolveFormatter.ts";

// This test intentionally doesn't mock anything, to read real files.

let directory: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

describe("resolveFormatter (integration)", () => {
	it("resolves with prettier when the closest package.yaml has a prettier key", async () => {
		const child = path.join(directory, "child");
		await fs.mkdir(path.join(child, "package.yaml"), { recursive: true });
		await fs.writeFile(
			path.join(directory, "package.yaml"),
			"name: example\nprettier:\n  semi: false\n",
		);

		const formatter = await resolveFormatter(child);

		expect(formatter?.name).toBe("prettier");
	});
});

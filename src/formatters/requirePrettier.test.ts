import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
	clearPrettierConfigCache,
	requirePrettier,
} from "./requirePrettier.ts";

let directory: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

describe(clearPrettierConfigCache, () => {
	it("waits for every loaded Prettier to clear when projects have their own copies", async () => {
		const copies = await Promise.all(
			["first", "second"].map(async (name) => {
				const cwd = path.join(directory, name);
				const packageDirectory = path.join(cwd, "node_modules", "prettier");

				await fs.mkdir(packageDirectory, { recursive: true });
				await fs.writeFile(
					path.join(packageDirectory, "index.js"),
					`exports.clearConfigCache = async () => {
						await new Promise((resolve) => setImmediate(resolve));
						exports.cleared = true;
					};`,
				);

				return requirePrettier(cwd);
			}),
		);

		await clearPrettierConfigCache();

		expect(copies).toEqual([
			expect.objectContaining({ cleared: true }),
			expect.objectContaining({ cleared: true }),
		]);
	});
});

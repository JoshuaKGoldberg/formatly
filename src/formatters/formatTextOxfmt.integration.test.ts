import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkPackage } from "../tests/linkPackage.ts";
import { formatTextOxfmt } from "./formatTextOxfmt.ts";

let directory: string;

beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "formatly-"));

	await linkPackage(directory, "oxfmt");
});

afterEach(async () => {
	await fs.rm(directory, { force: true, recursive: true });
});

describe("formatTextOxfmt (integration)", () => {
	it("formats a supported file", async () => {
		const result = await formatTextOxfmt({
			cwd: directory,
			filePath: path.join(directory, "index.ts"),
			text: "const value   =   1\n",
		});

		expect(result).toEqual({ formatted: "const value = 1;\n" });
	});

	it("resolves as unsupported for a file type oxfmt can't format", async () => {
		const text = "some data\n";

		const result = await formatTextOxfmt({
			cwd: directory,
			filePath: path.join(directory, "data.unknown"),
			text,
		});

		expect(result).toEqual({ unsupported: true });
	});

	it.each([
		["const invalid =", "an incomplete statement"],
		[
			"Unsupported file type for stdin-filepath",
			"a line matching the unsupported message",
		],
	])(
		"resolves with oxfmt's error for a supported file containing %j (%s)",
		async (text) => {
			const result = await formatTextOxfmt({
				cwd: directory,
				filePath: path.join(directory, "index.ts"),
				text,
			});

			expect(result).toEqual({
				error: expect.objectContaining({
					message: expect.stringContaining("index.ts"),
				}),
			});
		},
	);
});

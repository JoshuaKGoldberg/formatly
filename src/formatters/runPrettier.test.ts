import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { runPrettier } from "./runPrettier.ts";

const mockRequire = vi.fn();

vi.mock("node:module", () => ({
	createRequire: () => mockRequire,
}));

const mockRunPackageFormatterCommand = vi.fn();

vi.mock("./runFormatterCommand.ts", () => ({
	get runPackageFormatterCommand() {
		return mockRunPackageFormatterCommand;
	},
}));

const options = {
	cwd: ".",
	patterns: ["."],
};

describe(runPrettier, () => {
	it("formats with the command when requiring the internal CLI modules fails", async () => {
		mockRequire.mockImplementation(() => {
			throw new Error("Module not found");
		});

		await runPrettier(options);

		expect(mockRequire.mock.calls).toEqual([
			["prettier/internal/legacy-cli.mjs"],
			["prettier/internal/cli.mjs"],
		]);
		expect(mockRunPackageFormatterCommand).toHaveBeenCalledWith(
			{ args: ["--write", "--ignore-unknown"], command: "prettier" },
			options,
		);
	});

	it("formats with the command without requiring the internal CLI module when cwd is not the process cwd", async () => {
		const cwd = path.resolve("elsewhere");

		await runPrettier({ ...options, cwd });

		expect(mockRequire).not.toHaveBeenCalled();
		expect(mockRunPackageFormatterCommand).toHaveBeenCalledWith(
			{ args: ["--write", "--ignore-unknown"], command: "prettier" },
			{ ...options, cwd },
		);
	});

	it("formats with the internal legacy CLI module when requiring it succeeds", async () => {
		const mockPrettierCli = {
			run: vi.fn(),
		};
		mockRequire.mockReturnValueOnce(mockPrettierCli);

		await runPrettier(options);

		expect(mockRequire.mock.calls).toEqual([
			["prettier/internal/legacy-cli.mjs"],
			["prettier"],
		]);
		expect(mockRunPackageFormatterCommand).not.toHaveBeenCalled();
		expect(mockPrettierCli.run).toHaveBeenCalledWith([
			"--log-level",
			"warn",
			"--write",
			"--ignore-unknown",
			...options.patterns,
		]);
	});

	it("reports the exit code set by the internal CLI module and restores the previous one", async () => {
		const mockPrettierCli = {
			run: vi.fn(() => {
				process.exitCode = 2;
			}),
		};
		mockRequire.mockReturnValueOnce(mockPrettierCli);

		const result = await runPrettier(options);

		expect(result).toEqual({ code: 2, runner: "virtual" });
		expect(process.exitCode).toBeUndefined();
	});

	it("keeps exit codes separate for concurrent runs", async () => {
		const mockPrettierCli = {
			run: vi.fn(async (rawArguments: string[]) => {
				await Promise.resolve();
				if (rawArguments.includes("bad.ts")) {
					process.exitCode = 2;
				}
			}),
		};
		mockRequire.mockReturnValue(mockPrettierCli);

		const results = await Promise.all([
			runPrettier({ ...options, patterns: ["bad.ts"] }),
			runPrettier({ ...options, patterns: ["good.ts"] }),
		]);

		expect(results).toEqual([
			{ code: 2, runner: "virtual" },
			{ code: 0, runner: "virtual" },
		]);
		mockRequire.mockReset();
	});

	it("restores the previous exit code when the internal CLI module throws", async () => {
		const error = new Error("Oops");
		mockRequire.mockReturnValueOnce({
			run: vi.fn(() => {
				process.exitCode = 2;
				throw error;
			}),
		});

		await expect(runPrettier(options)).rejects.toBe(error);
		expect(process.exitCode).toBeUndefined();
	});

	it("formats with the internal pre-3.6 CLI module when requiring the legacy one fails", async () => {
		const mockPrettierCli = {
			run: vi.fn(),
		};
		mockRequire
			.mockImplementationOnce(() => {
				throw new Error("Module not found");
			})
			.mockReturnValueOnce(mockPrettierCli);

		await runPrettier(options);

		expect(mockRequire.mock.calls).toEqual([
			["prettier/internal/legacy-cli.mjs"],
			["prettier/internal/cli.mjs"],
			["prettier"],
		]);
		expect(mockRunPackageFormatterCommand).not.toHaveBeenCalled();
		expect(mockPrettierCli.run).toHaveBeenCalledWith([
			"--log-level",
			"warn",
			"--write",
			"--ignore-unknown",
			...options.patterns,
		]);
	});

	it("passes dryRun to the command when the internal CLI module is not used", async () => {
		const cwd = path.resolve("elsewhere");

		await runPrettier({ ...options, cwd, dryRun: true });

		expect(mockRunPackageFormatterCommand).toHaveBeenCalledWith(
			{ args: ["--write", "--ignore-unknown"], command: "prettier" },
			{ ...options, cwd, dryRun: true },
		);
	});

	it("reports the command without running the internal CLI module when dryRun is true", async () => {
		const mockPrettierCli = {
			run: vi.fn(),
		};
		mockRequire.mockReturnValueOnce(mockPrettierCli);

		const result = await runPrettier({ ...options, dryRun: true });

		expect(result).toEqual({
			args: ["--write", "--ignore-unknown", ...options.patterns],
			command: "prettier",
			runner: "dry-run",
		});
		expect(mockPrettierCli.run).not.toHaveBeenCalled();
		expect(mockRunPackageFormatterCommand).not.toHaveBeenCalled();
	});
});

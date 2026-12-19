import type { ResolvedCommand } from "package-manager-detector";

import { FormatterChecker, FormatterRunner } from "../types.ts";
import {
	FormatCheckCommand,
	FormatCheckPackageCommand,
	PackageCommand,
	runFormatterCheckCommand,
	runFormatterCommand,
	runPackageFormatterCheckCommand,
	runPackageFormatterCommand,
} from "./runFormatterCommand.ts";

export function createCheckCommand(
	command: FormatCheckCommand,
): FormatterChecker {
	return async (options) => await runFormatterCheckCommand(command, options);
}

export function createCheckPackageCommand(
	command: FormatCheckPackageCommand,
): FormatterChecker {
	return async (options) =>
		await runPackageFormatterCheckCommand(command, options);
}

export function createRunCommand(command: ResolvedCommand): FormatterRunner {
	return async (options) => await runFormatterCommand(command, options);
}

export function createRunPackageCommand(
	command: PackageCommand,
): FormatterRunner {
	return async (options) => await runPackageFormatterCommand(command, options);
}

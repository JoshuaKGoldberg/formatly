import { FormatterTextRunner } from "../types.ts";
import { runPackageFormatterTextCommand } from "./runFormatterCommand.ts";

export const formatTextOxfmt: FormatterTextRunner = async (options) => {
	const result = await runPackageFormatterTextCommand(
		{
			args: (filePath) => ["--stdin-filepath", filePath],
			command: "oxfmt",
		},
		options,
	);

	// oxfmt has no way to skip unknown files when reading stdin.
	// Its code frames indent source lines, so only a line start is the message.
	return result.error &&
		/^Unsupported file type for stdin-filepath/m.test(result.error.message)
		? { unsupported: true }
		: result;
};

<h1 align="center">Formatly</h1>

<p align="center">
	Formats your code with whatever formatter your project is already using.
	🧼
</p>

<p align="center">
	<!-- prettier-ignore-start -->
	<!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
	<a href="#contributors" target="_blank"><img alt="👪 All Contributors: 6" src="https://img.shields.io/badge/%F0%9F%91%AA_all_contributors-6-21bb42.svg" /></a>
<!-- ALL-CONTRIBUTORS-BADGE:END -->
	<!-- prettier-ignore-end -->
	<a href="https://github.com/JoshuaKGoldberg/formatly/blob/main/.github/CODE_OF_CONDUCT.md" target="_blank"><img alt="🤝 Code of Conduct: Kept" src="https://img.shields.io/badge/%F0%9F%A4%9D_code_of_conduct-kept-21bb42" /></a>
	<a href="https://codecov.io/gh/JoshuaKGoldberg/formatly" target="_blank"><img alt="🧪 Coverage" src="https://img.shields.io/codecov/c/github/JoshuaKGoldberg/formatly?label=%F0%9F%A7%AA%20coverage" /></a>
	<a href="https://github.com/JoshuaKGoldberg/formatly/blob/main/LICENSE.md" target="_blank"><img alt="📝 License: MIT" src="https://img.shields.io/badge/%F0%9F%93%9D_license-MIT-21bb42.svg" /></a>
	<a href="http://npmjs.com/package/formatly" target="_blank"><img alt="📦 npm version" src="https://img.shields.io/npm/v/formatly?color=21bb42&label=%F0%9F%93%A6%20npm" /></a>
	<img alt="💪 TypeScript: Strict" src="https://img.shields.io/badge/%F0%9F%92%AA_typescript-strict-21bb42.svg" />
</p>

## Usage

`formatly` can automatically detect and format with:

- [Biome](https://biomejs.dev/formatter)
- [deno fmt](https://docs.deno.com/runtime/reference/cli/fmt)
- [dprint](https://dprint.dev)
- [Oxfmt](https://oxc.rs/docs/guide/usage/formatter)
- [Prettier](https://prettier.io)

See [Formatter Detection](#formatter-detection) for details on how they are detected.

### CLI

```shell
npx formatly <files>
```

`formatly` takes in any number of glob patterns.
It will then:

1. Detect which [supported formatter](#supported-formatters) is configured in the repository
2. Pass those glob patterns directly to the formatter

For example, to match all directories and folders in the current directory:

```shell
npx formatly *
```

To match only `.ts` files in `src/`:

```shell
npx formatly "src/**/*.ts"
```

Unknown flags are rejected rather than passed to the formatter.
To pass formatter flags or patterns that start with `-`, put them after `--`:

```shell
npx formatly -- --check src
```

#### `--dry-run`

Pass `--dry-run` to report which formatter was detected and the command that would run, without formatting anything:

```shell
npx formatly --dry-run "src/**/*.ts"
```

```plaintext
Detected prettier. 🔍
Would run: prettier --write --ignore-unknown src/**/*.ts
```

#### `--help` and `--version`

Pass `--help` (`-h`) to print usage information, or `--version` (`-v`) to print formatly's version.

### Node.js API

```shell
npm i formatly
```

The `formatly` package exports the functions used by the `formatly` CLI, as well as a `format` function for formatting text in memory and a `formatFiles` function for formatting or checking files on disk.

#### `clearConfigCache`

Clears formatter configs that were cached in memory, so that later calls load them again.

```ts
import { clearConfigCache } from "formatly";

await clearConfigCache();
```

Long-lived processes, such as those with a watch mode, should call this after formatter config files change.
Otherwise, Prettier and in-process Biome keep using the configs they first loaded.

> Note: Node.js caches imported modules, so changes to JavaScript and TypeScript Prettier configs, shared configs, and plugins still need a new process.

#### `format`

Formats a `string` of text as if it were a file at a given path, without writing to disk.

```ts
import { format } from "formatly";
import fs from "node:fs/promises";

const report = await format("console.log(123)", { filePath: "src/index.ts" });

if (report.ran && report.formatted !== undefined) {
	await fs.writeFile("src/index.ts", report.formatted);
}
```

Parameters:

1. `text: string` _(required)_: the text to format
2. `options: FormatOptions` _(required)_:
   - `filePath: string` _(required)_: path the text should be treated as being at, relative to `cwd`; formatters use it to infer the parser and apply any per-path config overrides
   - `cwd: string` _(optional)_: working directory, if not `"."`
   - `formatter: FormatterName` _(optional)_: explicit formatter to use instead of detecting one, as in [`formatly`](#formatly)
   - `order: FormatterName[]` _(optional)_: formatters to detect first, in order, as used by [`resolveFormatter`](#resolveformatter)
   - `stopDirectory: StopDirectory` _(optional)_: directory to stop searching parent directories for a config file at, as used by [`resolveFormatter`](#resolveformatter)

Resolves with a `FormatReport`, which is one of:

- `FormatlyReportError` if a formatter could not be determined, which is an object containing:
  - `message: string`
  - `ran: false`
- `FormatReportFailure` if the formatter ran but failed, such as on a syntax error, which is an object containing:
  - `error: Error`: the failure, including any output the formatter printed to stderr
  - `formatter: Formatter`: as resolved by [`resolveFormatter`](#resolveformatter)
  - `ran: true`
- `FormatReportResult` if the formatter succeeded, which is an object containing:
  - `formatted: string`: the formatted text
  - `formatter: Formatter`: as resolved by [`resolveFormatter`](#resolveformatter)
  - `ran: true`
- `FormatReportUnsupported` if the formatter doesn't support the file's type, such as Prettier without a plugin for it, which is an object containing:
  - `formatter: Formatter`: as resolved by [`resolveFormatter`](#resolveformatter)
  - `ran: true`
  - `unsupported: true`

Text is formatted by piping it through the formatter's CLI, so the formatter must be installed in the project.
Prettier is instead run in memory using the project's own installed `prettier` package when it can be resolved from `cwd`.
Biome is instead run in memory when the project installs [`@biomejs/js-api`](https://biomejs.dev/reference/js-api) along with a `@biomejs/wasm-nodejs` matching its `@biomejs/biome` version, unless its config uses `extends`, is a nested (`"root": false`) config, or enables `vcs.useIgnoreFile`.
Biome's CLI is always used for `.astro`, `.svelte`, and `.vue` files, because `@biomejs/js-api` drops their markup by default.
dprint is instead run through one long-lived `dprint editor-service` process per `cwd`, which doesn't keep the Node.js process alive while idle.

> Note: `deno fmt` can only be told the file's extension, not its path, so per-path config overrides in `deno.json` don't apply to `format`.
> `fmt.exclude` is honored by asking Deno about the file on disk, so it only applies to files that already exist.

#### `formatFiles`

Formats, or checks the formatting of, any number of files on disk in a single formatter invocation.

```ts
import { formatFiles } from "formatly";

const report = await formatFiles(["src/a.ts", "src/b.ts"], { check: true });

if (report.ran && !report.error) {
	console.log("Unformatted files:", report.changed);
}
```

Parameters:

1. `filePaths: string[]` _(required)_: paths of the files to format, relative to `cwd`
2. `options: FormatFilesOptions` _(optional)_:
   - `check: boolean` _(optional)_: whether to report which files aren't formatted instead of formatting them
   - `cwd: string` _(optional)_: working directory, if not `"."`
   - `formatter: FormatterName` _(optional)_: explicit formatter to use instead of detecting one, as in [`formatly`](#formatly)
   - `order: FormatterName[]` _(optional)_: formatters to detect first, in order, as used by [`resolveFormatter`](#resolveformatter)
   - `stopDirectory: StopDirectory` _(optional)_: directory to stop searching parent directories for a config file at, as used by [`resolveFormatter`](#resolveformatter)

Resolves with a `FormatFilesReport`, which is one of:

- `FormatlyReportError` if a formatter could not be determined, which is an object containing:
  - `message: string`
  - `ran: false`
- `FormatFilesReportFailure` if the formatter ran but failed, which is an object containing:
  - `error: Error`: the failure, including any output the formatter printed to stderr when checking
  - `formatter: Formatter`: as resolved by [`resolveFormatter`](#resolveformatter)
  - `ran: true`
- `FormatFilesReportResult` if the formatter succeeded, which is an object containing:
  - `changed: string[]`: absolute paths of the files that were changed, or with `check`, that would be changed
  - `formatter: Formatter`: as resolved by [`resolveFormatter`](#resolveformatter)
  - `ran: true`

> Note: Deno fails when none of the given files can be formatted without `check`, such as when they're all excluded.

#### `formatly`

Runs formatting on any number of glob pattern `string`s.

```ts
import { formatly } from "formatly";

await formatly(["*"]);
```

Parameters:

1. `patterns: string[]` _(required)_: any number of glob patterns
2. `options: FormatlyOptions` _(optional)_:
   - `cwd: string` _(optional)_: working directory, if not `"."`
   - `dryRun: boolean` _(optional)_: whether to resolve the command that would run without running it
   - `formatter: FormatterName` _(optional)_: explicit formatter to use instead of detecting one, supports `"biome"`, `"deno"`, `"dprint"`, `"oxfmt"`, and `"prettier"`
   - `order: FormatterName[]` _(optional)_: formatters to detect first, in order, as used by [`resolveFormatter`](#resolveformatter)
   - `stopDirectory: StopDirectory` _(optional)_: directory to stop searching parent directories for a config file at, as used by [`resolveFormatter`](#resolveformatter)

Resolves with a `FormatlyReport`, which is either:

- `FormatlyReportError` if a formatter could not be determined, which an object containing:
  - `ran: false`
- `FormatlyReportResult` if a formatter could be determined, which is an object containing:
  - `formatter: Formatter`: as resolved by [`resolveFormatter`](#resolveformatter)
  - `ran: true`
  - `result`, one of:
    - `FormatlyReportChildProcessResult` if the formatter was spawned as a child process:
      - `code: number | null`: exit code of the child process
      - `signal: NodeJS.Signal | null`: signal that terminated the child process
    - `FormatlyReportDryRunResult` if `dryRun` was passed:
      - `args: string[]`: arguments of the command that would have run
      - `command: string`: the command that would have run
    - `FormatlyReportVirtualResult` if the formatter was run in memory:
      - `code: number`: exit code the formatter would have exited with as a child process

Spawned formatters' error output is passed through to the process's stderr, while their other output is ignored.

For example, to run formatting on TypeScript source files in a child directory and check the result:

```ts
import { formatly } from "formatly";

const report = await formatly(["src/**/*.ts"], { cwd: "path/to/project" });

if (!report.ran) {
	console.error("Could not determine formatter.");
	return;
}

const { formatter, result } = report;

if ("code" in result && result.code) {
	console.error(`${formatter.name} exited with code ${result.code}.`);
} else {
	console.log(`Formatted with ${formatter.name}! 🧼`);
}
```

#### `resolveFormatter`

Detects which of the [supported formatters](#supported-formatters) to use for a directory.

```ts
import { resolveFormatter } from "formatly";

const formatter = await resolveFormatter();

// {
//   checker: [Function],
//   formatText: [Function],
//   name: "prettier",
//   relatedFiles: [ ... ],
//   runner: [Function],
//   testers: { ... }
// }
console.log(formatter);
```

Parameters:

1. `cwd: string` _(optional)_: working directory, if not `"."`
2. `options: ResolveFormatterOptions` _(optional)_:
   - `order: FormatterName[]` _(optional)_: formatters to detect first, in order
   - `stopDirectory: StopDirectory` _(optional)_: directory to stop searching parent directories for a config file at, either a `string` path or a `(currentDirectory: string) => boolean` function

By default, only the working directory is searched for a config file.
Passing `stopDirectory` also searches each parent directory in turn, stopping once the directory matching `stopDirectory` has been searched.
A `string` is matched as a directory path, while a function is called with each directory and may return `true` to indicate the last directory to search.
Reaching the file system root without a match throws an error, as that indicates a `stopDirectory` that isn't a parent of the working directory.

For example, to search up to whichever parent directory contains a `.git` directory:

```ts
import { resolveFormatter } from "formatly";
import { existsSync } from "node:fs";
import * as path from "node:path";

const formatter = await resolveFormatter("path/to/project", {
	stopDirectory: (currentDirectory) =>
		existsSync(path.join(currentDirectory, ".git")),
});

console.log(formatter);
```

By default, formatters are detected in their [documented order](#supported-formatters).
Passing `order` tries the named formatters first, in the order given; any formatter not named is tried afterwards in the default order.
Duplicate names, and names that aren't supported formatters, throw an error.

For example, to detect Biome before Prettier:

```ts
import { resolveFormatter } from "formatly";

const formatter = await resolveFormatter("path/to/project", {
	order: ["biome", "prettier"],
});

console.log(formatter);
```

Resolves with either:

- `undefined` if a formatter could not be detected
- `Formatter` if one can be found, which is an object containing:
  - `name: string`: English name of the formatter
  - `checker: FormatterChecker`: the function used to list which files aren't formatted
  - `formatText: FormatterTextRunner`: the function used to format text in memory
  - `relatedFiles: readonly string[]`: [files not matched by `testers.configFile` that can change the formatter's output](#related-files)
  - `runner: FormatterRunner`: the function used to run the formatter on files
  - `testers: object`: strings and regular expressions used to test for the formatter

##### Related Files

Tools that cache formatting results can use a `Formatter`'s `testers.configFile` and `relatedFiles` to know when to format again.
`testers.configFile` matches the formatter's own config files, while `relatedFiles` lists paths of other files that can change its output:

| Formatter | Related Files                                                                         |
| --------- | ------------------------------------------------------------------------------------- |
| Biome     | `.editorconfig`, `.git/info/exclude`, `.gitignore`, `.ignore`, `package.json`         |
| deno fmt  | `.editorconfig`, `.gitignore`, `package.json`                                         |
| dprint    | `.git/info/exclude`, `.gitignore`                                                     |
| Oxfmt     | `.editorconfig`, `.git/info/exclude`, `.gitignore`, `.prettierignore`, `package.json` |
| Prettier  | `.editorconfig`, `.gitignore`, `.prettierignore`, `package.json`, `package.yaml`      |

Look for both in each formatted file's directory, the working directory, and every directory above those.
Some related files only matter with certain formatter versions or settings, such as Biome's `vcs.useIgnoreFile`.

These other files can also change a formatter's output, but aren't listed:

- Files that config files import or extend, or that plugins and formatter options read, such as Tailwind CSS configs
- Installed files of the formatter and its plugins
- User-wide formatter configs, such as dprint's global config
- `info/exclude` in Git worktrees and submodules, where it's outside the project's directory

## Formatter Detection

Formatters are detected based on the first match from, in order:

1. Existence of the formatter's default supported config file name
2. A `package.json` script running the formatter's format command, such as `deno fmt`
3. A `package.json` script mentioning the formatter's name as a whole word, such as `deno task build`
4. Well-known root-level `package.json` or `package.yaml` key

Config files are only searched for in the working directory unless a [`stopDirectory`](#resolveformatter) is provided.
`dprint.json` and `dprint.jsonc`, which dprint 0.64 and later also support in a `.config` directory, are searched for in each of those directories' `.config` too, except for the home directory's.
The closest `package.json` and the closest `package.yaml` are always searched for in the working directory and its parent directories.
Only root-level keys are read from `package.yaml`, not scripts.

### Supported Formatters

| Formatter                                                   | Config File                                                                                             | Package Key  | Format Command                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------ | ----------------------------------------- |
| [Biome](https://biomejs.dev/formatter)                      | [Configure Biome](https://biomejs.dev/guides/configure-biome)                                           |              | `biome check`, `biome ci`, `biome format` |
| [deno fmt](https://docs.deno.com/runtime/reference/cli/fmt) | [Deno Configuration > Formatting](https://docs.deno.com/runtime/fundamentals/configuration/#formatting) |              | `deno fmt`                                |
| [dprint](https://dprint.dev)                                | [dprint setup](https://dprint.dev/setup)                                                                |              | `dprint check`, `dprint fmt`              |
| [Oxfmt](https://oxc.rs/docs/guide/usage/formatter)          | [Oxfmt Configuration](https://oxc.rs/docs/guide/usage/formatter/config.html)                            |              | `oxfmt`                                   |
| [Prettier](https://prettier.io)                             | [Prettier Configuration File](https://prettier.io/docs/en/configuration)                                | `"prettier"` | `prettier`                                |

> Want support for a formatter not mentioned here?
> Great!
> Please [file a feature request GitHub issue](https://github.com/JoshuaKGoldberg/formatly/issues/new?assignees=&labels=type%3A+feature&projects=&template=03-feature.yaml&title=%F0%9F%9A%80+Feature%3A+%3Cshort+description+of+the+feature%3E).
> 🙏

## Why?

Formatly is a tool for any developer tool that creates files for users.
If your tool creates, say, a config file that users are meant to check into their repository, you probably want that file to be formatted per the user's preference.
But there are several popular formatters in use today: it's not enough to just call to `prettier.format`.

Formatly takes away the burden of

- Detecting which formatter -if any- a userland project is using
- Calling to that formatter's API(s) to format the file, on disk or in memory

### Does Formatly replace Prettier, etc.?

No.
Formatly is a detection + wrapping layer around formatters such as Prettier.
Userland projects still need to configure a formatter themselves.

## Development

See [`.github/CONTRIBUTING.md`](./.github/CONTRIBUTING.md), then [`.github/DEVELOPMENT.md`](./.github/DEVELOPMENT.md).
Thanks! 🧼

## Contributors

<!-- spellchecker: disable -->
<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/aleclarson"><img src="https://avatars.githubusercontent.com/u/1925840?v=4&size=100" width="100px" height="100px" alt="Alec Larson"/><br /><sub><b>Alec Larson</b></sub></a><br /><a href="#ideas-aleclarson" title="Ideas, Planning, & Feedback">🤔</a> <a href="https://github.com/JoshuaKGoldberg/formatly/commits?author=aleclarson" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://bjornlu.com"><img src="https://avatars.githubusercontent.com/u/34116392?v=4&size=100" width="100px" height="100px" alt="Bjorn Lu"/><br /><sub><b>Bjorn Lu</b></sub></a><br /><a href="#ideas-bluwy" title="Ideas, Planning, & Feedback">🤔</a> <a href="https://github.com/JoshuaKGoldberg/formatly/commits?author=bluwy" title="Code">💻</a> <a href="https://github.com/JoshuaKGoldberg/formatly/issues?q=author%3Abluwy" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://lishaduck.github.io"><img src="https://avatars.githubusercontent.com/u/88557639?v=4&size=100" width="100px" height="100px" alt="Eli"/><br /><sub><b>Eli</b></sub></a><br /><a href="https://github.com/JoshuaKGoldberg/formatly/issues?q=author%3Alishaduck" title="Bug reports">🐛</a> <a href="https://github.com/JoshuaKGoldberg/formatly/commits?author=lishaduck" title="Code">💻</a> <a href="#ideas-lishaduck" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://www.joshuakgoldberg.com/"><img src="https://avatars.githubusercontent.com/u/3335181?v=4&size=100" width="100px" height="100px" alt="Josh Goldberg ✨"/><br /><sub><b>Josh Goldberg ✨</b></sub></a><br /><a href="https://github.com/JoshuaKGoldberg/formatly/commits?author=JoshuaKGoldberg" title="Code">💻</a> <a href="#content-JoshuaKGoldberg" title="Content">🖋</a> <a href="#ideas-JoshuaKGoldberg" title="Ideas, Planning, & Feedback">🤔</a> <a href="#infra-JoshuaKGoldberg" title="Infrastructure (Hosting, Build-Tools, etc)">🚇</a> <a href="#maintenance-JoshuaKGoldberg" title="Maintenance">🚧</a> <a href="#projectManagement-JoshuaKGoldberg" title="Project Management">📆</a> <a href="#tool-JoshuaKGoldberg" title="Tools">🔧</a> <a href="https://github.com/JoshuaKGoldberg/formatly/commits?author=JoshuaKGoldberg" title="Documentation">📖</a> <a href="https://github.com/JoshuaKGoldberg/formatly/issues?q=author%3AJoshuaKGoldberg" title="Bug reports">🐛</a> <a href="https://github.com/JoshuaKGoldberg/formatly/commits?author=JoshuaKGoldberg" title="Tests">⚠️</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://webpro.nl/"><img src="https://avatars.githubusercontent.com/u/456426?v=4&size=100" width="100px" height="100px" alt="Lars Kappert"/><br /><sub><b>Lars Kappert</b></sub></a><br /><a href="https://github.com/JoshuaKGoldberg/formatly/issues?q=author%3Awebpro" title="Bug reports">🐛</a> <a href="https://github.com/JoshuaKGoldberg/formatly/commits?author=webpro" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/rubiesonthesky"><img src="https://avatars.githubusercontent.com/u/2591240?v=4&size=100" width="100px" height="100px" alt="rubiesonthesky"/><br /><sub><b>rubiesonthesky</b></sub></a><br /><a href="https://github.com/JoshuaKGoldberg/formatly/issues?q=author%3Arubiesonthesky" title="Bug reports">🐛</a> <a href="#ideas-rubiesonthesky" title="Ideas, Planning, & Feedback">🤔</a></td>
    </tr>
  </tbody>
</table>

<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->
<!-- spellchecker: enable -->

> 💝 This package was templated with [`create-typescript-app`](https://github.com/JoshuaKGoldberg/create-typescript-app) using the [Bingo framework](https://create.bingo).

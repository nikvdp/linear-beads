/**
 * Runtime detection helpers
 */

/**
 * True when lb is running as a `bun build --compile` binary rather than via
 * `bun run src/cli.ts` (a source checkout or `bun install -g` install).
 *
 * Release binaries keep their artifact names when downloaded (for example
 * lb-windows-x64.exe or lb-linux-x64), so match on the bun interpreter's name
 * instead of expecting the binary to be called lb / lb.exe.
 */
export function isCompiledBinary(execPath: string = process.execPath): boolean {
  // Split on both separators so the check behaves the same on every host.
  const name = (execPath.split(/[\\/]/).pop() || "").toLowerCase();
  return name !== "bun" && name !== "bun.exe";
}

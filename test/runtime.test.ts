import { describe, expect, test } from "bun:test";
import { isCompiledBinary } from "../src/utils/runtime.js";

describe("isCompiledBinary", () => {
  test("treats the bun interpreter as dev mode", () => {
    expect(isCompiledBinary("/home/me/.bun/bin/bun")).toBe(false);
    expect(isCompiledBinary("C:\\Users\\me\\.bun\\bin\\bun.exe")).toBe(false);
    expect(isCompiledBinary("C:\\Users\\me\\.bun\\bin\\BUN.EXE")).toBe(false);
  });

  test("treats release binaries as compiled whatever they are named", () => {
    expect(isCompiledBinary("/usr/local/bin/lb")).toBe(true);
    expect(isCompiledBinary("/usr/local/bin/lb-linux-x64")).toBe(true);
    expect(isCompiledBinary("C:\\tools\\lb.exe")).toBe(true);
    expect(isCompiledBinary("C:\\tools\\lb-windows-x64.exe")).toBe(true);
  });
});

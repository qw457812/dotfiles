import { homedir } from "node:os";

const termux = process.platform === "android";
// The SDK's omp binary shadows the managed glibc launcher in package scripts.
const runtime = termux ? `${homedir()}/.local/bin/omp` : process.execPath;
const child = Bun.spawn([runtime, "test", "./test", ...process.argv.slice(2)], {
	env: termux ? { ...process.env, BUN_BE_BUN: "1" } : undefined,
	stdin: "inherit",
	stdout: "inherit",
	stderr: "inherit",
});
process.exitCode = await child.exited;

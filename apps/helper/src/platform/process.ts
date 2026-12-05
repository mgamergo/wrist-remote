export type CommandErrorInfo = {
  message: string;
  code?: string | undefined;
};

export type CommandResult = {
  spawned: boolean;
  exitCode: number | null;
  signal: string | null;
  killed: boolean;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  spawnError: CommandErrorInfo | null;
  stdinError: CommandErrorInfo | null;
};

export type CommandOptions = {
  input?: string | undefined;
  timeoutMs?: number | undefined;
};

export type CommandRunner = (
  argv: readonly string[],
  options?: CommandOptions
) => Promise<CommandResult>;

function errorInfo(error: unknown): CommandErrorInfo {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return {
      message: error.message,
      ...(typeof code === "string" ? { code } : {}),
    };
  }
  return { message: String(error) };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeStdin(
  stdin: {
    write(chunk: string): number | Promise<number>;
    end(): number | Promise<number>;
  },
  input: string | undefined
): Promise<CommandErrorInfo | null> {
  try {
    if (input !== undefined) await stdin.write(input);
    await stdin.end();
    return null;
  } catch (error) {
    return errorInfo(error);
  }
}

export async function runBunCommand(
  argv: readonly string[],
  options: CommandOptions = {}
): Promise<CommandResult> {
  if (argv.length === 0 || argv.some((part) => typeof part !== "string" || part.length === 0)) {
    throw new TypeError("argv must be a non-empty array of non-empty strings");
  }
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    throw new TypeError("timeoutMs must be a positive integer");
  }

  let processHandle: Bun.Subprocess<"pipe", "pipe", "pipe">;
  try {
    processHandle = Bun.spawn<"pipe", "pipe", "pipe">({
      cmd: [...argv],
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch (error) {
    return {
      spawned: false,
      exitCode: null,
      signal: null,
      killed: false,
      timedOut: false,
      stdout: "",
      stderr: "",
      spawnError: errorInfo(error),
      stdinError: null,
    };
  }

  const stdoutPromise = new Response(processHandle.stdout).text();
  const stderrPromise = new Response(processHandle.stderr).text();
  const stdinPromise = writeStdin(processHandle.stdin, options.input);

  let timedOut = false;
  let killed = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<"timeout">((resolve) => {
    timeout = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  const exitOrTimeout = await Promise.race([
    processHandle.exited.then((code) => ({ kind: "exit" as const, code })),
    timeoutPromise.then((kind) => ({ kind })),
  ]);
  if (timeout) clearTimeout(timeout);

  let exitCode: number | null;
  if (exitOrTimeout.kind === "timeout") {
    timedOut = true;
    killed = true;
    processHandle.kill("SIGTERM");
    const gracefulExit = await Promise.race([
      processHandle.exited.then(() => true),
      delay(150).then(() => false),
    ]);
    if (!gracefulExit) {
      processHandle.kill("SIGKILL");
    }
    exitCode = await processHandle.exited;
  } else {
    exitCode = exitOrTimeout.code;
  }

  const [stdout, stderr, stdinError] = await Promise.all([
    stdoutPromise,
    stderrPromise,
    stdinPromise,
  ]);
  const signalCode = processHandle.signalCode;

  return {
    spawned: true,
    exitCode,
    signal: signalCode === null ? null : String(signalCode),
    killed: killed || signalCode !== null,
    timedOut,
    stdout,
    stderr,
    spawnError: null,
    stdinError,
  };
}

export const defaultCommandRunner: CommandRunner = runBunCommand;

/** True when a command did not run to a clean zero exit. */
export function commandFailed(result: CommandResult): boolean {
  return (
    result.spawnError !== null ||
    result.stdinError !== null ||
    result.timedOut ||
    result.signal !== null ||
    result.exitCode !== 0
  );
}

import { createCapabilities, createHelperHandlers } from "./capabilities";
import { generateToken, loadConfig, loadToken, parseServeArgs } from "./config";
import { formatDoctorReport, runDoctor } from "./doctor";
import { startHelperServer } from "./http/server";
import { createJsonLogger } from "./platform/logger";
import { defaultCommandRunner } from "./platform/process";
import { SqliteIdempotencyStore } from "./rpc/idempotency";

function usage(): string {
  return [
    "usage:",
    "  zpr-helper serve [--config <path>]",
    "  zpr-helper token generate <path>",
    "  zpr-helper doctor [--config <path>]",
  ].join("\n");
}

async function serve(
  argv: readonly string[],
  env: Record<string, string | undefined>
): Promise<void> {
  parseServeArgs(argv);
  const config = loadConfig({ argv, env });
  const token = loadToken(config, env);
  const capabilities = createCapabilities(config, { runner: defaultCommandRunner });
  const store = new SqliteIdempotencyStore(config.stateFile);
  const server = startHelperServer({
    hostname: config.listenHost,
    port: config.port,
    token,
    maxBodyBytes: config.maxBodyBytes,
    handlers: createHelperHandlers(capabilities),
    idempotencyStore: store,
    logger: createJsonLogger(),
  });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.error(`zpr-helper: received ${signal}, shutting down`);
    void server.stop().then(() => {
      store.close();
      process.exit(0);
    });
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
  console.log(`zpr-helper listening on ${config.listenHost}:${server.port}`);
}

export async function main(
  argv: readonly string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env
): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === "--help" || command === "-h") {
      console.log(usage());
      return 0;
    }
    if (command === "serve") {
      await serve(rest, env);
      return 0;
    }
    if (command === "token" && rest[0] === "generate" && rest.length === 2) {
      const target = rest[1];
      if (!target) throw new Error("token generate requires a path");
      console.log(generateToken(target));
      return 0;
    }
    if (command === "doctor") {
      const result = await runDoctor({ argv: rest, env });
      console.log(formatDoctorReport(result));
      return result.ok ? 0 : 1;
    }
    console.error(usage());
    return 1;
  } catch (error) {
    console.error(`zpr-helper: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}

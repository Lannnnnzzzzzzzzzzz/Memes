import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { auth } from "../../auth";
import { ModelProvider } from "@/app/constant";
import {
  TERMINAL_TIMEOUT_MS,
  buildSandboxCommand,
  checkCommandBlocklist,
  formatTerminalResult,
  isTerminalConfigured,
  normalizeHostKeyFingerprint,
} from "@/app/utils/memes-terminal";

// Memes: terminal tool (run_command). The model asks, the user approves each
// command in the UI, then this route SSHes to Altare and always wraps the
// command through /home/memes-agent/run-sandboxed.sh. The hard blocklist
// (other Altare services) is enforced here before SSH even after approval;
// everything outside it is free.
// Env: MEMES_AGENT_SSH_HOST, MEMES_AGENT_SSH_PORT (default 22),
// MEMES_AGENT_SSH_USER, MEMES_AGENT_SSH_KEY (PEM, literal \n or base64),
// MEMES_AGENT_HOST_KEY (SHA256:... fingerprint pinning, enforced when set).
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_COLLECT_CHARS = 100_000;

function normalizePrivateKey(raw: string): string {
  const v = raw.trim();
  if (v.includes("BEGIN")) return v.replace(/\\n/g, "\n");
  // Allow base64-encoded PEM (easier to paste into env UIs).
  try {
    const decoded = Buffer.from(v, "base64").toString("utf-8");
    if (decoded.includes("BEGIN")) return decoded;
  } catch {}
  return v.replace(/\\n/g, "\n");
}

interface ExecResult {
  exitCode: number | null;
  output: string;
  timedOut: boolean;
}

async function execViaSsh(command: string): Promise<ExecResult> {
  // Loaded at runtime only; webpack must not bundle the native-optional deps.
  const { Client } = await import(/* webpackIgnore: true */ "ssh2");
  const host = process.env.MEMES_AGENT_SSH_HOST!.trim();
  const portRaw = Number(process.env.MEMES_AGENT_SSH_PORT ?? 22);
  const port =
    Number.isInteger(portRaw) && portRaw > 0 && portRaw < 65536 ? portRaw : 22;
  const username = process.env.MEMES_AGENT_SSH_USER!.trim();
  const privateKey = normalizePrivateKey(process.env.MEMES_AGENT_SSH_KEY!);
  const pinned = process.env.MEMES_AGENT_HOST_KEY?.trim();

  return new Promise<ExecResult>((resolve, reject) => {
    const conn = new Client();
    let settled = false;
    let timedOut = false;
    let output = "";
    const append = (chunk: Buffer) => {
      if (output.length < MAX_COLLECT_CHARS) {
        output += chunk.toString("utf-8");
      }
    };
    const finish = (result: ExecResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        conn.end();
      } catch {}
      resolve(result);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        conn.end();
      } catch {}
      reject(err);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      finish({ exitCode: null, output, timedOut });
    }, TERMINAL_TIMEOUT_MS + 10_000);

    conn.on("ready", () => {
      conn.exec(buildSandboxCommand(command), (err, stream) => {
        if (err) return fail(err);
        const execTimer = setTimeout(() => {
          timedOut = true;
          try {
            stream.close();
          } catch {}
          finish({ exitCode: null, output, timedOut });
        }, TERMINAL_TIMEOUT_MS);
        stream.on("data", append);
        stream.stderr.on("data", append);
        stream.on("close", (code: number | null) => {
          clearTimeout(execTimer);
          finish({
            exitCode: typeof code === "number" ? code : null,
            output,
            timedOut,
          });
        });
      });
    });
    conn.on("error", (err: Error) => fail(err));
    conn.connect({
      host,
      port,
      username,
      privateKey,
      readyTimeout: 10_000,
      hostVerifier: (key: Buffer) => {
        if (!pinned) return true;
        const fingerprint =
          "SHA256:" +
          createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
        return (
          normalizeHostKeyFingerprint(fingerprint) ===
          normalizeHostKeyFingerprint(pinned)
        );
      },
    });
  });
}

function audit(command: string, exitCode: number | null | string) {
  // Audit log: time + command + exit code. Never secrets/env/key material.
  console.log(
    `[memes-terminal] ${new Date().toISOString()} exit=${exitCode} cmd=${JSON.stringify(
      command,
    )}`,
  );
}

export async function POST(req: NextRequest) {
  const authResult = auth(req, ModelProvider.GPT);
  if (authResult.error) return NextResponse.json(authResult, { status: 401 });
  const body = await req.json().catch(() => ({}));

  if (body.check) {
    return NextResponse.json({
      terminalConfigured: isTerminalConfigured(process.env),
    });
  }

  const command = String(body.command ?? "");
  const configured = isTerminalConfigured(process.env);
  if (!configured) {
    return NextResponse.json({
      content:
        "run_command tidak tersedia: env terminal belum dikonfigurasi di server Memes (MEMES_AGENT_SSH_HOST / MEMES_AGENT_SSH_USER / MEMES_AGENT_SSH_KEY kosong).",
      exitCode: null,
      blocked: false,
      terminalConfigured: false,
    });
  }

  // Hard blocklist: other Altare services stay untouched even when the user
  // approved the command in the UI.
  const check = checkCommandBlocklist(command);
  if (check.blocked) {
    audit(command, "blocked");
    return NextResponse.json({
      content: `run_command ditolak server: ${check.reason}. Perintah tidak dijalankan. Aturan keras Memes: dilarang menyentuh service lain di Altare; di luar itu bebas, susun perintah lain yang tidak menyentuh service tersebut.`,
      exitCode: null,
      blocked: true,
      terminalConfigured: true,
    });
  }

  try {
    const result = await execViaSsh(command);
    audit(command, result.timedOut ? "timeout" : result.exitCode);
    return NextResponse.json({
      content: formatTerminalResult(result),
      exitCode: result.exitCode,
      blocked: false,
      terminalConfigured: true,
    });
  } catch (e: any) {
    audit(command, "ssh-error");
    return NextResponse.json({
      content: `run_command gagal: SSH ke Altare error (${
        e?.message ?? "tidak diketahui"
      }). Perintah tidak dijalankan.`,
      exitCode: null,
      blocked: false,
      terminalConfigured: true,
    });
  }
}

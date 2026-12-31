// Memes: terminal tool (run_command) pure helpers. No client/server deps so
// the blocklist, approval-argument parsing, and output limits are unit
// testable. The server route (app/api/memes/terminal) enforces the blocklist
// before SSH even when the user approved the command.
//
// Rule from the user: the model may run any command with per-command user
// approval; the only hard rule is never touching other services on Altare.
// Everything outside the blocklist below is free.

import { parseToolArguments } from "./memes-tools";

export const TERMINAL_TIMEOUT_MS = 30_000;
export const TERMINAL_MAX_OUTPUT_CHARS = 8_000;
export const TERMINAL_MAX_COMMAND_CHARS = 4_000;
export const SANDBOX_WRAPPER = "/home/memes-agent/run-sandboxed.sh";

// Paths / services on Altare that must never be touched.
const PROTECTED_PATHS = [
  "/root/.ssh",
  "/opt/9router",
  "/opt/ubsblast35",
  "/opt/cloudpanel-wrapper",
  "/opt/zeroclaw",
  "/opt/muwan-assistant",
  "/opt/searxng",
];

// Service names: referencing them at all (ps/grep/cat/curl recon included)
// counts as touching the service.
const PROTECTED_SERVICE_NAMES = [
  "9router",
  "ubsblast35",
  "ubsblast",
  "cloudpanel",
  "zeroclaw",
  "muwan-assistant",
  "searxng",
];

// Local service ports on Altare.
export const PROTECTED_PORTS = [20128, 2785, 3080, 8888, 20241];

// Commands that manage/kill services or escalate privilege.
const BLOCKED_COMMANDS = new Set([
  "kill",
  "pkill",
  "killall",
  "systemctl",
  "service",
  "shutdown",
  "reboot",
  "halt",
  "poweroff",
  "sudo",
  "su",
]);

// Prefix wrappers that still end up running the next word as a command.
const COMMAND_PREFIXES = new Set([
  "command",
  "exec",
  "env",
  "nohup",
  "nice",
  "stdbuf",
  "busybox",
  "xargs",
  "timeout",
  "then",
  "do",
  "else",
  "time",
]);

export interface BlocklistResult {
  blocked: boolean;
  reason?: string;
}

function normalizeSlashes(s: string): string {
  let out = s.replace(/\/+/g, "/");
  while (out.includes("/./")) out = out.replace(/\/\.\//g, "/");
  return out;
}

/** Split a shell line into command segments on ; & | newline and subshells. */
function segments(command: string): string[] {
  return command
    .split(/&&|\|\||[;|&\n\r`]+|\$\(/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Words of a segment, quotes stripped, redirections dropped. */
function words(segment: string): string[] {
  return segment
    .replace(/['"]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[(){}]+|[(){}]+$/g, ""))
    .filter((w) => w && !/^\d*[<>]/.test(w));
}

function basename(word: string): string {
  const parts = word.split("/");
  return parts[parts.length - 1] ?? word;
}

/**
 * Command-position words of a segment: the first real command after env
 * assignments and prefix wrappers, plus commands after find -exec.
 */
function commandWords(segment: string): string[] {
  const ws = words(segment);
  const found: string[] = [];
  let i = 0;
  while (i < ws.length) {
    const w = ws[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      i += 1; // VAR=value assignment
      continue;
    }
    const base = basename(w);
    if (COMMAND_PREFIXES.has(base)) {
      i += 1;
      // skip prefix flags / timeout duration
      while (i < ws.length && (/^-/.test(ws[i]) || /^\d+[smh]?$/.test(ws[i]))) {
        i += 1;
      }
      continue;
    }
    found.push(base);
    break;
  }
  for (let j = 0; j < ws.length - 1; j++) {
    if (ws[j] === "-exec" || ws[j] === "-execdir") {
      found.push(basename(ws[j + 1]));
    }
  }
  return found;
}

/** Quoted substrings, so `bash -c 'kill 1'` is checked too. */
function quotedParts(command: string): string[] {
  const parts: string[] = [];
  const re = /'([^']*)'|"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(command)) !== null) {
    parts.push(m[1] ?? m[2] ?? "");
  }
  return parts;
}

function checkBlockedCommands(command: string): string | null {
  const lines = [command, ...quotedParts(command)];
  for (const line of lines) {
    for (const seg of segments(line)) {
      for (const cmd of commandWords(seg)) {
        if (BLOCKED_COMMANDS.has(cmd)) {
          return `perintah "${cmd}" dilarang (menyentuh service lain / eskalasi)`;
        }
      }
    }
  }
  return null;
}

function checkRmRoot(command: string): string | null {
  const lines = [command, ...quotedParts(command)];
  for (const line of lines) {
    for (const seg of segments(line)) {
      const ws = words(seg);
      const idx = ws.findIndex((w) => basename(w) === "rm");
      if (idx === -1) continue;
      const args = ws.slice(idx + 1);
      const flags = args.filter((a) => a.startsWith("-")).join(" ");
      const recursive =
        /--recursive/.test(flags) || /(^|\s)-[a-zA-Z]*r/.test(flags);
      const force = /--force/.test(flags) || /(^|\s)-[a-zA-Z]*f/.test(flags);
      if (!recursive || !force) continue;
      const targets = args.filter((a) => !a.startsWith("-"));
      const catastrophic = targets.some((t) =>
        [
          "/",
          "/*",
          "~",
          "~/",
          "$HOME",
          "${HOME}",
          "$HOME/",
          "${HOME}/",
        ].includes(t),
      );
      if (catastrophic) return "rm -rf ke root/home dilarang";
    }
  }
  return null;
}

function checkProtectedPorts(lower: string): string | null {
  for (const port of PROTECTED_PORTS) {
    const p = String(port);
    // local host with the service port: curl localhost:20128, nc 127.0.0.1 3080
    const localHost = new RegExp(
      `(localhost|127\\.\\d+\\.\\d+\\.\\d+|0\\.0\\.0\\.0|\\[::1\\]|::1)[:\\s]${p}\\b`,
    );
    if (localHost.test(lower)) {
      return `port ${p} adalah port service lain di Altare`;
    }
    // service recon / binding the service port
    if (
      /\b(ss|netstat|lsof|fuser)\b/.test(lower) &&
      new RegExp(`\\b${p}\\b`).test(lower)
    ) {
      return `port ${p} adalah port service lain di Altare`;
    }
    const bind = new RegExp(
      `(--port[=\\s]${p}\\b|http\\.server\\s+${p}\\b|\\blisten\\s+${p}\\b)`,
    );
    if (bind.test(lower)) {
      return `port ${p} adalah port service lain di Altare`;
    }
  }
  return null;
}

/**
 * Hard blocklist, enforced server-side before SSH even after user approval.
 * Only protects other services on Altare; everything else is free.
 */
export function checkCommandBlocklist(command: string): BlocklistResult {
  const raw = String(command ?? "");
  if (!raw.trim()) return { blocked: true, reason: "perintah kosong" };
  if (raw.length > TERMINAL_MAX_COMMAND_CHARS) {
    return {
      blocked: true,
      reason: `perintah lebih dari ${TERMINAL_MAX_COMMAND_CHARS} karakter`,
    };
  }
  const lower = raw.toLowerCase();
  const squashed = normalizeSlashes(lower);

  // Fork bomb: :(){ :|:& };: and named variants.
  if (/[a-z_:][\w:]*\s*\(\s*\)\s*\{[^}]*\|[^}]*&\s*\}/.test(lower)) {
    return { blocked: true, reason: "fork bomb dilarang" };
  }
  if (lower.includes("169.254.169.254")) {
    return { blocked: true, reason: "endpoint metadata cloud dilarang" };
  }
  for (const path of PROTECTED_PATHS) {
    if (squashed.includes(path)) {
      return { blocked: true, reason: `${path} adalah service lain di Altare` };
    }
  }
  for (const name of PROTECTED_SERVICE_NAMES) {
    if (lower.includes(name)) {
      return { blocked: true, reason: `${name} adalah service lain di Altare` };
    }
  }
  if (lower.includes("run-sandboxed")) {
    return { blocked: true, reason: "wrapper sandbox tidak boleh disentuh" };
  }
  // SSH keys / authorized_keys anywhere.
  if (
    squashed.includes("/.ssh/") ||
    squashed.includes("/.ssh ") ||
    squashed.endsWith("/.ssh") ||
    /(^|[\s'"])\.ssh\b/.test(lower) ||
    lower.includes("authorized_keys") ||
    /\bid_(rsa|ed25519|ecdsa|dsa)\b/.test(lower)
  ) {
    return { blocked: true, reason: "kunci SSH / authorized_keys dilarang" };
  }
  // config/token/password/secret of services: secret-ish files under system
  // dirs or another user's home, plus /etc/shadow.
  if (squashed.includes("/etc/shadow")) {
    return { blocked: true, reason: "/etc/shadow dilarang" };
  }
  const secretPath =
    /(^|[\s'"])\/(etc|root|opt|var)\/[^\s'"]*(token|password|passwd|secret|credential|\.env)/;
  if (secretPath.test(squashed)) {
    return {
      blocked: true,
      reason: "file config/token/password/secret service dilarang",
    };
  }
  const otherHomeSecret =
    /(^|[\s'"])\/home\/(?!memes-agent\b)[^\s'"]*(token|password|passwd|secret|credential|\.env|\.ssh)/;
  if (otherHomeSecret.test(squashed)) {
    return {
      blocked: true,
      reason: "file config/token/password/secret service dilarang",
    };
  }

  const cmdReason = checkBlockedCommands(raw);
  if (cmdReason) return { blocked: true, reason: cmdReason };
  const rmReason = checkRmRoot(raw);
  if (rmReason) return { blocked: true, reason: rmReason };
  const portReason = checkProtectedPorts(lower);
  if (portReason) return { blocked: true, reason: portReason };

  return { blocked: false };
}

export interface RunCommandArgs {
  command: string;
  purpose: string;
}

/** Parse run_command tool arguments (object or JSON string) for approval. */
export function parseRunCommandArgs(raw: unknown): RunCommandArgs | null {
  const args = parseToolArguments(raw);
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (!command) return null;
  const purpose =
    typeof args.purpose === "string" && args.purpose.trim()
      ? args.purpose.trim()
      : "Tidak disebutkan model";
  return { command, purpose };
}

/** Truncate output to at most max chars, marker included. */
export function truncateTerminalOutput(
  text: string,
  max: number = TERMINAL_MAX_OUTPUT_CHARS,
): string {
  const s = String(text ?? "");
  if (s.length <= max) return s;
  const marker = `\n[output dipotong, total ${s.length} karakter]`;
  return s.slice(0, Math.max(0, max - marker.length)) + marker;
}

/** Tool-result text returned to the model after execution. */
export function formatTerminalResult(opts: {
  exitCode: number | null;
  output: string;
  timedOut?: boolean;
}): string {
  const head = opts.timedOut
    ? `run_command timeout setelah ${
        TERMINAL_TIMEOUT_MS / 1000
      } detik (exit code: ${opts.exitCode ?? "tidak ada"})`
    : `run_command selesai (exit code: ${opts.exitCode ?? "tidak ada"})`;
  const body = truncateTerminalOutput(opts.output ?? "");
  return body ? `${head}\n${body}` : `${head}\n(tidak ada output)`;
}

/** Terminal env configured on the server (port/host-key have defaults). */
export function isTerminalConfigured(
  env: Record<string, string | undefined>,
): boolean {
  return Boolean(
    env.MEMES_AGENT_SSH_HOST?.trim() &&
      env.MEMES_AGENT_SSH_USER?.trim() &&
      env.MEMES_AGENT_SSH_KEY?.trim(),
  );
}

/** Normalize a SHA256 host-key fingerprint for comparison (padding-free). */
export function normalizeHostKeyFingerprint(value: string): string {
  const v = String(value ?? "")
    .trim()
    .replace(/=+$/, "");
  return v.startsWith("SHA256:") ? v : `SHA256:${v}`;
}

/** Single-quote a string for POSIX sh. */
export function shellQuote(value: string): string {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/** Every execution is wrapped through the Altare sandbox wrapper. */
export function buildSandboxCommand(command: string): string {
  return `${SANDBOX_WRAPPER} ${shellQuote(command)}`;
}

import {
  TERMINAL_MAX_OUTPUT_CHARS,
  buildSandboxCommand,
  checkCommandBlocklist,
  formatTerminalResult,
  isTerminalConfigured,
  normalizeHostKeyFingerprint,
  parseRunCommandArgs,
  shellQuote,
  truncateTerminalOutput,
} from "../app/utils/memes-terminal";
import {
  MEMES_TERMINAL_TOOL,
  memesSystemPrompt,
  toolStatusText,
} from "../app/utils/memes-tools";

describe("run_command tool definition", () => {
  test("OpenAI-compatible shape with command + purpose", () => {
    expect(MEMES_TERMINAL_TOOL.type).toBe("function");
    expect(MEMES_TERMINAL_TOOL.function.name).toBe("run_command");
    expect(MEMES_TERMINAL_TOOL.function.parameters.required).toEqual([
      "command",
      "purpose",
    ]);
  });

  test("status text without emoji", () => {
    expect(toolStatusText("run_command", { command: "ls" })).toBe(
      "Menunggu persetujuan perintah",
    );
  });

  test("system prompt mentions approval only when terminal on", () => {
    const on = memesSystemPrompt(true, true);
    expect(on).toContain("run_command(command, purpose)");
    expect(on).toContain("persetujuan user per perintah");
    expect(on).toContain("service lain di Altare");
    const off = memesSystemPrompt(true, false);
    expect(off).not.toContain("run_command");
    expect(off).toContain("tidak punya terminal");
    const terminalOnly = memesSystemPrompt(false, true);
    expect(terminalOnly).toContain("run_command");
    expect(terminalOnly).toContain("Search di Memes belum dinyalakan");
  });
});

describe("blocklist: other Altare services stay untouched", () => {
  const blocked = [
    // reading another service's config
    "cat /opt/9router/config.json",
    "cat /opt/9router/.env",
    "ls /opt/ubsblast35",
    "cat /opt/cloudpanel-wrapper/token.txt",
    "tail -f /opt/zeroclaw/agent.log",
    "cat /opt/muwan-assistant/secret.key",
    "grep -r password /opt/searxng",
    "cat /root/.ssh/id_rsa",
    "cat ~/.ssh/authorized_keys",
    "ps aux | grep 9router",
    // killing / managing services
    "kill 1234",
    "pkill -f node",
    "killall node",
    "systemctl restart nginx",
    "service nginx stop",
    "sudo ls /root",
    "su - root",
    "bash -c 'kill 1'",
    "xargs kill < pids.txt",
    // service ports locally
    "curl http://localhost:20128/v1/models",
    "curl http://127.0.0.1:3080/",
    "nc localhost 8888",
    "ss -tlnp | grep 20241",
    // catastrophic / metadata
    "shutdown now",
    "reboot",
    "rm -rf /",
    "rm -rf /*",
    ":(){ :|:& };:",
    "curl http://169.254.169.254/latest/meta-data/",
    "cat /etc/shadow",
    "cat /etc/some-service/token",
    "cat /home/memes-agent/run-sandboxed.sh",
  ];
  for (const cmd of blocked) {
    test(`blocked: ${cmd}`, () => {
      const r = checkCommandBlocklist(cmd);
      expect(r.blocked).toBe(true);
      expect(r.reason).toBeTruthy();
    });
  }
});

describe("blocklist: everything else is free", () => {
  const allowed = [
    "curl -sI https://amartha.com",
    "curl -s https://amartha.com/.well-known/security.txt",
    "dig +short amartha.com",
    "nmap -p 80,443,3080 amartha.com",
    "python3 -m http.server 8000",
    "echo halo dunia",
    "ls -la",
    "cat notes.txt",
    "grep -rn sudo ./docs",
    "echo kill switch diaktifkan",
    "rm -rf ./tmp-build",
    "mkdir -p hasil && curl -s https://example.com > hasil/index.html",
    "for i in 1 2 3; do echo $i; done",
    "cat ~/.env",
    "env | sort",
    "whoami && pwd && uname -a",
  ];
  for (const cmd of allowed) {
    test(`allowed: ${cmd}`, () => {
      expect(checkCommandBlocklist(cmd).blocked).toBe(false);
    });
  }

  test("empty and oversized commands blocked", () => {
    expect(checkCommandBlocklist("").blocked).toBe(true);
    expect(checkCommandBlocklist("   ").blocked).toBe(true);
    expect(checkCommandBlocklist("echo " + "x".repeat(5000)).blocked).toBe(
      true,
    );
  });
});

describe("approval argument parsing", () => {
  test("object args", () => {
    expect(
      parseRunCommandArgs({
        command: "curl -sI https://amartha.com",
        purpose: "cek header",
      }),
    ).toEqual({
      command: "curl -sI https://amartha.com",
      purpose: "cek header",
    });
  });

  test("JSON string args", () => {
    expect(
      parseRunCommandArgs('{"command":"ls -la","purpose":"lihat file"}'),
    ).toEqual({ command: "ls -la", purpose: "lihat file" });
  });

  test("missing purpose gets a placeholder, missing command is null", () => {
    expect(parseRunCommandArgs({ command: "ls" })).toEqual({
      command: "ls",
      purpose: "Tidak disebutkan model",
    });
    expect(parseRunCommandArgs({ purpose: "x" })).toBeNull();
    expect(parseRunCommandArgs({ command: "   " })).toBeNull();
    expect(parseRunCommandArgs("bukan json")).toBeNull();
    expect(parseRunCommandArgs(undefined)).toBeNull();
  });
});

describe("output limits and result formatting", () => {
  test("output truncated to 8000 chars including marker", () => {
    const long = "x".repeat(20000);
    const out = truncateTerminalOutput(long);
    expect(out.length).toBeLessThanOrEqual(TERMINAL_MAX_OUTPUT_CHARS);
    expect(out).toContain("output dipotong");
    expect(truncateTerminalOutput("pendek")).toBe("pendek");
    expect(
      truncateTerminalOutput("y".repeat(TERMINAL_MAX_OUTPUT_CHARS)).length,
    ).toBe(TERMINAL_MAX_OUTPUT_CHARS);
  });

  test("result carries exit code and truncated output", () => {
    const r = formatTerminalResult({ exitCode: 0, output: "halo" });
    expect(r).toContain("exit code: 0");
    expect(r).toContain("halo");
    const t = formatTerminalResult({
      exitCode: null,
      output: "z".repeat(20000),
      timedOut: true,
    });
    expect(t).toContain("timeout");
    expect(t.length).toBeLessThanOrEqual(TERMINAL_MAX_OUTPUT_CHARS + 120);
  });
});

describe("env config, host key, sandbox wrapping", () => {
  test("configured only with host, user, key", () => {
    expect(isTerminalConfigured({})).toBe(false);
    expect(
      isTerminalConfigured({
        MEMES_AGENT_SSH_HOST: "altare.example",
        MEMES_AGENT_SSH_USER: "memes-agent",
      }),
    ).toBe(false);
    expect(
      isTerminalConfigured({
        MEMES_AGENT_SSH_HOST: "altare.example",
        MEMES_AGENT_SSH_USER: "memes-agent",
        MEMES_AGENT_SSH_KEY: "-----BEGIN OPENSSH PRIVATE KEY-----",
      }),
    ).toBe(true);
  });

  test("host key fingerprint normalization", () => {
    const fp = "SHA256:+HgNUhMHb4hutFuLI/SIq1LbrPi1L2IsbQkwLDRGM4Q";
    expect(normalizeHostKeyFingerprint(fp)).toBe(fp);
    expect(normalizeHostKeyFingerprint(fp + "=")).toBe(fp);
    expect(normalizeHostKeyFingerprint(fp.slice(7))).toBe(fp);
  });

  test("command always wrapped through run-sandboxed.sh, quoted", () => {
    expect(buildSandboxCommand("curl -s https://amartha.com")).toBe(
      "/home/memes-agent/run-sandboxed.sh 'curl -s https://amartha.com'",
    );
    expect(shellQuote("echo 'halo'")).toBe("'echo '\\''halo'\\'''");
  });
});

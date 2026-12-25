import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import readline from "node:readline";

const exe = process.argv[2];
if (!exe || !fs.existsSync(exe)) {
  console.error("usage: node scripts/ci/mcp-smoke.mjs <release draw2prompt executable>");
  process.exit(2);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "draw2prompt-mcp-smoke-"));
const home = path.join(root, "home");
const data = path.join(root, "data");
fs.mkdirSync(home);
fs.mkdirSync(path.join(data, "tmp"), { recursive: true });
fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ schema_version: 1, agent_handoff_enabled: true }));

const child = spawn(exe, ["--mcp-stdio"], {
  stdio: ["pipe", "pipe", "ignore"],
  windowsHide: true,
  env: { ...process.env, HOME: home, XDG_DATA_HOME: path.join(home, "share"), DRAW2PROMPT_MCP_DATA_DIR: data }
});
const exited = new Promise(resolve => child.on("exit", (code, signal) => resolve({ code, signal })));
const waiting = new Map();
const failures = [];

readline.createInterface({ input: child.stdout }).on("line", line => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    failures.push(`stdout line is not JSON: ${line.slice(0, 200)}`);
    return;
  }
  if (message.jsonrpc !== "2.0") failures.push(`not a JSON-RPC 2.0 message: ${line.slice(0, 200)}`);
  waiting.get(message.id)?.(message);
});

let nextId = 1;
function send(message) {
  child.stdin.write(JSON.stringify(message) + "\n");
}
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${method}: no reply within 30 s`)), 30_000);
    waiting.set(id, message => { clearTimeout(timer); resolve(message); });
    send({ jsonrpc: "2.0", id, method, params });
  });
}

function check(condition, message) {
  if (!condition) failures.push(message);
}

try {
  const init = await request("initialize", {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ci-smoke", version: "0" }
  });
  check(init.result?.serverInfo?.name === "draw2prompt", `initialize: unexpected reply ${JSON.stringify(init)}`);
  check(init.result?.protocolVersion === "2025-06-18", `initialize: protocol ${init.result?.protocolVersion}`);
  check(typeof init.result?.capabilities?.tools === "object", "initialize: tools capability missing");
  send({ jsonrpc: "2.0", method: "notifications/initialized" });

  const list = await request("tools/list", {});
  const names = (list.result?.tools ?? []).map(tool => tool.name);
  check(JSON.stringify(names) === JSON.stringify(["list_annotations", "get_annotation"]), `tools/list: ${JSON.stringify(names)}`);
  check((list.result?.tools ?? []).every(tool => tool.annotations?.readOnlyHint === true), "tools/list: a tool is not read-only");

  const call = await request("tools/call", { name: "list_annotations", arguments: {} });
  const body = JSON.parse(call.result?.content?.[0]?.text ?? "{}");
  check(call.result?.isError === true && body.status === "settings_missing",
    `release build must ignore the data folder override: ${JSON.stringify(call)}`);

  child.stdin.end();
  const timeout = new Promise(resolve => setTimeout(() => resolve({ code: "timeout" }), 15_000));
  const exit = await Promise.race([exited, timeout]);
  check(exit.code === 0, `exit after stdin closed: ${JSON.stringify(exit)}`);
} catch (error) {
  failures.push(String(error));
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill();
  fs.rmSync(root, { recursive: true, force: true });
}

if (failures.length) {
  console.error("MCP stdio smoke failed:\n- " + failures.join("\n- "));
  process.exit(1);
}
console.log("MCP stdio smoke passed: initialize, tools/list, release data folder override ignored, exit on stdin end");

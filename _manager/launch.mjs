// Lance le gestionnaire en arrière-plan (ou réutilise celui déjà ouvert) puis ouvre le navigateur.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { projectRoot } from "./store.mjs";

const APP_ID = "mmi-ressources-manager";
const root = fs.realpathSync(projectRoot);
const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  console.error("Installez Node.js 22 ou plus récent depuis https://nodejs.org.");
  process.exit(1);
}
const runtime = path.join(root, ".manager");
fs.mkdirSync(runtime, { recursive: true });
const stateFile = path.join(runtime, "server.json");

async function probe(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(600) });
    if (!response.ok) return false;
    const data = await response.json();
    return data.app === APP_ID && data.root.toLowerCase() === root.toLowerCase();
  } catch {
    return false;
  }
}

async function openBrowser(url) {
  if (process.argv.includes("--no-open")) return true;
  const child =
    process.platform === "win32"
      ? spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { stdio: "ignore", windowsHide: true })
      : spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" });
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.unref();
      resolve(true);
    }, 5000);
    child.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

let previous;
try {
  previous = JSON.parse(fs.readFileSync(stateFile, "utf8"));
} catch {}
let selected = previous?.port && (await probe(previous.port)) ? previous.port : null;

if (!selected) {
  for (let port = 4920; port <= 4930 && !selected; port++) {
    if (await probe(port)) {
      selected = port;
      break;
    }
    const log = fs.openSync(path.join(runtime, "server.log"), "a");
    const child = spawn(process.execPath, [fileURLToPath(new URL("./server.mjs", import.meta.url))], {
      cwd: root,
      env: { ...process.env, MMI_MANAGER_PORT: String(port) },
      detached: true,
      windowsHide: true,
      stdio: ["ignore", log, log],
    });
    fs.closeSync(log);
    let exited = false;
    child.on("exit", () => (exited = true));
    child.on("error", () => (exited = true));
    child.unref();
    for (let i = 0; i < 30 && !exited; i++) {
      await new Promise((r) => setTimeout(r, 150));
      if (await probe(port)) {
        selected = port;
        break;
      }
    }
  }
}

if (!selected) {
  console.error("Démarrage impossible. Consultez .manager/server.log dans le dossier du projet.");
  process.exitCode = 1;
} else {
  fs.writeFileSync(stateFile, JSON.stringify({ port: selected }));
  const url = `http://127.0.0.1:${selected}/manager/`;
  console.log(`Le gestionnaire est prêt : ${url}`);
  if (!(await openBrowser(url))) {
    console.error(`Le navigateur ne s'est pas ouvert. Copiez cette adresse dans votre navigateur : ${url}`);
    process.exitCode = 1;
  }
}

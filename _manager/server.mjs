// Serveur local du gestionnaire : accessible uniquement depuis cet ordinateur (127.0.0.1).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createStore, projectRoot, UserError } from "./store.mjs";
import { checkLinks, fetchInfo } from "./web.mjs";
import { publish, publishStatus } from "./publish.mjs";
import { closeProposal, listProposals } from "./github.mjs";
import { validateData } from "../scripts/validate.mjs";

export const APP_ID = "mmi-ressources-manager";
const here = path.dirname(fileURLToPath(import.meta.url));
const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

// Fichiers statiques autorisés (aucun autre fichier du disque n'est servi).
const fontFiles = {
  "sans-400.woff2": "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2",
  "sans-500.woff2": "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2",
  "sans-600.woff2": "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2",
  "mono-500.woff2": "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2",
};

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) reject(new UserError("Requête trop volumineuse.", 413));
      else chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new UserError("Requête illisible."));
      }
    });
    request.on("error", reject);
  });
}

export async function startServer({ root = projectRoot, port = 4920 } = {}) {
  const store = createStore(root);
  const token = randomBytes(32).toString("hex");

  const server = http.createServer(async (request, response) => {
    const send = (status, value) => {
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(value));
    };
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader("X-Frame-Options", "DENY");
    try {
      const host = `127.0.0.1:${server.address().port}`;
      if (request.headers.host !== host) throw new UserError("Ouvrez le gestionnaire avec son adresse 127.0.0.1.", 403);
      const origin = `http://${host}`;
      if ((request.headers.origin && request.headers.origin !== origin) || request.headers["sec-fetch-site"] === "cross-site") throw new UserError("Origine de la requête refusée.", 403);
      const url = new URL(request.url, origin);
      const route = url.pathname;

      if (route.startsWith("/api/")) {
        if (request.method === "GET") {
          if (route === "/api/health") return send(200, { app: APP_ID, root: store.root });
          if (route === "/api/session") return send(200, { token });
          if (route === "/api/data") return send(200, store.get());
          if (route === "/api/backups") return send(200, store.listBackups());
          if (route === "/api/publish") return send(200, await publishStatus(store.root));
          if (route === "/api/proposals") return send(200, await listProposals(store.root, store.get().categories));
          throw new UserError("Action introuvable.", 404);
        }
        if (!["POST", "PUT", "DELETE"].includes(request.method)) throw new UserError("Méthode refusée.", 405);
        if (request.headers["x-manager-token"] !== token || !request.headers["content-type"]?.startsWith("application/json")) {
          throw new UserError("Session expirée. Actualisez la page.", 403);
        }
        const input = await readBody(request);
        if (!input || typeof input !== "object" || Array.isArray(input)) throw new UserError("Requête invalide.");

        if (route === "/api/resources" && request.method === "POST") return send(201, store.saveResource(input));
        if (route.startsWith("/api/resources/")) {
          const id = decodeURIComponent(route.slice("/api/resources/".length));
          if (request.method === "PUT") return send(200, store.saveResource(input, id));
          if (request.method === "DELETE") return send(200, store.deleteResource(id, input.revision));
        }
        if (route === "/api/categories" && request.method === "PUT") return send(200, store.saveCategories(input.categories, input.revision));
        if (route === "/api/restore" && request.method === "POST") return send(200, store.restore(input.id, input.revision));
        if (route.startsWith("/api/proposals/") && route.endsWith("/close") && request.method === "POST") {
          return send(200, await closeProposal(store.root, route.split("/")[3], input.decision, input.message));
        }
        if (route === "/api/fetch-info" && request.method === "POST") return send(200, await fetchInfo(input.url));
        if (route === "/api/check-links" && request.method === "POST") {
          const all = store.get().resources;
          const ids = Array.isArray(input.ids) ? new Set(input.ids) : null;
          return send(200, await checkLinks(ids ? all.filter((r) => ids.has(r.id)) : all));
        }
        if (route === "/api/publish" && request.method === "POST") {
          return send(200, await publish(store.root, { message: typeof input.message === "string" ? input.message : "", validate: () => validateData(store.get()) }));
        }
        if (route === "/api/stop" && request.method === "POST") {
          send(200, { ok: true });
          setTimeout(() => {
            server.close();
            server.closeAllConnections?.();
          }, 100);
          return;
        }
        throw new UserError("Action introuvable.", 404);
      }

      if (!["GET", "HEAD"].includes(request.method)) throw new UserError("Méthode refusée.", 405);
      if (route === "/") {
        response.writeHead(302, { Location: "/manager/" });
        return response.end();
      }
      let file = null;
      if (route === "/manager/" || route === "/manager") file = path.join(here, "public", "index.html");
      else if (/^\/manager\/(app\.js|style\.css)$/.test(route)) file = path.join(here, "public", route.slice(9));
      else if (route === "/manager/favicon.svg") file = path.join(store.root, "public", "favicon.svg");
      else if (route.startsWith("/manager/fonts/") && fontFiles[route.slice(15)]) file = path.join(store.root, "node_modules", fontFiles[route.slice(15)]);
      if (!file || !fs.existsSync(file)) throw new UserError("Fichier introuvable.", 404);

      const type = mime[path.extname(file)];
      if (type.startsWith("text/html")) {
        response.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://icons.duckduckgo.com; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        );
      }
      const bytes = fs.readFileSync(file);
      response.writeHead(200, { "Content-Type": type, "Content-Length": bytes.length });
      response.end(request.method === "HEAD" ? undefined : bytes);
    } catch (error) {
      if (!error.status) console.error(error);
      if (!response.headersSent) {
        send(error.status || 500, {
          error: error.status ? error.message : "Une erreur inattendue s'est produite. Consultez .manager/server.log.",
          details: error.details,
        });
      } else response.end();
    }
  });
  server.requestTimeout = 120_000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return { server, store, url: `http://127.0.0.1:${server.address().port}/manager/` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.MMI_MANAGER_PORT || 4920);
  startServer({ port })
    .then(({ url }) => console.log(`Gestionnaire des ressources : ${url}`))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

// Lecture et écriture de src/data/data.json, avec sauvegarde automatique avant chaque modification.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dataWarnings, incompleteReasons, LANGS, serializeData, validateData } from "../scripts/validate.mjs";
import { syncTemplate } from "./issue-template.mjs";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_FILE = "src/data/data.json";
const MAX_BACKUPS = 60;

export class UserError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const slugify = (value) =>
  String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
/** Forme comparable d'un lien : sans protocole, « www. », ancre ni « / » final. */
export const linkKey = (url) => String(url ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/#.*$/, "").replace(/\/+$/, "");
const clean = (v, max = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function createStore(root = projectRoot) {
  const file = path.join(root, DATA_FILE);
  const backupDir = path.join(root, ".manager", "backups");

  function readRaw() {
    const text = fs.readFileSync(file, "utf8");
    return { text, data: JSON.parse(text), revision: createHash("sha1").update(text.replace(/\r\n/g, "\n")).digest("hex").slice(0, 16) };
  }

  function get() {
    const { data, revision } = readRaw();
    const incomplete = {};
    for (const r of data.resources) {
      const reasons = incompleteReasons(r);
      if (reasons.length) incomplete[r.id] = reasons;
    }
    return { ...data, revision, warnings: dataWarnings(data), incomplete };
  }

  function backup(text, label) {
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const name = `${stamp}--${slugify(label).slice(0, 40) || "modification"}.json`;
    fs.writeFileSync(path.join(backupDir, name), text);
    const all = fs.readdirSync(backupDir).filter((f) => f.endsWith(".json")).sort();
    for (const old of all.slice(0, Math.max(0, all.length - MAX_BACKUPS))) fs.rmSync(path.join(backupDir, old), { force: true });
  }

  /** Applique une modification : vérifie la révision, valide, sauvegarde l'ancien fichier, écrit. */
  function mutate(revision, label, change) {
    const current = readRaw();
    if (revision && revision !== current.revision) {
      throw new UserError("Le fichier a été modifié ailleurs depuis l'ouverture de cette page. Actualisez pour voir la dernière version.", 409);
    }
    const data = structuredClone(current.data);
    const result = change(data);
    const errors = validateData(data);
    if (errors.length) throw new UserError(errors[0], 422, errors);
    backup(current.text, label);
    const tmp = `${file}.tmp`;
    // Garde les fins de ligne du fichier d'origine (CRLF sous Windows) pour ne pas créer de faux changements.
    const output = serializeData(data);
    fs.writeFileSync(tmp, current.text.includes("\r\n") ? output.replace(/\n/g, "\r\n") : output);
    fs.renameSync(tmp, file);
    try {
      syncTemplate(root, data.categories);
    } catch (error) {
      console.error("Formulaire GitHub non mis à jour :", error); // sera retenté à la mise en ligne
    }
    return { ...get(), result };
  }

  function normalizeResource(input, data, existingId) {
    const name = clean(input.name, 80);
    if (!name) throw new UserError("Donnez un nom à la ressource.");
    let url = clean(input.url, 500);
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    try {
      const u = new URL(url);
      if (!["http:", "https:"].includes(u.protocol)) throw new Error();
    } catch {
      throw new UserError("Le lien n'est pas valide. Exemple : https://coolors.co/");
    }
    const duplicate = data.resources.find((r) => linkKey(r.url) === linkKey(url) && r.id !== existingId);
    if (duplicate) throw new UserError(`Ce lien est déjà dans la liste : « ${duplicate.name} ».`, 409);
    const description = clean(input.description, 220);
    if (!description) throw new UserError("Ajoutez une courte description (une phrase).");
    if (!data.categories.some((c) => c.id === input.category)) throw new UserError("Choisissez une catégorie.");
    if (!(input.pricing in data.pricing)) throw new UserError("Choisissez un prix.");
    if (!LANGS.includes(input.lang)) throw new UserError("Choisissez la langue du site.");
    const tags = [...new Set((Array.isArray(input.tags) ? input.tags : []).filter((t) => t in data.tags))];
    const addedAt = /^\d{4}-\d{2}-\d{2}$/.test(input.addedAt ?? "") ? input.addedAt : today();

    let id = existingId;
    if (!id) {
      const base = slugify(input.id || name) || "ressource";
      id = base;
      for (let n = 2; data.resources.some((r) => r.id === id); n++) id = `${base}-${n}`;
    }
    return { id, name, url, description, category: input.category, tags, pricing: input.pricing, lang: input.lang, addedAt };
  }

  return {
    root,
    get,

    saveResource(input, id) {
      return mutate(input.revision, id ? `modif-${id}` : `ajout-${input.name}`, (data) => {
        if (id) {
          const index = data.resources.findIndex((r) => r.id === id);
          if (index < 0) throw new UserError("Cette ressource n'existe plus.", 404);
          data.resources[index] = normalizeResource(input, data, id);
          return data.resources[index];
        }
        const resource = normalizeResource(input, data);
        data.resources.push(resource);
        return resource;
      });
    },

    deleteResource(id, revision) {
      return mutate(revision, `suppression-${id}`, (data) => {
        const index = data.resources.findIndex((r) => r.id === id);
        if (index < 0) throw new UserError("Cette ressource n'existe plus.", 404);
        return data.resources.splice(index, 1)[0];
      });
    },

    /** Remplace la liste des catégories (ordre, noms, descriptions, ajouts, suppressions). */
    saveCategories(list, revision) {
      if (!Array.isArray(list) || !list.length) throw new UserError("Il faut au moins une catégorie.");
      return mutate(revision, "categories", (data) => {
        const next = list.map((c) => {
          const label = clean(c.label, 50);
          if (!label) throw new UserError("Chaque catégorie doit avoir un nom.");
          const id = c.id && data.categories.some((old) => old.id === c.id) ? c.id : slugify(c.id || label);
          return { id, label, description: clean(c.description, 160) };
        });
        const ids = new Set(next.map((c) => c.id));
        if (ids.size !== next.length) throw new UserError("Deux catégories ont le même nom ou identifiant.");
        for (const old of data.categories) {
          if (!ids.has(old.id)) {
            const used = data.resources.filter((r) => r.category === old.id).length;
            if (used) throw new UserError(`Impossible de supprimer « ${old.label} » : ${used} ressource(s) l'utilisent. Déplacez-les d'abord.`, 409);
          }
        }
        data.categories = next;
        return next;
      });
    },

    listBackups() {
      if (!fs.existsSync(backupDir)) return [];
      return fs
        .readdirSync(backupDir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .reverse()
        .map((name) => {
          const [stamp, label = ""] = name.replace(/\.json$/, "").split("--");
          const date = stamp.replace(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, "$1T$2:$3:$4.$5Z");
          let count = null;
          try {
            count = JSON.parse(fs.readFileSync(path.join(backupDir, name), "utf8")).resources.length;
          } catch {}
          return { id: name, date, label, count };
        });
    },

    restore(id, revision) {
      if (!/^[\w.-]+\.json$/.test(id ?? "")) throw new UserError("Sauvegarde introuvable.", 404);
      const source = path.join(backupDir, id);
      if (!fs.existsSync(source)) throw new UserError("Sauvegarde introuvable.", 404);
      let restored;
      try {
        restored = JSON.parse(fs.readFileSync(source, "utf8"));
      } catch {
        throw new UserError("Cette sauvegarde est illisible.", 422);
      }
      return mutate(revision, "avant-restauration", (data) => {
        Object.assign(data, restored);
        return { restored: id };
      });
    },
  };
}

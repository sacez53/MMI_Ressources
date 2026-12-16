import raw from "../data/data.json";

export type Pricing = keyof typeof raw.pricing;
export type Category = { id: string; label: string; description: string };
export type Resource = {
  id: string;
  name: string;
  url: string;
  description: string;
  category: string;
  tags: string[];
  pricing: Pricing;
  lang: "fr" | "en";
  addedAt: string;
};

export const categories: Category[] = raw.categories;
export const tagLabels: Record<string, string> = raw.tags;
export const pricingLabels: Record<string, string> = raw.pricing;
export const resources = raw.resources as Resource[];

const categoryOrder = new Map(categories.map((c, i) => [c.id, i]));
export const categoryLabel = (id: string) =>
  categories.find((c) => c.id === id)?.label ?? id;

/** Ressources triées par catégorie (ordre du JSON), puis par nom. */
export const sortedResources = [...resources].sort(
  (a, b) =>
    (categoryOrder.get(a.category) ?? 0) - (categoryOrder.get(b.category) ?? 0) ||
    a.name.localeCompare(b.name, "fr"),
);

export const countByCategory = (id: string) =>
  resources.filter((r) => r.category === id).length;

export const hostname = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** Texte normalisé (sans accents, minuscules) utilisé par la recherche. */
export const normalize = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const NEW_DAYS = 60;
export const isNew = (addedAt: string, now = new Date()) =>
  (now.getTime() - new Date(addedAt).getTime()) / 86_400_000 <= NEW_DAYS;

export const REPO_URL = "https://github.com/sacez53/MMI_Ressources";
export const PROPOSE_URL = `${REPO_URL}/issues/new?template=proposer-une-ressource.yml`;

/** Préfixe un chemin interne avec la base du site (/MMI_Ressources). */
export const withBase = (path = "") =>
  `${import.meta.env.BASE_URL.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;

/** Raccourcis « Je veux… » : un besoin concret mène à une ou plusieurs catégories. */
export const needs: { label: string; categories: string[] }[] = [
  { label: "Trouver une police d'écriture", categories: ["typographie"] },
  { label: "Choisir des couleurs", categories: ["couleurs"] },
  { label: "Des photos ou vidéos gratuites", categories: ["images"] },
  { label: "Des icônes ou illustrations", categories: ["icones"] },
  { label: "Trouver de l'inspiration", categories: ["inspiration", "tendances"] },
  { label: "Présenter mon projet (mockup)", categories: ["mockups"] },
  { label: "Créer une identité visuelle", categories: ["chartes-graphiques", "couleurs", "typographie"] },
  { label: "Maquetter un site ou une appli", categories: ["ui-ux"] },
  { label: "Apprendre à coder", categories: ["apprendre", "dev-web"] },
  { label: "Monter une vidéo, faire du son", categories: ["audiovisuel"] },
  { label: "Faire de la 3D ou de l'animation", categories: ["motion-3d"] },
  { label: "Rendre mon site accessible", categories: ["accessibilite"] },
];

/** Explication simple de chaque tarif. */
export const pricingHelp: Record<string, string> = {
  gratuit: "entièrement gratuit",
  freemium: "version de base gratuite, options payantes",
  payant: "abonnement ou achat nécessaire",
};

/** Mots à essayer dans la recherche. */
export const searchExamples = ["police", "palette", "photo", "icône", "mockup", "animation", "vidéo", "contraste"];

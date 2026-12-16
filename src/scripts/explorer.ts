// Recherche, vues, filtres (synchronisés dans l'URL), tri, favoris et affichage.

type Sort = "categorie" | "az" | "recent";
type View = "tous" | "favoris" | "nouveautes";
type Layout = "cartes" | "liste";
const FILTER_KEYS = ["cat", "prix", "langue", "type"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
const ADVANCED: FilterKey[] = ["prix", "langue", "type"];

const FAV_KEY = "mmi-favoris";
const LAYOUT_KEY = "mmi-affichage";
const DEFAULT_DESC = document.getElementById("view-desc")!.textContent!;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const grid = $<HTMLDivElement>("grid");
const search = $<HTMLInputElement>("search");
const searchClear = $<HTMLButtonElement>("search-clear");
const sortSelect = $<HTMLSelectElement>("sort");
const resultCount = $<HTMLParagraphElement>("result-count");
const empty = $<HTMLDivElement>("empty");
const viewTitle = $<HTMLHeadingElement>("view-title");
const viewDesc = $<HTMLParagraphElement>("view-desc");
const favCount = $<HTMLSpanElement>("fav-count");
const advanced = $<HTMLDivElement>("advanced");
const advancedToggle = $<HTMLButtonElement>("advanced-toggle");
const advancedCount = $<HTMLSpanElement>("advanced-count");
const resetBtn = $<HTMLButtonElement>("reset-btn");
const needBtns = [...document.querySelectorAll<HTMLButtonElement>("[data-need]")];

const cards = [...grid.querySelectorAll<HTMLElement>(".card")];
const headings = [...grid.querySelectorAll<HTMLElement>(".group-title")];
const scopes = [...document.querySelectorAll<HTMLButtonElement>("[data-view]")];
const layoutBtns = [...document.querySelectorAll<HTMLButtonElement>("[data-layout]")];
const inputs = (key: FilterKey) => [...document.querySelectorAll<HTMLInputElement>(`input[name="${key}"]`)];
const checked = (key: FilterKey) => inputs(key).filter((i) => i.checked).map((i) => i.value);
const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

let view: View = "tous";

// --- Favoris -------------------------------------------------------------
const readFavs = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
};
let favs = readFavs();

function renderFavs() {
  for (const btn of grid.querySelectorAll<HTMLButtonElement>("[data-fav]")) {
    const on = favs.has(btn.dataset.fav!);
    const name = btn.dataset.name ?? "";
    btn.setAttribute("aria-pressed", String(on));
    btn.setAttribute("aria-label", on ? `${name} : retirer de mes favoris` : `${name} : ajouter à mes favoris`);
    btn.querySelector(".fav-text")!.textContent = on ? "En favori" : "Favori";
  }
  favCount.textContent = String(favs.size);
}

grid.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-fav]");
  if (!btn) return;
  const id = btn.dataset.fav!;
  favs.has(id) ? favs.delete(id) : favs.add(id);
  localStorage.setItem(FAV_KEY, JSON.stringify([...favs]));
  renderFavs();
  if (view === "favoris") apply();
});

window.addEventListener("storage", (e) => {
  if (e.key !== FAV_KEY) return;
  favs = readFavs();
  renderFavs();
  apply();
});

// --- URL -----------------------------------------------------------------
function readUrl() {
  const p = new URLSearchParams(location.search);
  search.value = p.get("q") ?? "";
  for (const key of FILTER_KEYS) {
    const values = new Set((p.get(key) ?? "").split(",").filter(Boolean));
    inputs(key).forEach((i) => (i.checked = values.has(i.value)));
  }
  const tri = p.get("tri");
  sortSelect.value = tri === "az" || tri === "recent" ? tri : "categorie";
  const vue = p.get("vue");
  view = vue === "favoris" || vue === "nouveautes" ? vue : "tous";
}

function writeUrl() {
  const p = new URLSearchParams();
  const q = search.value.trim();
  if (q) p.set("q", q);
  if (view !== "tous") p.set("vue", view);
  for (const key of FILTER_KEYS) {
    const v = checked(key);
    if (v.length) p.set(key, v.join(","));
  }
  if (sortSelect.value !== "categorie") p.set("tri", sortSelect.value);
  const qs = p.toString().replace(/%2C/g, ",");
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}

// --- Tri -----------------------------------------------------------------
function reorder(sort: Sort) {
  grid.dataset.mode = sort;
  let items: HTMLElement[];
  if (sort === "categorie") {
    items = [...headings, ...cards].sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order));
  } else if (sort === "az") {
    items = [...cards].sort((a, b) => a.dataset.name!.localeCompare(b.dataset.name!, "fr"));
  } else {
    items = [...cards].sort(
      (a, b) => b.dataset.added!.localeCompare(a.dataset.added!) || a.dataset.name!.localeCompare(b.dataset.name!, "fr"),
    );
  }
  grid.append(...items);
}

// --- Titre de la vue -----------------------------------------------------
function renderIntro(cats: string[]) {
  const catLabels = inputs("cat").filter((i) => i.checked).map((i) => i.dataset.label!);
  let title = "Toutes les ressources";
  let desc = DEFAULT_DESC;
  if (view === "favoris") {
    title = "Favoris";
    desc = "Les ressources que vous avez marquées d'une étoile. Elles restent enregistrées dans ce navigateur.";
  } else if (view === "nouveautes") {
    title = "Nouveautés";
    desc = "Les ressources ajoutées ces 60 derniers jours.";
  } else if (cats.length === 1) {
    const input = inputs("cat").find((i) => i.checked);
    title = catLabels[0];
    desc = input?.dataset.desc ?? desc;
  } else if (cats.length > 1) {
    const need = needBtns.find((b) => b.getAttribute("aria-pressed") === "true");
    title = need ? need.textContent!.trim() : `${cats.length} catégories`;
    desc = `Catégories : ${catLabels.join(", ")}.`;
  }
  viewTitle.textContent = title;
  viewDesc.textContent = desc;
}

// --- Application ---------------------------------------------------------
function apply() {
  const q = search.value.trim();
  const words = normalize(q).split(/\s+/).filter(Boolean);
  const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, checked(k)])) as Record<FilterKey, string[]>;

  let visible = 0;
  let free = 0;
  const perGroup = new Map<string, number>();
  for (const card of cards) {
    const d = card.dataset;
    const show =
      words.every((w) => d.search!.includes(w)) &&
      (!f.cat.length || f.cat.includes(d.category!)) &&
      (!f.prix.length || f.prix.includes(d.pricing!)) &&
      (!f.langue.length || f.langue.includes(d.lang!)) &&
      (!f.type.length || d.tags!.split(" ").some((t) => f.type.includes(t))) &&
      (view !== "favoris" || favs.has(d.id!)) &&
      (view !== "nouveautes" || d.new === "1");
    card.hidden = !show;
    if (show) {
      visible++;
      if (d.pricing === "gratuit") free++;
      perGroup.set(d.category!, (perGroup.get(d.category!) ?? 0) + 1);
    }
  }

  const grouped = sortSelect.value === "categorie";
  for (const h of headings) {
    const n = perGroup.get(h.dataset.group!) ?? 0;
    h.hidden = !grouped || n === 0;
    h.querySelector("span")!.textContent = String(n);
  }

  // Compteurs et états
  resultCount.textContent = `${visible} ressource${visible > 1 ? "s" : ""} affichée${visible > 1 ? "s" : ""}`;
  empty.hidden = visible > 0;
  empty.querySelector(".empty-title")!.textContent =
    view === "favoris" && favs.size === 0
      ? "Aucun favori pour l'instant. Cliquez sur « Favori » sur une ressource pour la garder ici."
      : "Aucune ressource ne correspond.";

  const pct = visible ? Math.round((free / visible) * 100) : 0;
  $("stat-total").textContent = `${visible} ressource${visible > 1 ? "s" : ""}`;
  $("stat-free").textContent = `${free} gratuite${free > 1 ? "s" : ""}`;
  $("stat-pct").textContent = `${pct}%`;
  $("stat-bar").style.width = `${pct}%`;

  // Raccourcis « besoin » actifs si leurs catégories correspondent exactement
  const catKey = [...f.cat].sort().join(",");
  needBtns.forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.need!.split(",").sort().join(",") === catKey && catKey !== "")),
  );

  // « Toutes » n'est surligné que si aucune catégorie n'est choisie
  scopes.forEach((s) =>
    s.setAttribute("aria-pressed", String(s.dataset.view === view && !(view === "tous" && f.cat.length))),
  );
  const advancedActive = ADVANCED.reduce((n, k) => n + f[k].length, 0);
  advancedCount.hidden = advancedActive === 0;
  advancedCount.textContent = String(advancedActive);
  searchClear.hidden = !q;
  resetBtn.hidden = !(q || view !== "tous" || FILTER_KEYS.some((k) => f[k].length));

  renderIntro(f.cat);
  writeUrl();
}

function resetAll() {
  FILTER_KEYS.forEach((k) => inputs(k).forEach((i) => (i.checked = false)));
  search.value = "";
  view = "tous";
  apply();
}

// --- Événements ----------------------------------------------------------
search.addEventListener("input", apply);
document.addEventListener("change", (e) => {
  if ((e.target as HTMLElement).matches("input[type=checkbox][name]")) apply();
});
sortSelect.addEventListener("change", () => {
  reorder(sortSelect.value as Sort);
  apply();
});
scopes.forEach((s) =>
  s.addEventListener("click", () => {
    view = s.dataset.view as View;
    apply();
  }),
);
searchClear.addEventListener("click", () => {
  search.value = "";
  apply();
  search.focus();
});
resetBtn.addEventListener("click", resetAll);
document.querySelectorAll("[data-reset]").forEach((b) => b.addEventListener("click", resetAll));

advancedToggle.addEventListener("click", () => {
  const open = advanced.hidden;
  advanced.hidden = !open;
  advancedToggle.setAttribute("aria-expanded", String(open));
});


document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  const typing = target.closest("input:not([type=checkbox]), textarea, select, [contenteditable]");
  if (e.key === "/" && !typing) {
    e.preventDefault();
    search.focus();
    search.select();
  } else if (e.key === "Escape" && target === search && search.value) {
    search.value = "";
    apply();
  }
});

// --- Raccourcis « Je veux… » et exemples de recherche --------------------
needBtns.forEach((b) =>
  b.addEventListener("click", () => {
    const wanted = new Set(b.dataset.need!.split(","));
    const alreadyOn = b.getAttribute("aria-pressed") === "true";
    inputs("cat").forEach((i) => (i.checked = !alreadyOn && wanted.has(i.value)));
    view = "tous";
    apply();
    if (!alreadyOn) $("resultats").scrollIntoView({ behavior: "smooth", block: "start" });
  }),
);

document.querySelectorAll<HTMLButtonElement>("[data-example]").forEach((b) =>
  b.addEventListener("click", () => {
    search.value = b.dataset.example!;
    apply();
    search.focus();
  }),
);

// --- Message d'accueil ---------------------------------------------------
$("welcome-close").addEventListener("click", () => {
  localStorage.setItem("mmi-accueil-vu", "1");
  document.documentElement.classList.add("welcome-seen");
  search.focus();
});

// --- Affichage cartes / liste --------------------------------------------
function setLayout(layout: Layout) {
  document.body.dataset.layout = layout;
  layoutBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.layout === layout)));
  localStorage.setItem(LAYOUT_KEY, layout);
}
layoutBtns.forEach((b) => b.addEventListener("click", () => setLayout(b.dataset.layout as Layout)));

// --- Favicons : repli sur l'initiale si l'icône ne charge pas -------------
const dropIcon = (img: HTMLImageElement) => img.remove();
document.addEventListener(
  "error",
  (e) => {
    const t = e.target;
    if (t instanceof HTMLImageElement && t.closest(".favicon")) dropIcon(t);
  },
  true,
);
grid.querySelectorAll<HTMLImageElement>(".favicon img").forEach((img) => {
  if (img.complete && img.naturalWidth === 0) dropIcon(img);
  else img.addEventListener("load", () => img.naturalWidth <= 1 && dropIcon(img));
});

// --- Démarrage -----------------------------------------------------------
readUrl();
if (ADVANCED.some((k) => checked(k).length)) {
  advanced.hidden = false;
  advancedToggle.setAttribute("aria-expanded", "true");
}
setLayout(localStorage.getItem(LAYOUT_KEY) === "liste" ? "liste" : "cartes");
renderFavs();
reorder(sortSelect.value as Sort);
apply();

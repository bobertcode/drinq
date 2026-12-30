// Makes data/drinks.json from the open Bar Assistant recipes (MIT licence), and
// data/ingredients.json: what you choose from for your own drinks.
//
//   git clone --depth 1 https://github.com/bar-assistant/data.git some-folder
//   node scripts/build-drinks.mjs some-folder
//
// Drinks that are missing there live in data/extra-drinks.json and are added.
// Pictures aren't copied: the app loads them from that same version of the
// recipes (jsDelivr), and shows whose they are.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source) throw new Error("Usage: node scripts/build-drinks.mjs <folder with bar-assistant/data>");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const commit = execFileSync("git", ["-C", source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

function readAll(kind) {
  const folder = path.join(source, "data", kind);
  return fs.readdirSync(folder).map((id) => ({ ...readJson(path.join(folder, id, "data.json")), id }));
}

const ingredients = new Map(readAll("ingredients").map((item) => [item.id, item]));

// ---------- Which liquor a drink belongs to ----------

// The first of these found going up from an ingredient: tequila → mezcal → spirits
const FAMILIES = {
  vodka: "vodka",
  gin: "gin",
  "sugarcane-based-spirits": "rum",
  tequila: "tequila",
  mezcal: "mezcal",
  whiskey: "whiskey",
  brandy: "brandy",
  spirits: "other",
  aperitif: "aperitif",
  "fortified-wine": "wine",
  wines: "wine",
  beer: "wine",
  liqueurs: "liqueur",
  "creme-de": "liqueur",
  "pimms-1": "liqueur",
  bitters: "bitters", // only counts when it's more than some dashes
};
const SPIRITS = ["vodka", "gin", "rum", "tequila", "mezcal", "whiskey", "brandy", "other"];
// Sold as a wine, but drunk like Campari
const LIKE_CAMPARI = ["aperitivo-cappelletti"];

function family(id) {
  if (LIKE_CAMPARI.includes(id)) return "aperitif";
  for (let item = ingredients.get(id); item; item = ingredients.get(item._parent_id)) {
    if (FAMILIES[item.id]) return FAMILIES[item.id];
  }
  return null;
}

const ML = { ml: 1, oz: 30, part: 30, parts: 30, shot: 40, cup: 240, bottle: 700, tablespoon: 15, tablespoons: 15, tsp: 5, teaspoon: 5, barspoon: 5, g: 1 };
const volume = ({ amount, units }) => (/^top/.test(units) ? 60 : (amount || 0) * (ML[units] ?? 1));

// The spirit there is most of. Without a real pour of one: the aperitif (a
// spritz is about the Aperol, not the prosecco), else the wine or liqueur.
// No spirit and called a spritz: with the other spritzes.
function mainLiquor(list, isSpritz) {
  const totals = {};
  for (const item of list) {
    const name = family(item._id);
    if (name && !item.optional) totals[name] = (totals[name] || 0) + volume(item);
  }
  if (totals.bitters >= 15 && !SPIRITS.some((name) => totals[name])) totals.aperitif = (totals.aperitif || 0) + totals.bitters;
  const most = (names) => names.filter((name) => totals[name]).sort((a, b) => totals[b] - totals[a])[0];
  const spirit = most(SPIRITS);
  const rest = most(["aperitif", "wine", "liqueur"]);
  if (spirit && (!rest || totals[spirit] >= 22 || totals[spirit] >= totals[rest] / 2)) return spirit;
  if (isSpritz && rest) return "aperitif";
  if (totals.aperitif >= 15) return "aperitif";
  return rest || spirit || "free";
}

// Shown first in the overview: the bartenders' association's (IBA) list, and these
const WELL_KNOWN = [
  "white-russian", "screwdriver", "gin-tonic", "gin-and-tonic", "gin-basil-smash", "tom-collins", "gimlet", "paloma", "tequila-spritz", "dark-n-stormy",
  "hurricane", "gold-rush", "whiskey-highball", "mezcal-margarita", "mezcal-mule", "mezcal-sour", "oaxaca-negroni", "jack-rose", "campari-spritz",
  "hugo-spritz", "limoncello-spritz", "negroni-sbagliato", "amaretto-sour", "b-52", "pimms-cup", "sangria", "absinthe-frappe", "shirley-temple", "mango-mule",
];

// ---------- How strong it is ----------
// The recipes have it (alcohol by volume, with the melted ice counted in). It's
// worked out the same way here where it's missing or can't be right: some
// liquors are listed without their strength, or with a wrong one.

const STRENGTHS = {
  rum: 40, "gentian-liqueur": 18, "sparkling-wine": 11.5, fino: 15, "creme-de-banane": 20, "chamomile-liqueur": 25,
  "bacon-fat-infused-bourbon": 40, "fig-infused-mezcal": 40, bitters: 44, "bouquet-bitters": 44, "vanilla-extract": 35,
  // Listed, but not what's on the usual bottle
  "pimms-1": 25, "punt-e-mes": 16, "creme-de-mure": 16, "rose-wine": 12, "sloe-gin": 26, "coconut-rum": 21, sake: 15, grappa: 40,
};
const RECALCULATE = ["sangria"]; // listed as 21%, from a bottle of 12% wine
const POURED = { ml: 1, oz: 30, part: 30, shot: 30, bottle: 750, tablespoon: 15, tsp: 5, teaspoon: 5, barspoon: 5, dash: 0.8, dashes: 0.8, drop: 0.05, drops: 0.05 };
const dilution = Object.fromEntries(readJson(path.join(source, "data/base_methods.json")).map((item) => [item.name, item.dilution_percentage]));

const strengthOf = (id) => STRENGTHS[id] ?? ingredients.get(id)?.strength ?? 0;

// list: [{ ml, strength }]
function strength(list, method) {
  const total = list.reduce((sum, item) => sum + item.ml, 0);
  const alcohol = list.reduce((sum, item) => sum + (item.ml * item.strength) / 100, 0);
  return total ? (alcohol / (total * (1 + (dilution[method] || 0) / 100))) * 100 : 0;
}

function abv(item) {
  const list = item.ingredients.map((part) => ({
    ml: part._id === "crushed-ice" ? 0 : /^top/.test(part.units) ? 60 : (part.amount || 0) * (POURED[part.units] || 0),
    strength: strengthOf(part._id),
  }));
  const unsure = !item.abv || RECALCULATE.includes(item.id) || item.ingredients.some((part) => part._id in STRENGTHS);
  const value = unsure ? strength(list, item.method) : item.abv;
  return value >= 1 ? Math.round(value) : Math.round(value * 10) / 10;
}

// ---------- Texts ----------

const clean = (text) =>
  (text || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();

// "1. Shake\n2. Strain" → ["Shake", "Strain"]
const steps = (text) =>
  clean(text)
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(\d+\s*[.)]|[-*•])\s*/, "").trim())
    .filter(Boolean);

const UNITS = {
  dashes: "dash", drops: "drop", topup: "top", topups: "top", parts: "part", slices: "slice", leaves: "leaf", sprigs: "sprig", scoops: "scoop",
  chunks: "chunk", wedges: "wedge", stalks: "stalk", beans: "bean", wheels: "wheel", teaspoon: "tsp", tablespoon: "tbsp", tablespoons: "tbsp", strong: "", 1: "", whole: "",
};

const round = (value) => Math.round(value * 100) / 100;

function ingredient(item) {
  const unit = UNITS[item.units] ?? item.units ?? "";
  const result = { name: item.name, amount: item.amount ? round(item.amount) : null, unit };
  if (strengthOf(item._id)) result.abv = strengthOf(item._id);
  if (item.amount_max) result.max = round(item.amount_max);
  const note = [item.optional && "optional", clean(item.note)].filter(Boolean).join(", ");
  if (note) result.note = note;
  const or = item.substitutes?.map((other) => other.name).filter(Boolean);
  if (or?.length) result.or = or;
  return result;
}

// A photo rather than an AI picture, if there is one
function picture(images) {
  const isAi = (image) => /\bAI\b/.test(image.copyright || "");
  const sorted = [...images].sort((a, b) => a.sort - b.sort);
  const image = sorted.find((item) => !isAi(item)) || sorted[0];
  const file = image.uri.replace("file:///", "");
  return { file, credit: isAi(image) ? "AI-generated picture" : clean(image.copyright).replace(/\s*\|\s*/g, ", ") };
}

// ---------- Together ----------

const drinks = readAll("cocktails").map((item) => {
  const { file, credit } = picture(item.images);
  return {
    id: item.id,
    name: item.name.trim(),
    liquor: mainLiquor(item.ingredients, /spritz/i.test([item.name, ...(item.tags || [])].join(" "))),
    known: item.tags?.includes("IBA Cocktail") || WELL_KNOWN.includes(item.id) || undefined,
    about: clean(item.description),
    steps: steps(item.instructions),
    garnish: clean(item.garnish),
    glass: item.glass || "",
    method: item.method || "",
    abv: abv(item),
    tags: item.tags || [],
    ingredients: [...item.ingredients].sort((a, b) => a.sort - b.sort).map(ingredient),
    image: `${item.id}/${file}`,
    credit,
    source: /^https?:\/\//.test(item.source || "") ? item.source : "",
  };
});

const extra = readJson(path.join(root, "data/extra-drinks.json"));
const all = [...drinks.filter((drink) => !extra.some((item) => item.id === drink.id)), ...extra];
all.sort((a, b) => a.name.localeCompare(b.name, "en"));

const result = { images: `https://cdn.jsdelivr.net/gh/bar-assistant/data@${commit}/data/cocktails/`, drinks: all };
// One drink per line, so changes stay readable in git
const text = `{"images":${JSON.stringify(result.images)},"drinks":[\n${all.map((drink) => JSON.stringify(drink)).join(",\n")}\n]}\n`;
fs.writeFileSync(path.join(root, "data/drinks.json"), text);

// ---------- The ingredients, for your own drinks (own-drinks.js) ----------

// group: where it is in the list. The liquors' groups follow from the family
const GROUPS = { juices: "juice", "beverages-sodas": "mixer", sweeteners: "syrup", "fruits-and-vegetables": "fresh", dairy: "fresh" };
function group(id) {
  const kind = family(id);
  if (SPIRITS.includes(kind)) return "spirit";
  if (kind) return kind;
  for (let item = ingredients.get(id); item; item = ingredients.get(item._parent_id)) {
    if (GROUPS[item.id]) return GROUPS[item.id];
  }
  return "more";
}

// Missing, or the colour of the bottle rather than the drink
const COLOURS = { Prosecco: "#f3dfa2", "Sarti Rosa": "#f8707f", Bitters: "#a04a1c", Tea: "#a5622a", "Carrot juice": "#f28322", "White Peach Puree": "#f7cfa4" };

const uses = {};
for (const item of all) for (const { name } of item.ingredients) uses[name] = (uses[name] || 0) + 1;
const parents = new Set([...ingredients.values()].map((item) => item._parent_id));

const list = [...ingredients.values()]
  // Not the names of groups, like "Spirits" or "Juices"
  .filter((item) => uses[item.name] || !parents.has(item.id))
  .map((item) => ({
    name: item.name,
    group: group(item.id),
    family: family(item.id) || undefined,
    abv: strengthOf(item.id) || undefined,
    color: COLOURS[item.name] ?? (/^#[0-9a-f]{6}$/i.test(item.color || "") ? item.color.toLowerCase() : undefined),
    uses: uses[item.name] || 0, // the most used ones come first
  }));
// Only in the extra drinks
for (const item of extra.flatMap((drink) => drink.ingredients.map((part) => ({ ...part, liquor: drink.liquor })))) {
  if (list.some((other) => other.name === item.name)) continue;
  list.push({ name: item.name, group: item.abv ? item.liquor : "more", family: item.abv ? item.liquor : undefined, abv: item.abv, color: COLOURS[item.name], uses: uses[item.name] });
}
const names = new Set();
const unique = list.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, "en")).filter((item) => !names.has(item.name) && names.add(item.name));
fs.writeFileSync(path.join(root, "data/ingredients.json"), `[\n${unique.map((item) => JSON.stringify(item)).join(",\n")}\n]\n`);
console.log(`${unique.length} ingredients`);

const counts = Object.groupBy(all, (drink) => drink.liquor);
console.log(`${all.length} drinks:`, Object.fromEntries(Object.entries(counts).map(([name, list]) => [name, list.length])));

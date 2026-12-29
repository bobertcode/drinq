// drinq: the drinks. The overview (a shelf per main liquor), one liquor's page,
// search, and the sheet with a drink's picture, ingredients and steps.
// The recipes: data/drinks.json, made by scripts/build-drinks.mjs.
// Which page is open is app.js's job (go, goBack).

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child != null && child !== false));
  return node;
}

function icon(path) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<path d="${path}" />`;
  return svg;
}

const GLASS = "M4 5h16l-8 8.5zM12 13.5V20M8 20h8M7 8h10";
const CHEVRON = "M9 6l6 6-6 6";

// Main liquors, in the order of the overview (ids: scripts/build-drinks.mjs)
const LIQUORS = [
  ["vodka", "Vodka"],
  ["gin", "Gin"],
  ["rum", "Rum & Cachaça"],
  ["tequila", "Tequila"],
  ["mezcal", "Mezcal"],
  ["whiskey", "Whiskey"],
  ["brandy", "Brandy & Cognac"],
  ["aperitif", "Aperitif & Spritz"],
  ["wine", "Wine & Bubbles"],
  ["liqueur", "Liqueur"],
  ["other", "More Spirits"],
  ["free", "No & Low Alcohol"],
].map(([id, name]) => ({ id, name }));

const SHELF_SIZE = 12;
const MAX_RESULTS = 100;

let drinks = null; // null = not loaded yet
let imageBase = "";
let openDrink = null; // the drink in the sheet

const drinkById = (id) => drinks?.find((drink) => drink.id === id);
const liquorById = (id) => LIQUORS.find((liquor) => liquor.id === id);
const drinksOf = (liquorId) => drinks.filter((drink) => drink.liquor === liquorId);

// "Piña" is found by "pina", "Bee’s" by "bees"
const searchable = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’‘.]/g, "")
    .toLowerCase();

// ---------- Loading ----------

let drinksRequest = null;
function loadDrinks() {
  drinksRequest ||= fetchDrinks();
  return drinksRequest;
}

async function fetchDrinks() {
  $("drinksStatus").hidden = false;
  $("drinksStatus").textContent = "Loading…";
  $("drinksRetry").hidden = true;
  try {
    const version = new URL(document.querySelector('script[src*="drinks.js"]').src).search;
    const response = await fetch(`./data/drinks.json${version}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    imageBase = data.images;
    drinks = data.drinks.map((drink) => ({
      ...drink,
      searchName: searchable(drink.name),
      searchAll: searchable([...drink.ingredients.map((item) => item.name), ...drink.tags].join(" | ")),
    }));
    $("drinksStatus").hidden = true;
    renderOverview();
    renderSearch();
  } catch (error) {
    console.error("Could not load the drinks:", error);
    $("drinksStatus").textContent = "Could not load the drinks. Check your connection.";
    $("drinksRetry").hidden = false;
    drinksRequest = null;
  }
}

$("drinksRetry").addEventListener("click", async () => {
  await loadDrinks();
  route();
});

// ---------- Pieces ----------

const imageUrl = (drink) => (drink.image.startsWith("./") ? drink.image : imageBase + drink.image.split("/").map(encodeURIComponent).join("/"));

// The picture in its frame; a glass when it doesn't load
function photo(drink, { alt = "", eager = false } = {}) {
  const frame = el("span", { className: "photo" });
  const image = el("img", { alt, decoding: "async", loading: eager ? "eager" : "lazy", src: imageUrl(drink) });
  image.addEventListener("error", () => frame.replaceChildren(icon(GLASS)), { once: true });
  frame.append(image);
  return frame;
}

const mainIngredients = (drink) => [...new Set(drink.ingredients.map((item) => item.name))].slice(0, 3).join(", ");

const card = (drink) =>
  el(
    "button",
    { type: "button", className: "drink-card", onclick: () => go(`#drink/${drink.id}`) },
    photo(drink),
    el("span", { className: "drink-card-name", textContent: drink.name }),
    el("span", { className: "muted small drink-card-text", textContent: mainIngredients(drink) }),
  );

const row = (drink) =>
  el(
    "button",
    { type: "button", className: "drink-row", onclick: () => go(`#drink/${drink.id}`) },
    photo(drink),
    el(
      "span",
      { className: "drink-row-text" },
      el("span", { className: "drink-card-name", textContent: drink.name }),
      el("span", { className: "muted small drink-card-text", textContent: mainIngredients(drink) }),
    ),
    icon(CHEVRON),
  );

const countText = (count) => (count === 1 ? "1 drink" : `${count} drinks`);

// ---------- Overview ----------

function renderOverview() {
  const liquors = LIQUORS.filter((liquor) => drinksOf(liquor.id).length);
  $("liquorChips").replaceChildren(
    ...liquors.map((liquor) => el("button", { type: "button", className: "chip", textContent: liquor.name, onclick: () => go(`#liquor/${liquor.id}`) })),
  );
  $("shelves").replaceChildren(
    ...liquors.map((liquor) => {
      const list = drinksOf(liquor.id);
      // The well-known ones first; all of them, A to Z, are on the liquor's page
      const shelf = [...list.filter((drink) => drink.known), ...list.filter((drink) => !drink.known)].slice(0, SHELF_SIZE);
      const open = () => go(`#liquor/${liquor.id}`);
      return el(
        "section",
        { className: "shelf" },
        el(
          "div",
          { className: "shelf-head" },
          el("h2", { textContent: liquor.name }),
          el("button", { type: "button", className: "link-button", ariaLabel: `See all ${countText(list.length)}: ${liquor.name}`, textContent: `See All ${list.length}`, onclick: open }),
        ),
        el("div", { className: "shelf-row" }, ...shelf.map(card)),
      );
    }),
  );
}

// ---------- One liquor ----------

function renderLiquor(id) {
  const liquor = liquorById(id);
  const list = drinksOf(id);
  $("liquorTitle").textContent = liquor.name;
  $("liquorCount").textContent = countText(list.length);
  if ($("liquorGrid").dataset.liquor === id) return; // still there from before
  $("liquorGrid").dataset.liquor = id;
  $("liquorGrid").replaceChildren(...list.map(card));
}

$("liquorBack").addEventListener("click", () => goBack());

// ---------- Search ----------
// Every word must be in the name or the ingredients; names come first

function findDrinks(text) {
  const query = searchable(text).trim();
  const words = query.split(/\s+/);
  const rank = (drink) => {
    if (drink.searchName.startsWith(query)) return 0;
    if (words.every((word) => drink.searchName.includes(word))) return 1;
    if (words.every((word) => drink.searchName.includes(word) || drink.searchAll.includes(word))) return 2;
    return null;
  };
  return drinks
    .map((drink) => ({ drink, rank: rank(drink) }))
    .filter((item) => item.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .map((item) => item.drink);
}

function renderSearch() {
  if (!drinks) return;
  const text = $("drinkSearch").value.trim();
  $("overview").hidden = Boolean(text);
  $("searchResults").hidden = !text;
  $("drinksStatus").hidden = !text;
  if (!text) {
    $("searchResults").replaceChildren();
    return;
  }
  const found = findDrinks(text);
  $("drinksStatus").textContent = !found.length
    ? `No drinks with “${text}”. Try another name or an ingredient.`
    : found.length > MAX_RESULTS
      ? `${countText(found.length)}, showing the first ${MAX_RESULTS}`
      : countText(found.length);
  $("searchResults").replaceChildren(...found.slice(0, MAX_RESULTS).map(row));
}

$("drinkSearch").addEventListener("input", () => {
  renderSearch();
  $("app").scrollTop = 0;
});
$("drinkSearch").addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.target.blur(); // puts the phone's keyboard away
});

// ---------- Measures ----------
// The recipes mix ml and oz; you see the one you chose (Profile → Measures).
// Bartender's rounding: 1 oz = 30 ml.

const FRACTIONS = [[0, ""], [0.25, "¼"], [0.33, "⅓"], [0.5, "½"], [0.67, "⅔"], [0.75, "¾"], [1, ""]];

function fraction(value) {
  let whole = Math.floor(value);
  const [part, sign] = FRACTIONS.reduce((best, item) => (Math.abs(item[0] - (value - whole)) < Math.abs(best[0] - (value - whole)) ? item : best));
  if (part === 1) whole += 1;
  if (!whole && !sign) return String(Math.round(value * 10) / 10 || Math.round(value * 100) / 100); // tiny: 0.1
  return `${whole || ""}${whole && sign ? " " : ""}${sign}`;
}

const NO_PLURAL = ["ml", "oz", "g", "tsp", "tbsp", "top", "float", "hand-whipped", "inch", "peel", "rinse", ""];
const PLURALS = { dash: "dashes", leaf: "leaves", inch: "inches", splash: "splashes", pinch: "pinches" };

function measure({ amount, max, unit }) {
  if (unit === "top") return "Top up";
  if (amount == null) return unit ? unit[0].toUpperCase() + unit.slice(1) : "";
  const isVolume = unit === "ml" || unit === "oz";
  const factor = !isVolume || unit === measureUnit ? 1 : unit === "oz" ? 30 : 1 / 30;
  const shown = isVolume ? measureUnit : unit;
  const number = (value) => (shown === "ml" || shown === "g" ? String(Math.round(value * factor * 2) / 2) : fraction(value * factor));
  const last = max || amount;
  const word = last > 1 && !NO_PLURAL.includes(shown) ? PLURALS[shown] || `${shown}s` : shown;
  return `${number(amount)}${max ? `–${number(max)}` : ""} ${word}`.trim();
}

// ---------- One drink ----------

const GLASS_NAMES = { Lowball: "Tumbler", Cocktail: "Cocktail glass", Coupe: "Coupe glass", Wine: "Wine glass", Highball: "Highball glass", Champagne: "Champagne glass", Shot: "Shot glass" };

function ingredientRow(item) {
  const notes = [item.note, item.or && `or ${item.or.join(", ")}`].filter(Boolean).join(" · ");
  return el(
    "li",
    { className: "ingredient" },
    el("span", { className: "ingredient-name" }, item.name, notes ? el("span", { className: "muted small", textContent: notes }) : null),
    el("span", { className: "ingredient-amount", textContent: measure(item) }),
  );
}

function renderDrink() {
  const drink = openDrink;
  if (!drink) return;
  const facts = [liquorById(drink.liquor).name, GLASS_NAMES[drink.glass] || drink.glass, drink.abv && `${drink.abv}% alcohol`].filter(Boolean).join(" · ");
  $("drinkContent").replaceChildren(
    ...[
      el("div", { className: "hero" }, photo(drink, { alt: drink.name, eager: true })),
      el("h1", { className: "drink-name", id: "drinkName", textContent: drink.name }),
      el("p", { className: "muted drink-facts", textContent: facts }),
      el("h2", { className: "section-title", textContent: "Ingredients" }),
      el("ul", { className: "card ingredients" }, ...drink.ingredients.map(ingredientRow)),
      el("h2", { className: "section-title", textContent: "How to Make It" }),
      drink.steps.length > 1
        ? el("ol", { className: "card steps" }, ...drink.steps.map((step) => el("li", { textContent: step })))
        : el("p", { className: "card", textContent: drink.steps[0] || "" }),
      drink.garnish && el("h2", { className: "section-title", textContent: "Garnish" }),
      drink.garnish && el("p", { className: "card", textContent: drink.garnish }),
      drink.about && el("h2", { className: "section-title", textContent: "About" }),
      drink.about && el("p", { className: "about", textContent: drink.about }),
      el(
        "p",
        { className: "muted small credit" },
        drink.credit ? `Picture: ${drink.credit}` : "Picture: unknown source",
        drink.source && el("a", { href: drink.source, target: "_blank", rel: "noopener", textContent: "Open the original recipe" }),
      ),
    ].filter(Boolean),
  );
}

function showDrink(drink) {
  openDrink = drink;
  renderDrink();
  if (!$("drinkDialog").open) $("drinkDialog").showModal();
  $("drinkDialog").scrollTop = 0;
}

function hideDrink() {
  openDrink = null;
  if ($("drinkDialog").open) $("drinkDialog").close();
}

$("drinkClose").addEventListener("click", () => goBack());
// Escape, or Android's back gesture: leave the drink's address too
$("drinkDialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  goBack();
});

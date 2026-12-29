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

// Opens a sheet without putting the focus on its first button (browsers do that
// by themselves, and then the X lights up). Tab still goes to the buttons.
function openSheet(dialog) {
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus({ preventScroll: true });
}

// Pressed with a keyboard, not tapped: only then does moving the focus help
const byKeyboard = (event) => event.detail === 0;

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
      // Written all in parts: 1 part = 30 ml, so ml, oz and parts all work
      ingredients: drink.ingredients.some((item) => item.unit === "ml" || item.unit === "oz")
        ? drink.ingredients
        : drink.ingredients.map((item) => (item.unit === "part" ? { ...item, amount: item.amount * 30, max: item.max && item.max * 30, unit: "ml" } : item)),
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

const searchText = () => $("drinkSearch").value.trim();
let scrollBeforeSearch = 0;

function renderSearch() {
  const text = searchText();
  $("searchClear").setAttribute("aria-label", $("drinkSearch").value ? "Clear search" : "Close search");
  const showing = Boolean(text) && Boolean(drinks);
  if (showing === $("searchView").hidden) {
    // Starting or ending a search: the page underneath stays where it was
    if (showing) scrollBeforeSearch = $("app").scrollTop;
    $("searchView").hidden = !showing;
    showView(); // app.js
    $("app").scrollTop = showing ? 0 : scrollBeforeSearch;
  }
  if (!showing) return;
  const found = findDrinks(text);
  $("searchStatus").textContent = !found.length
    ? `No drinks with “${text}”. Try another name or an ingredient.`
    : found.length > MAX_RESULTS
      ? `${countText(found.length)}, showing the first ${MAX_RESULTS}`
      : countText(found.length);
  $("searchResults").replaceChildren(...found.slice(0, MAX_RESULTS).map(row));
}

function openSearch() {
  $("searchBox").classList.add("open");
  $("searchOpen").setAttribute("aria-expanded", "true");
  $("drinkSearch").focus(); // right away: iPhones only show the keyboard during the tap
}

// Empties the search and makes it a button again
function closeSearch() {
  $("drinkSearch").value = "";
  $("drinkSearch").blur();
  $("searchBox").classList.remove("open");
  $("searchOpen").setAttribute("aria-expanded", "false");
  renderSearch();
}

$("searchOpen").addEventListener("click", openSearch);
// The X: deletes what you typed and you can type on; when it's empty, closes
$("searchClear").addEventListener("pointerdown", (event) => event.preventDefault()); // keeps the keyboard open
$("searchClear").addEventListener("click", (event) => {
  if (!$("drinkSearch").value) {
    closeSearch();
    if (byKeyboard(event)) $("searchOpen").focus();
    return;
  }
  $("drinkSearch").value = "";
  renderSearch();
  $("drinkSearch").focus();
});
$("drinkSearch").addEventListener("input", () => {
  renderSearch();
  if (searchText()) $("app").scrollTop = 0;
});
$("drinkSearch").addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.target.blur(); // puts the phone's keyboard away
  if (event.key === "Escape") closeSearch();
});
$("drinkSearch").addEventListener("blur", () => {
  if (!$("drinkSearch").value) closeSearch();
});

// The keyboard covers the bottom of the screen: lift the search above it.
// The page itself doesn't get smaller, only the visible part (visualViewport).
if (window.visualViewport) {
  const view = window.visualViewport;
  let full = { width: view.width, height: view.height }; // without a keyboard
  const lift = () => {
    if (view.width !== full.width || view.height > full.height) full = { width: view.width, height: view.height };
    const covered = full.height - view.height - view.offsetTop;
    const typing = document.activeElement === $("drinkSearch") && covered > 80;
    $("searchDock").classList.toggle("typing", typing);
    $("searchDock").style.setProperty("--keyboard", typing ? `${Math.round(covered)}px` : "0px");
  };
  view.addEventListener("resize", lift);
  view.addEventListener("scroll", lift);
  $("drinkSearch").addEventListener("blur", lift);
}

// ---------- Measures ----------
// The recipes mix ml and oz; you see the one you chose (Profile → Measures).
// Bartender's rounding: 1 oz = 30 ml. Or in parts (the switch above the
// ingredients): 90, 60 and 30 ml are 3, 2 and 1 parts, for any size of glass.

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

const isPoured = (item) => (item.unit === "ml" || item.unit === "oz") && item.amount > 0;
const inMl = (item) => item.amount * (item.unit === "oz" ? 30 : 1);

// How many ml one part is: the smallest pour that keeps the numbers simple
// (whole, halves, thirds or quarters). Splashes under 10 ml don't set it.
function partSize(drink) {
  const pours = [...new Set(drink.ingredients.filter(isPoured).map(inMl))].sort((a, b) => a - b);
  const sizes = pours.filter((ml) => ml >= 10);
  if (!sizes.length) return pours[0];
  const isSimple = (value) => FRACTIONS.some(([part]) => Math.abs(value - Math.floor(value) - part) < 0.02);
  return sizes.flatMap((ml) => [ml, ml / 2]).find((size) => pours.every((ml) => isSimple(ml / size) && ml / size <= 12)) || sizes[0];
}

function partsText(item, size) {
  const number = (ml) => {
    const value = ml / size;
    const simple = FRACTIONS.some(([part]) => Math.abs(value - Math.floor(value) - part) < 0.02);
    return simple ? fraction(value) : String(Math.round(value * 10) / 10 || Math.round(value * 100) / 100);
  };
  const last = item.max ? inMl({ ...item, amount: item.max }) : inMl(item);
  return `${number(inMl(item))}${item.max ? `–${number(last)}` : ""} ${last / size > 1.01 ? "parts" : "part"}`;
}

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

function strengthText(abv) {
  if (abv == null) return null;
  return abv === 0 ? "alcohol-free" : abv < 1 ? "under 1% alcohol" : `about ${abv}% alcohol`;
}

// ml | Parts (or oz | Parts)
function measureSwitch() {
  const option = (text, parts) => {
    const button = el("button", { type: "button", textContent: text, onclick: (event) => {
      setPreferences({ parts }); // app.js; draws the ingredients again
      if (byKeyboard(event)) $("drinkContent").querySelector('.segmented [aria-pressed="true"]')?.focus({ preventScroll: true });
    } });
    button.setAttribute("aria-pressed", String(showParts === parts));
    return button;
  };
  const group = el("div", { className: "segmented" }, option(measureUnit, false), option("Parts", true));
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Measures");
  return group;
}

function ingredientRow(item, size) {
  const notes = [item.note, item.or && `or ${item.or.join(", ")}`].filter(Boolean).join(" · ");
  const alcohol = item.abv
    ? el("span", { className: "muted small ingredient-abv" }, `${Math.round(item.abv * 10) / 10}%`, el("span", { className: "sr-only", textContent: " alcohol" }))
    : null;
  return el(
    "li",
    { className: "ingredient" },
    el("span", { className: "ingredient-name" }, el("span", {}, item.name, alcohol && " ", alcohol), notes ? el("span", { className: "muted small", textContent: notes }) : null),
    el("span", { className: "ingredient-amount", textContent: size && isPoured(item) ? partsText(item, size) : measure(item) }),
  );
}

function renderDrink() {
  const drink = openDrink;
  if (!drink) return;
  const facts = [liquorById(drink.liquor).name, GLASS_NAMES[drink.glass] || drink.glass, strengthText(drink.abv)].filter(Boolean).join(" · ");
  // Parts only say something when there's more than one thing to pour
  const hasParts = drink.ingredients.filter(isPoured).length > 1;
  const size = hasParts && showParts ? partSize(drink) : null;
  $("drinkContent").replaceChildren(
    ...[
      el("div", { className: "hero" }, photo(drink, { alt: drink.name, eager: true })),
      el("h1", { className: "drink-name", id: "drinkName", textContent: drink.name }),
      el("p", { className: "muted drink-facts", textContent: facts }),
      el("div", { className: "section-row" }, el("h2", { className: "section-title", textContent: "Ingredients" }), hasParts && measureSwitch()),
      el("ul", { className: "card ingredients" }, ...drink.ingredients.map((item) => ingredientRow(item, size))),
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

const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
let closing = null; // the card's way down, while it's going

function placeDrink(y) {
  const dialog = $("drinkDialog");
  dialog.style.transform = y ? `translateY(${y}px)` : "";
  // The page behind gets brighter the further down the card is
  dialog.style.setProperty("--shade", String(Math.max(0, 1 - y / innerHeight)));
}

function showDrink(drink) {
  const dialog = $("drinkDialog");
  closing?.cancel();
  closing = null;
  openDrink = drink;
  renderDrink();
  placeDrink(0);
  if (!dialog.open) openSheet(dialog);
  dialog.scrollTop = 0;
}

// Snaps down, from wherever the card is (your finger may have pulled it)
function hideDrink() {
  const dialog = $("drinkDialog");
  openDrink = null;
  if (!dialog.open || closing) return;
  if (lessMotion.matches) {
    dialog.close();
    placeDrink(0);
    return;
  }
  const from = getComputedStyle(dialog).transform;
  dialog.style.setProperty("--shade", "0");
  const animation = dialog.animate([{ transform: from }, { transform: `translateY(${innerHeight - dialog.offsetTop}px)` }], {
    duration: 260,
    easing: "cubic-bezier(0.4, 0, 0.9, 0.6)",
    fill: "forwards",
  });
  closing = animation;
  animation.onfinish = () => {
    closing = null;
    dialog.close();
    animation.cancel();
    placeDrink(0);
  };
}

$("drinkClose").addEventListener("click", () => goBack());
// Escape, or Android's back gesture: leave the drink's address too
$("drinkDialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  goBack();
});

// Pull the card down to close it: at the top of the card it follows your finger.
// Far enough or a quick flick closes it, otherwise it springs back.
{
  const dialog = $("drinkDialog");
  const CLOSE_AT = 110; // px
  const FLICK = 0.6; // px per ms
  let start = null; // where the finger went down
  let last = null; // the latest moves, for the speed
  let pulled = 0;

  dialog.addEventListener("touchstart", (event) => {
    start = event.touches.length === 1 && !closing && dialog.scrollTop <= 0 ? event.touches[0] : null;
    if (event.touches.length > 1 && pulled) springBack();
    last = null;
    pulled = 0;
  }, { passive: true });

  dialog.addEventListener("touchmove", (event) => {
    if (!start) return;
    const touch = event.touches[0];
    const down = touch.clientY - start.clientY;
    if (!pulled && (down <= 0 || Math.abs(touch.clientX - start.clientX) > down || !event.cancelable)) {
      // Reading on or a sideways move: not a pull
      if (Math.abs(down) > 6 || !event.cancelable) start = null;
      return;
    }
    event.preventDefault(); // the card moves, not its contents
    pulled = Math.max(down, 0.1);
    last = [...(last || []).filter((move) => event.timeStamp - move.time < 100), { y: touch.clientY, time: event.timeStamp }];
    dialog.classList.add("pulling");
    placeDrink(pulled);
  }, { passive: false });

  function springBack() {
    dialog.classList.remove("pulling");
    if (!lessMotion.matches) {
      dialog.animate([{ transform: `translateY(${pulled}px)` }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" });
    }
    placeDrink(0);
  }

  dialog.addEventListener("touchend", (event) => {
    if (start && pulled) {
      const first = last[0];
      const time = event.timeStamp - first.time;
      const speed = time > 0 ? (event.changedTouches[0].clientY - first.y) / time : 0;
      if (pulled > CLOSE_AT || (speed > FLICK && pulled > 20)) {
        dialog.classList.remove("pulling");
        goBack(); // → hideDrink
      } else springBack();
    }
    start = null;
    pulled = 0;
  });

  dialog.addEventListener("touchcancel", () => {
    if (pulled) springBack();
    start = null;
    pulled = 0;
  });
}

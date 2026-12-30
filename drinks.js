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
const HEART = "M12 20.5C6.5 16.4 3 13.1 3 9a4.8 4.8 0 0 1 9-2.3A4.8 4.8 0 0 1 21 9c0 4.1-3.5 7.4-9 11.5z";
const CHEVRON = "M9 6l6 6-6 6";

const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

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

// Your favourites have a page like a liquor's. Which they are: app.js (settings)
const FAVOURITES = { id: "favourites", name: "Favourites" };

const SHELF_SIZE = 12;
const MAX_RESULTS = 100;

let drinks = null; // null = not loaded yet
let imageBase = "";
let openDrink = null; // the drink in the sheet

const drinkById = (id) => drinks?.find((drink) => drink.id === id) || ownDrinks.find((drink) => drink.id === id); // own-drinks.js
const liquorById = (id) => (id === FAVOURITES.id ? FAVOURITES : LIQUORS.find((liquor) => liquor.id === id));
const isFavourite = (drink) => favourites.includes(drink.id);
const drinksOf = (liquorId) =>
  liquorId === FAVOURITES.id ? sortedFavourites() : drinks.filter((drink) => drink.liquor === liquorId);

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

const imageUrl = (drink) => (/^(\.\/|data:image\/)/.test(drink.image) ? drink.image : imageBase + drink.image.split("/").map(encodeURIComponent).join("/"));

// The picture in its frame; a glass when it doesn't load
function photo(drink, { alt = "", eager = false } = {}) {
  const frame = el("span", { className: "photo" });
  const image = el("img", { alt, decoding: eager ? "sync" : "async", loading: eager ? "eager" : "lazy", src: imageUrl(drink) });
  image.addEventListener("error", () => image.replaceWith(icon(GLASS)), { once: true });
  frame.append(image);
  return frame;
}

const mainIngredients = (drink) => [...new Set(drink.ingredients.map((item) => item.name))].slice(0, 3).join(", ");

// A card or row that opens its drink. Favourites have a small heart on the picture
function drinkButton(drink, className, ...children) {
  const picture = photo(drink);
  picture.append(el("span", { className: "heart-mark" }, icon(HEART), el("span", { className: "sr-only", textContent: "Favourite" })));
  const button = el(
    "button",
    {
      type: "button",
      className,
      onclick: () => {
        growFrom = picture;
        go(`#drink/${drink.id}`);
      },
    },
    picture,
    ...children,
  );
  button.dataset.drink = drink.id;
  button.classList.toggle("favourite", isFavourite(drink));
  return button;
}

const card = (drink) =>
  drinkButton(
    drink,
    "drink-card",
    el("span", { className: "drink-card-name", textContent: drink.name }),
    el("span", { className: "muted small drink-card-text", textContent: mainIngredients(drink) }),
  );

const row = (drink) =>
  drinkButton(
    drink,
    "drink-row",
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
      // The well-known ones first; all of them are on the liquor's page
      const list = drinksOf(liquor.id);
      return shelf(liquor, [...list.filter((drink) => drink.known), ...list.filter((drink) => !drink.known)]);
    }),
  );
  renderFavourites();
}

const shelf = (liquor, list) =>
  el(
    "section",
    { className: "shelf" },
    el(
      "div",
      { className: "shelf-head" },
      el("h2", { textContent: liquor.name }),
      el("button", {
        type: "button",
        className: "link-button",
        ariaLabel: `See all ${countText(list.length)}: ${liquor.name}`,
        textContent: `See All ${list.length}`,
        onclick: () => go(`#liquor/${liquor.id}`),
      }),
    ),
    el("div", { className: "shelf-row" }, ...list.slice(0, SHELF_SIZE).map(card)),
  );

// ---------- Favourites ----------

// How they can be sorted. Your choice is remembered (app.js: favouriteSort) and
// counts for the shelf too
const byName = (a, b) => a.name.localeCompare(b.name, "en");
const liquorIndex = (drink) => LIQUORS.findIndex((liquor) => liquor.id === drink.liquor);
const SORTS = {
  custom: { name: "My order", compare: (a, b) => favouriteOrder.indexOf(a.id) - favouriteOrder.indexOf(b.id) }, // new ones (-1) come first
  newest: { name: "Newest first", compare: () => 0 }, // as they're kept
  liquor: { name: "Main liquor", compare: (a, b) => liquorIndex(a) - liquorIndex(b) || byName(a, b) },
  name: { name: "Name", compare: byName },
  strength: { name: "Strongest first", compare: (a, b) => (b.abv || 0) - (a.abv || 0) || byName(a, b) },
};

const sortedFavourites = () => favourites.map(drinkById).filter(Boolean).sort(SORTS[favouriteSort].compare);

$("favouriteSort").replaceChildren(...Object.entries(SORTS).map(([value, { name }]) => el("option", { value, textContent: name })));

$("favouriteSort").addEventListener("change", (event) => {
  const sort = event.target.value;
  const first = sort === "custom" && !favouriteOrder.length;
  // Your own order starts as what you see now
  setPreferences({ favouriteSort: sort, ...(first && { favouriteOrder: sortedFavourites().map((drink) => drink.id) }) });
  if (first) openOrder();
});

$("editOrder").addEventListener("click", () => openOrder());

function openOrder() {
  $("orderList").replaceChildren(...sortedFavourites().map(orderRow));
  openSheet($("orderDialog"));
  $("orderDialog").scrollTop = 0;
}

function orderRow(drink) {
  const handle = el("button", { type: "button", className: "order-handle", ariaLabel: `Move ${drink.name}. Use the up and down arrow keys` }, icon("M5 8.5h14M5 15.5h14"));
  const item = el(
    "li",
    { className: "order-row" },
    photo(drink),
    el(
      "span",
      { className: "drink-row-text" },
      el("span", { className: "drink-card-name", textContent: drink.name }),
      el("span", { className: "muted small", textContent: liquorById(drink.liquor).name }),
    ),
    handle,
  );
  item.dataset.id = drink.id;
  handle.addEventListener("pointerdown", (event) => dragOrder(event, item, handle));
  handle.addEventListener("keydown", (event) => {
    const other = event.key === "ArrowUp" ? item.previousElementSibling : event.key === "ArrowDown" ? item.nextElementSibling : null;
    if (!other) return;
    event.preventDefault();
    passOrder(item, other);
    saveOrder();
    item.scrollIntoView({ block: "nearest" });
    $("orderStatus").textContent = `${drink.name}: ${[...$("orderList").children].indexOf(item) + 1} of ${$("orderList").children.length}`;
  });
  return item;
}

const saveOrder = () => setPreferences({ favouriteOrder: [...$("orderList").children].map((item) => item.dataset.id) });

// item trades places with its neighbour. The neighbour is what moves in the
// page: moving the dragged one would let go of the finger
function passOrder(item, other) {
  const up = other === item.previousElementSibling;
  if (up) item.after(other);
  else item.before(other);
  if (!lessMotion.matches) {
    other.animate([{ transform: `translateY(${up ? "-" : ""}${item.offsetHeight}px)` }, { transform: "none" }], { duration: 160, easing: "ease-out" });
  }
}

function dragOrder(event, item, handle) {
  if (event.button !== 0) return;
  event.preventDefault();
  handle.focus({ preventScroll: true });
  handle.setPointerCapture(event.pointerId);
  const list = $("orderList");
  const sheet = $("orderDialog");
  const held = event.clientY - item.getBoundingClientRect().top; // where on the row the finger is
  let y = event.clientY;
  let frame = null;
  item.classList.add("dragging");

  const place = () => {
    const away = () => y - held - (list.getBoundingClientRect().top + item.offsetTop); // from its own place
    for (let next; (next = item.nextElementSibling) && away() > next.offsetHeight / 2; ) passOrder(item, next);
    for (let previous; (previous = item.previousElementSibling) && away() < -previous.offsetHeight / 2; ) passOrder(item, previous);
    item.style.transform = `translateY(${away()}px)`;
  };
  // Near the edge of the sheet the list scrolls along
  const follow = () => {
    const box = sheet.getBoundingClientRect();
    const EDGE = 70;
    const over = y < box.top + EDGE ? y - box.top - EDGE : y > box.bottom - EDGE ? y - box.bottom + EDGE : 0;
    if (over) sheet.scrollTop += Math.max(-12, Math.min(12, over / 5));
    place();
    frame = requestAnimationFrame(follow);
  };
  frame = requestAnimationFrame(follow);

  const move = (moved) => (y = moved.clientY);
  const drop = () => {
    cancelAnimationFrame(frame);
    place();
    const from = item.style.transform;
    item.style.transform = "";
    item.classList.remove("dragging");
    if (!lessMotion.matches) item.animate([{ transform: from }, { transform: "none" }], { duration: 160, easing: "ease-out" });
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("lostpointercapture", drop);
    saveOrder();
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("lostpointercapture", drop); // let go, or the phone took over
}

// After every change: the shelf at the top, the hearts and the open drink's button
function renderFavourites() {
  if (!drinks) return;
  // The shelf appears or goes above what you're looking at: that stays in place
  const before = $("shelves").getBoundingClientRect().top;
  const list = drinksOf(FAVOURITES.id);
  $("favourites").replaceChildren(...(list.length ? [shelf(FAVOURITES, list)] : []));
  if ($("app").scrollTop > 0) $("app").scrollTop += $("shelves").getBoundingClientRect().top - before;

  document.querySelectorAll("[data-drink]").forEach((button) => button.classList.toggle("favourite", favourites.includes(button.dataset.drink)));
  if (openDrink) $("drinkFavourite").setAttribute("aria-pressed", String(isFavourite(openDrink)));

  // A liquor's page puts them first the next time you open it; now it would jump
  delete $("liquorGrid").dataset.liquor;
  if (currentPage === `liquor/${FAVOURITES.id}`) renderLiquor(FAVOURITES.id);
}

// Sits on the open drink's picture (renderDrink)
const favouriteButton = $("drinkFavourite");
favouriteButton.addEventListener("click", () => {
  if (!openDrink) return;
  const { id } = openDrink;
  setPreferences({ favourites: favourites.includes(id) ? favourites.filter((other) => other !== id) : [id, ...favourites] }); // app.js
});

// ---------- One liquor ----------

function renderLiquor(id) {
  const liquor = liquorById(id);
  const list = drinksOf(id);
  $("liquorTitle").textContent = liquor.name;
  $("liquorCount").textContent = countText(list.length);
  $("noFavourites").hidden = list.length > 0;
  $("sortTools").hidden = liquor !== FAVOURITES || list.length < 2;
  $("favouriteSort").value = favouriteSort;
  $("editOrder").hidden = favouriteSort !== "custom";
  if ($("liquorGrid").dataset.liquor === id) return; // still there from before
  $("liquorGrid").dataset.liquor = id;
  if (liquor === FAVOURITES) {
    // By liquor: each one under its name
    const isFirst = (drink, index) => favouriteSort === "liquor" && list[index - 1]?.liquor !== drink.liquor;
    $("liquorGrid").replaceChildren(
      ...list.flatMap((drink, index) => [isFirst(drink, index) && el("h2", { className: "grid-title", textContent: liquorById(drink.liquor).name }), card(drink)]).filter(Boolean),
    );
    return;
  }
  // Your favourites first, then A to Z
  $("liquorGrid").replaceChildren(...[...list.filter(isFavourite), ...list.filter((drink) => !isFavourite(drink))].map(card));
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
  return [...ownDrinks, ...drinks]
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
  // Tapped: what is it? A Google search, in the browser (app.js: outside links)
  const link = {
    className: "ingredient",
    href: `https://www.google.com/search?q=${encodeURIComponent(item.name)}`,
    target: "_blank",
    rel: "noopener noreferrer",
  };
  return el(
    "li",
    {},
    el(
      "a",
      link,
      el("span", { className: "ingredient-name" }, el("span", {}, item.name, alcohol && " ", alcohol), notes ? el("span", { className: "muted small", textContent: notes }) : null),
    el("span", { className: "ingredient-amount", textContent: size && isPoured(item) ? partsText(item, size) : measure(item) }),
      icon("M8 16L17 7M9.5 7H17v7.5"),
      el("span", { className: "sr-only", textContent: "Search on Google" }),
    ),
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
      el("div", { className: "hero" }, photo(drink, { alt: drink.name, eager: true }), favouriteButton),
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
      drink.own && ownTools(drink), // own-drinks.js
      !drink.own && el(
        "p",
        { className: "muted small credit" },
        drink.credit ? `Picture: ${drink.credit}` : "Picture: unknown source",
        drink.source && el("a", { href: drink.source, target: "_blank", rel: "noopener", textContent: "Open the original recipe" }),
      ),
    ].filter(Boolean),
  );
}

let closing = null; // the card's way down, while it's going
let growing = null; // and its way up
let growFrom = null; // the picture you tapped

function placeDrink(y) {
  const dialog = $("drinkDialog");
  dialog.style.transform = y ? `translateY(${y}px)` : "";
  // The page behind gets brighter the further down the card is
  dialog.style.setProperty("--shade", String(Math.max(0, 1 - y / innerHeight)));
}

function showDrink(drink) {
  const dialog = $("drinkDialog");
  const picture = growFrom?.isConnected && !lessMotion.matches ? growFrom : null;
  const from = picture?.getBoundingClientRect();
  growFrom = null;
  stopGrowing();
  closing?.cancel();
  closing = null;
  openDrink = drink;
  renderDrink();
  $("drinkFavourite").setAttribute("aria-pressed", String(isFavourite(drink)));
  placeDrink(0);
  dialog.classList.toggle("grows", Boolean(from?.width)); // instead of coming up from the bottom
  const wasOpen = dialog.open;
  if (!wasOpen) openSheet(dialog);
  dialog.scrollTop = 0;
  if (from?.width && !wasOpen) growDrink(picture, from);
}

// The picture you tapped lifts off the page and grows into the card's picture;
// the rest of the card unfolds below it, and the buttons fade in at the end.
// picture: the one you tapped, from: where it is
function growDrink(picture, from) {
  const dialog = $("drinkDialog");
  const to = dialog.getBoundingClientRect();
  const hero = dialog.querySelector(".hero").getBoundingClientRect();
  // So small that the big picture just covers the tapped one. What sticks out
  // is cut off evenly, like in the small picture
  const scale = Math.max(from.width / hero.width, from.height / hero.height);
  const width = from.width / scale;
  const height = from.height / scale;
  const left = (hero.width - width) / 2;
  const top = (hero.height - height) / 2;
  const corner = parseFloat(getComputedStyle(dialog).borderTopLeftRadius);
  const small = parseFloat(getComputedStyle(picture).borderTopLeftRadius);
  const time = 400;

  growing = dialog.animate(
    [
      {
        transformOrigin: "0 0",
        transform: `translate(${from.left - to.left - left * scale}px, ${from.top - to.top - top * scale}px) scale(${scale})`,
        clipPath: `inset(${top}px ${to.width - left - width}px ${to.height - top - height}px ${left}px round ${small / scale}px)`,
      },
      { transformOrigin: "0 0", transform: "translate(0px, 0px) scale(1)", clipPath: `inset(0px 0px 0px 0px round ${corner}px)` },
    ],
    { duration: time, easing: "cubic-bezier(0.4, 0, 0.1, 1)" }, // starts and lands softly
  );
  [dialog.querySelector(".drink-close"), favouriteButton].forEach((item) =>
    item.animate([{ opacity: 0 }, { opacity: 1 }], { duration: time * 0.4, delay: time * 0.5, fill: "backwards" }),
  );
  // It's the same picture that moves, so it's gone from its place meanwhile
  picture.style.visibility = "hidden";
  growing.onfinish = growing.oncancel = () => {
    picture.style.visibility = "";
    growing = null;
  };
}

function stopGrowing() {
  growing?.cancel();
}

// Snaps down, from wherever the card is. speed: your finger's, in px per ms, so
// a pulled card goes on without a pause
function hideDrink({ speed = 0, pulled = false } = {}) {
  const dialog = $("drinkDialog");
  openDrink = null;
  if (!dialog.open || closing) return;
  if (lessMotion.matches) {
    dialog.close();
    placeDrink(0);
    return;
  }
  stopGrowing();
  const from = getComputedStyle(dialog).transform;
  const way = innerHeight - dialog.getBoundingClientRect().top;
  dialog.style.setProperty("--shade", "0");
  const animation = dialog.animate([{ transform: from }, { transform: `translateY(${innerHeight - dialog.offsetTop}px)` }], {
    duration: pulled ? Math.min(150, Math.max(80, way / Math.max(speed, 0.1))) : 200,
    easing: pulled ? "linear" : "cubic-bezier(0.4, 0, 0.9, 0.6)",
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

// Down first: the browser takes a moment to go back
function closeDrink(how) {
  goBack();
  hideDrink(how);
}

$("drinkClose").addEventListener("click", () => closeDrink());
// Escape, or Android's back gesture: leave the drink's address too
$("drinkDialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  closeDrink();
});

// Pull the card down to close it, from the top of the card. It resists at first
// and springs back; pulled far enough it gives way and follows your finger, and
// closes when you let go. A quick, firm flick closes it too.
{
  const dialog = $("drinkDialog");
  const CLOSE_AT = 150; // px your finger moves
  const RESISTANCE = 0.45; // until then the card moves less than half as far
  const FLICK = 0.9; // px per ms
  const FLICK_AT = 60; // px
  let start = null; // where the finger went down
  let last = null; // the latest moves, for the speed
  let pulled = 0; // by your finger
  const shown = () => (pulled < CLOSE_AT ? pulled * RESISTANCE : pulled - CLOSE_AT * (1 - RESISTANCE));

  dialog.addEventListener("touchstart", (event) => {
    start = event.touches.length === 1 && !closing && dialog.scrollTop <= 0 ? event.touches[0] : null;
    if (event.touches.length > 1 && pulled) springBack();
    last = start ? [{ y: start.clientY, time: event.timeStamp }] : null;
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
    stopGrowing();
    event.preventDefault(); // the card moves, not its contents
    pulled = Math.max(down, 0.1);
    last = [...last.filter((move) => event.timeStamp - move.time < 100), { y: touch.clientY, time: event.timeStamp }];
    dialog.classList.add("pulling");
    placeDrink(shown());
  }, { passive: false });

  function springBack() {
    dialog.classList.remove("pulling");
    if (!lessMotion.matches) {
      dialog.animate([{ transform: `translateY(${shown()}px)` }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" });
    }
    placeDrink(0);
  }

  dialog.addEventListener("touchend", (event) => {
    if (start && pulled) {
      const first = last[0];
      const time = event.timeStamp - first.time;
      const speed = time > 0 ? (event.changedTouches[0].clientY - first.y) / time : 0;
      if (pulled > CLOSE_AT || (speed > FLICK && pulled > FLICK_AT)) {
        dialog.classList.remove("pulling");
        closeDrink({ speed, pulled: true });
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

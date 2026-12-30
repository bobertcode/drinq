// drinq: your own drinks (the My Drinks page). Making one goes step by step: name,
// ingredients, how to make it, picture. Kept on this device and in the account
// (drinq.own_drinks), so they work offline and follow you to other devices.
// The page and sheet of a drink are drinks.js's; $, el and icon too.

const PLUS = "M12 5v14M5 12h14";
const OWN = "own-"; // their ids start with this: own-<uuid>

let ownDrinks = []; // ready to show, the newest first
let ownRows = new Map(); // as they're kept: { id, owner, drink, photo, updated, unsaved, deleted }
let ownFailed = false; // the last try to reach the account

// ---------- On this device ----------
// IndexedDB: photos are too big for localStorage, which traq and jim share

let ownDatabase = null;
function openOwnDatabase() {
  ownDatabase ||= new Promise((resolve, reject) => {
    const request = indexedDB.open("drinq", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("ownDrinks", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  ownDatabase.catch(() => (ownDatabase = null)); // the next time again
  return ownDatabase;
}

async function onDevice(mode, action) {
  const database = await openOwnDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("ownDrinks", mode);
    const request = action(transaction.objectStore("ownDrinks"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

// true when this device has it
async function keepRow(row) {
  ownRows.set(row.id, row);
  try {
    await onDevice("readwrite", (rows) => rows.put(row));
    return true;
  } catch (error) {
    console.error("Could not keep the drink on this device:", error);
    return false;
  }
}

async function dropRow(id) {
  ownRows.delete(id);
  await onDevice("readwrite", (rows) => rows.delete(id)).catch((error) => console.error(error));
}

let ownRequest = null; // { owner, done }: loaded once per account
function loadOwnDrinks() {
  const owner = user.id; // app.js
  if (ownRequest?.owner !== owner) {
    ownRows = new Map();
    ownDrinks = [];
    const done = onDevice("readonly", (rows) => rows.getAll())
      .catch((error) => (console.error(error), []))
      .then((rows) => {
        if (user?.id !== owner) return;
        rows.filter((row) => row.owner === owner).forEach((row) => ownRows.set(row.id, row));
        refreshOwnDrinks();
      });
    ownRequest = { owner, done };
  }
  return ownRequest.done;
}

// ---------- In the account ----------
// One at a time: first what changed here, then what changed on other devices.
// Photos are big, so only the drinks that changed are fetched.

let ownSync = Promise.resolve();
function syncOwnDrinks() {
  ownSync = ownSync
    .then(syncNow)
    .then(() => (ownFailed = false))
    .catch((error) => {
      ownFailed = true; // offline, or supabase/schema.sql hasn't been run again
      if (!notSetUp(error)) console.error(error); // app.js
    })
    .then(() => renderMine());
  return ownSync;
}

async function syncNow() {
  if (!user || !sb) return;
  const owner = user.id;
  await loadOwnDrinks();
  const table = () => sb.from("own_drinks");
  const stillHere = () => user?.id === owner;

  for (const row of [...ownRows.values()].filter((item) => item.unsaved)) {
    if (!stillHere()) return;
    if (row.deleted) {
      await withData(table().delete().eq("id", row.id));
      if (stillHere()) await dropRow(row.id);
    } else {
      await withData(table().upsert({ id: row.id, user_id: owner, drink: row.drink, photo: row.photo, updated_at: row.updated }));
      // Changed again meanwhile: that one is saved the next time
      if (stillHere() && ownRows.get(row.id) === row) await keepRow({ ...row, unsaved: false });
    }
  }

  const known = await withData(table().select("id, updated_at").eq("user_id", owner));
  if (!stillHere()) return;
  const mayChange = (id) => !ownRows.get(id)?.unsaved; // what you changed here is newer
  const changed = known.filter(({ id, updated_at }) => mayChange(id) && Date.parse(ownRows.get(id)?.updated) !== Date.parse(updated_at)).map(({ id }) => id);
  let isNew = false;
  for (let at = 0; at < changed.length; at += 10) {
    const rows = await withData(table().select("id, drink, photo, updated_at").in("id", changed.slice(at, at + 10)));
    if (!stillHere()) return;
    for (const { id, drink, photo, updated_at } of rows.filter((row) => mayChange(row.id))) {
      await keepRow({ id, owner, drink, photo, updated: updated_at, unsaved: false });
      isNew = true;
    }
  }
  // Deleted on another device
  for (const id of [...ownRows.keys()].filter((id) => mayChange(id) && !known.some((row) => row.id === id))) {
    await dropRow(id);
    isNew = true;
  }
  if (isNew) refreshOwnDrinks();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && user) syncOwnDrinks();
});

// ---------- Showing them ----------

// Like the ones in data/drinks.json, so everything in drinks.js works with them
const asDrink = (row) => ({
  ...row.drink,
  id: OWN + row.id,
  own: true,
  image: row.photo || drawDrink(row.drink, row.drink.color || row.drink.tint), // draw-drink.js
  searchName: searchable(row.drink.name),
  searchAll: searchable(row.drink.ingredients.map((item) => item.name).join(" | ")),
});

function refreshOwnDrinks() {
  ownDrinks = [...ownRows.values()]
    .filter((row) => !row.deleted)
    .sort((a, b) => b.drink.created.localeCompare(a.drink.created))
    .map(asDrink);
  renderMine();
  renderFavourites();
  renderSearch();
  const shown = openDrink?.own && ownDrinks.find((drink) => drink.id === openDrink.id);
  if (shown) {
    openDrink = shown;
    renderDrink();
  }
}

function renderMine() {
  const waiting = [...ownRows.values()].filter((row) => row.unsaved && !row.deleted).length;
  $("mineCount").textContent = ownDrinks.length ? countText(ownDrinks.length) : "";
  $("mineEmpty").hidden = ownDrinks.length > 0;
  $("mineCount").hidden = !ownDrinks.length;
  $("mineNote").hidden = !ownFailed || !waiting;
  $("mineNote").textContent = `${waiting === 1 ? "1 drink is" : `${waiting} drinks are`} only on this device for now. drinq keeps trying to save to your account.`;
  $("mineGrid").replaceChildren(...ownDrinks.map(card));
}

// Under your own drink, instead of where the recipe is from
function ownTools(drink) {
  return el(
    "div",
    { className: "own-tools" },
    el("button", { type: "button", className: "secondary-button", textContent: "Edit", onclick: () => openEditor(drink) }),
    el("button", { type: "button", className: "secondary-button danger", textContent: "Delete", onclick: () => deleteOwn(drink) }),
  );
}

async function deleteOwn(drink) {
  if (!confirm(`Delete ${drink.name}? This can't be undone.`)) return;
  closeDrink();
  const row = ownRows.get(drink.id.slice(OWN.length));
  // Stays as "deleted" until the account knows
  await keepRow({ ...row, drink: { ...row.drink, ingredients: [] }, photo: null, deleted: true, unsaved: true });
  if (favourites.includes(drink.id) || favouriteOrder.includes(drink.id)) {
    const others = (ids) => ids.filter((id) => id !== drink.id);
    setPreferences({ favourites: others(favourites), favouriteOrder: others(favouriteOrder) }); // app.js
  }
  refreshOwnDrinks();
  showToast(`${drink.name} is deleted.`);
  syncOwnDrinks();
}

// ---------- The ingredients you choose from ----------

const INGREDIENT_GROUPS = [
  ["all", "All"], ["mine", "Yours"], ["spirit", "Spirits"], ["liqueur", "Liqueurs"], ["aperitif", "Aperitifs"], ["wine", "Wine & Bubbles"], ["juice", "Juices"],
  ["mixer", "Mixers"], ["syrup", "Syrups"], ["bitters", "Bitters"], ["fresh", "Fresh"], ["more", "More"],
];

let ingredientList = null; // data/ingredients.json
let ingredientRequest = null;
function loadIngredients() {
  ingredientRequest ||= fetch(`./data/ingredients.json${new URL(document.querySelector('script[src*="own-drinks.js"]').src).search}`)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .then((list) => (ingredientList = list.map((item) => ({ ...item, search: searchable(item.name) }))))
    .catch((error) => {
      ingredientRequest = null; // the next time again
      throw error;
    });
  return ingredientRequest;
}

// The ones you typed yourself, in any of your drinks: next time they're in the list
function typedIngredients() {
  const typed = new Map();
  for (const { name, abv } of [...draft.ingredients, ...ownDrinks.flatMap((drink) => drink.ingredients)]) {
    const search = searchable(name);
    if (!typed.has(search) && !ingredientList.some((item) => item.search === search)) typed.set(search, { name, abv, search, group: "mine", uses: 0 });
  }
  return [...typed.values()];
}
const allIngredients = () => [...typedIngredients(), ...ingredientList];
const knownIngredient = (name) => ingredientList?.find((item) => item.name === name);

// ---------- What it all makes ----------
// The same sums as scripts/build-drinks.mjs

const POURED_ML = { ml: 1, oz: 30, tbsp: 15, tsp: 5, barspoon: 5, splash: 5, dash: 0.8, drop: 0.05, top: 60 };
const DILUTION = { Shake: 25, Stir: 20, Build: 10, Blend: 25, Muddle: 10, Layer: 0 };
const pouredMl = (item) => (item.unit === "top" ? 60 : (item.amount || 0) * (POURED_ML[item.unit] || 0));

function strengthOfDraft({ ingredients, method }) {
  const total = ingredients.reduce((sum, item) => sum + pouredMl(item), 0);
  const alcohol = ingredients.reduce((sum, item) => sum + (pouredMl(item) * (item.abv || 0)) / 100, 0);
  if (!total) return null;
  const value = (alcohol / (total * (1 + (DILUTION[method] || 0) / 100))) * 100;
  return value >= 1 ? Math.round(value) : Math.round(value * 10) / 10;
}

function liquorOfDraft({ name, ingredients }) {
  const spirits = ["vodka", "gin", "rum", "tequila", "mezcal", "whiskey", "brandy", "other"];
  const totals = {};
  for (const item of ingredients) {
    // Typed yourself: by its strength
    const family = knownIngredient(item.name) ? knownIngredient(item.name).family : item.abv >= 35 ? "other" : item.abv >= 15 ? "liqueur" : item.abv ? "wine" : null;
    if (family) totals[family] = (totals[family] || 0) + pouredMl(item);
  }
  const most = (names) => names.filter((name) => totals[name]).sort((a, b) => totals[b] - totals[a])[0];
  const spirit = most(spirits);
  const rest = most(["aperitif", "wine", "liqueur"]);
  if (spirit && (!rest || totals[spirit] >= 22 || totals[spirit] >= totals[rest] / 2)) return spirit;
  if ((/spritz/i.test(name) && rest) || totals.aperitif >= 15) return "aperitif";
  return rest || spirit || "free";
}

const tintOfDraft = ({ ingredients }) => drinkColour(ingredients.map((item) => ({ color: knownIngredient(item.name)?.color, ml: pouredMl(item) })));

const METHODS = [["Shake", "Shaken"], ["Stir", "Stirred"], ["Build", "Built in the glass"], ["Blend", "Blended"], ["Muddle", "Muddled"], ["Layer", "Layered"]];
const OWN_GLASSES = ["Lowball", "Highball", "Coupe", "Cocktail", "Nick and Nora", "Wine", "Champagne", "Hurricane", "Copper mug", "Glass mug", "Shot"];

// When you don't write how to make it yourself
function standardSteps({ method, glass, garnish, ingredients }) {
  const cup = (GLASS_NAMES[glass] || glass).toLowerCase();
  const top = ingredients.filter((item) => item.unit === "top").map((item) => item.name);
  const all = top.length ? "everything else" : "all the ingredients";
  const into = `the ${cup}`;
  const steps = {
    Shake: [`Add ${all} to a shaker with ice and shake until cold.`, `Strain into ${into}.`],
    Stir: [`Add ${all} to a mixing glass with ice and stir until cold.`, `Strain into ${into}.`],
    Build: [`Fill ${into} with ice.`, `Pour in ${all} and stir gently.`],
    Blend: [`Blend ${all} with a scoop of ice until smooth.`, `Pour into ${into}.`],
    Muddle: [`Gently muddle the fresh ingredients in ${into}.`, "Add ice and the rest, and stir."],
    Layer: [`Pour ${all} slowly into ${into} one by one, over the back of a spoon.`],
  }[method];
  return [...steps, top.length && `Top up with ${top.join(" and ")}.`, garnish && `Garnish: ${garnish}.`].filter(Boolean);
}

// ---------- The editor ----------

const STEPS = ["name", "ingredients", "method", "picture"];
const STEP_TITLES = { name: "Your Drink", ingredients: "Ingredients", method: "How to Make It", picture: "Picture" };
const DRAW_COLOURS = ["#f8707f", "#e4002b", "#fa6a1e", "#fbbf24", "#fdf08a", "#a3e635", "#3fbf8f", "#22a7e0", "#8b6fe8", "#e05aa8", "#8a4a22", "#f5ead6", "#e4eef0"];

let draft = null; // the drink you're making
let draftId = null; // null = a new one
let draftBefore = ""; // to see if you changed anything
let step = 0;

async function openEditor(drink = null) {
  const row = drink && ownRows.get(drink.id.slice(OWN.length));
  try {
    await loadIngredients();
  } catch (error) {
    console.error("Could not load the ingredients:", error);
    showToast("Could not load the ingredients. Check your connection.");
    return;
  }
  if ($("editDialog").open) return; // tapped twice
  draftId = row?.id || null;
  draft = row
    ? { ...structuredClone(row.drink), photo: row.photo }
    : { name: "", about: "", ingredients: [], method: "Shake", glass: "Lowball", garnish: "", steps: [], ownSteps: false, color: null, photo: null };
  $("editName").value = draft.name;
  $("editAbout").value = draft.about;
  $("editGarnish").value = draft.garnish;
  $("editMethod").value = draft.method;
  $("editGlass").value = draft.glass;
  $("editSteps").value = draft.ownSteps ? draft.steps.join("\n") : "";
  draftBefore = JSON.stringify(readDraft());
  showStep(0);
  openSheet($("editDialog"));
}

function readDraft() {
  const steps = $("editSteps").value.split("\n").map((line) => line.trim()).filter(Boolean);
  Object.assign(draft, {
    name: $("editName").value.trim(),
    about: $("editAbout").value.trim(),
    garnish: $("editGarnish").value.trim(),
    method: $("editMethod").value,
    glass: $("editGlass").value,
    ownSteps: steps.length > 0,
  });
  draft.steps = steps.length ? steps : standardSteps(draft);
  return draft;
}

// What's still missing in a step, or null
function missing(name) {
  readDraft();
  if (name === "name" && !draft.name) return "Give your drink a name first.";
  if (name === "ingredients" && !draft.ingredients.length) return "Add at least one ingredient.";
  return null;
}

function showStep(index) {
  step = index;
  readDraft();
  const name = STEPS[index];
  STEPS.forEach((item) => ($(`${item}Step`).hidden = item !== name));
  $("editTitle").textContent = STEP_TITLES[name];
  $("editCount").textContent = `Step ${index + 1} of ${STEPS.length}`;
  $("editProgress").style.setProperty("--done", String((index + 1) / STEPS.length));
  $("editError").textContent = "";
  $("editBack").hidden = index === 0;
  const last = index === STEPS.length - 1;
  $("editNext").textContent = last ? "Save Drink" : "Next";
  $("editSave").hidden = !draftId || last; // changing one thing doesn't take all the steps
  $("editDialog").scrollTop = 0;
  if (name === "ingredients") renderDraftIngredients();
  if (name === "method") renderStandardSteps();
  if (name === "picture") renderPicture();
}

$("editBack").addEventListener("click", () => showStep(step - 1));
$("editForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const problem = missing(STEPS[step]);
  $("editError").textContent = problem || "";
  if (problem) return;
  if (step < STEPS.length - 1) showStep(step + 1);
  else saveDraft();
});
$("editSave").addEventListener("click", () => saveDraft());
$("editForm").addEventListener("input", () => ($("editError").textContent = ""));

function closeEditor() {
  if (JSON.stringify(readDraft()) !== draftBefore && !confirm(draftId ? "Close without saving your changes?" : "Close without saving this drink?")) return;
  $("editDialog").close();
}
$("editDialog").addEventListener("cancel", (event) => {
  if (event.target !== $("editDialog")) return; // choosing a photo was cancelled
  event.preventDefault();
  closeEditor();
});

let savingDraft = false;
async function saveDraft() {
  const problem = STEPS.findIndex((name) => missing(name));
  if (problem >= 0) {
    showStep(problem);
    $("editError").textContent = missing(STEPS[problem]);
    return;
  }
  if (savingDraft) return;
  savingDraft = true;
  const { photo, ...drink } = readDraft();
  const now = new Date().toISOString();
  Object.assign(drink, { created: drink.created || now, abv: strengthOfDraft(drink), liquor: liquorOfDraft(drink), tint: tintOfDraft(drink) });
  const isNew = !draftId;
  const kept = await keepRow({ id: draftId || crypto.randomUUID(), owner: user.id, drink, photo, updated: now, unsaved: true });
  savingDraft = false;
  $("editDialog").close();
  refreshOwnDrinks();
  if (isNew) $("app").scrollTop = 0; // it's the first one
  showToast(`${drink.name} is saved.`);
  await syncOwnDrinks();
  if (!kept && ownFailed) showToast("Not saved yet: this device has no room and your account can't be reached. Keep drinq open.");
}

$("createDrink").addEventListener("click", () => openEditor());

// ---------- Step 2: ingredients ----------

function renderDraftIngredients() {
  $("draftIngredients").hidden = !draft.ingredients.length;
  $("draftIngredients").replaceChildren(
    ...draft.ingredients.map((item, index) =>
      el(
        "li",
        {},
        el(
          "button",
          { type: "button", className: "ingredient", onclick: () => openAmount(item, index) },
          el("span", { className: "ingredient-name", textContent: item.name }),
          el("span", { className: "ingredient-amount", textContent: measure(item) }),
          icon(CHEVRON),
        ),
      ),
    ),
  );
  $("addIngredient").querySelector("span").textContent = draft.ingredients.length ? "Add Another Ingredient" : "Add Ingredient";
}

let pickGroup = "all";
let picked = null; // { item, index }: index null = a new one

$("addIngredient").addEventListener("click", () => {
  $("pickSearch").value = "";
  pickGroup = "all";
  showPicker();
  openSheet($("pickDialog"));
  $("pickDialog").scrollTop = 0;
});

function showPicker() {
  picked = null;
  $("pickList").hidden = false;
  $("amountForm").hidden = true;
  $("pickBack").hidden = true;
  $("pickTitle").textContent = "Add Ingredient";
  renderPicker();
}

function renderPicker() {
  const text = $("pickSearch").value.trim();
  const query = searchable(text);
  const list = allIngredients();
  const hasOwn = list.some((item) => item.group === "mine");
  $("pickGroups").replaceChildren(
    ...INGREDIENT_GROUPS.filter(([id]) => id !== "mine" || hasOwn).map(([id, name]) => {
      const button = el("button", {
        type: "button",
        className: "chip",
        textContent: name,
        onclick: () => {
          pickGroup = id;
          const { scrollLeft } = $("pickGroups");
          renderPicker();
          $("pickGroups").scrollLeft = scrollLeft;
          $("pickDialog").scrollTop = 0;
        },
      });
      button.setAttribute("aria-pressed", String(!query && id === pickGroup));
      return button;
    }),
  );
  // Searching looks in all of them; names that start with it come first
  const words = query.split(/\s+/);
  const found = query
    ? list.filter((item) => words.every((word) => item.search.includes(word))).sort((a, b) => Number(b.search.startsWith(query)) - Number(a.search.startsWith(query)))
    : list.filter((item) => pickGroup === "all" || item.group === pickGroup);
  const rowOf = (item, label = item.name) =>
    el(
      "li",
      {},
      el(
        "button",
        { type: "button", className: "ingredient", onclick: () => openAmount({ name: item.name, abv: item.abv, group: item.group, typed: item.typed }) },
        el("span", { className: "ingredient-name", textContent: label }),
        item.abv ? el("span", { className: "muted small", textContent: `${Math.round(item.abv * 10) / 10}%` }) : null,
        icon(item.typed ? PLUS : CHEVRON),
      ),
    );
  const isListed = !query || list.some((item) => item.search === query);
  $("pickRows").replaceChildren(...found.map((item) => rowOf(item)), ...(isListed ? [] : [rowOf({ name: text, typed: true }, `Add “${text}”`)]));
}
$("pickSearch").addEventListener("input", () => {
  renderPicker();
  $("pickDialog").scrollTop = 0;
});
$("pickSearch").addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.target.blur(); // puts the phone's keyboard away
});

// ---------- How much of it ----------

const AMOUNT_UNITS = [
  ["ml", "ml", 5], ["oz", "oz", 0.25], ["top", "top up", 0], ["dash", "dashes", 1], ["splash", "splashes", 1], ["drop", "drops", 1], ["barspoon", "barspoons", 1],
  ["tsp", "teaspoons", 0.5], ["tbsp", "tablespoons", 0.5], ["", "pieces", 1], ["slice", "slices", 1], ["wedge", "wedges", 1], ["leaf", "leaves", 1],
  ["sprig", "sprigs", 1], ["cube", "cubes", 1], ["scoop", "scoops", 1], ["pinch", "pinches", 1], ["g", "grams", 5],
];
const stepOf = (unit) => AMOUNT_UNITS.find(([id]) => id === unit)?.[2] || 1;
const volumeStart = () => (measureUnit === "oz" ? { amount: 1, unit: "oz" } : { amount: 30, unit: "ml" }); // app.js
const START_AMOUNTS = { bitters: { amount: 2, unit: "dash" }, mixer: { amount: null, unit: "top" }, fresh: { amount: 1, unit: "" }, more: { amount: 1, unit: "pinch" } };
// "1.5" and "1,5"
const readAmount = () => Number($("amountInput").value.trim().replace(",", "."));

function openAmount(item, index = null) {
  picked = { item, index };
  const { amount, unit } = index === null ? START_AMOUNTS[item.group] || volumeStart() : item;
  $("pickList").hidden = true;
  $("amountForm").hidden = false;
  $("pickBack").hidden = index !== null;
  $("pickTitle").textContent = item.name;
  $("amountUnit").value = unitBefore = unit;
  $("amountInput").value = amount ?? "";
  $("typedAbv").hidden = !item.typed;
  $("typedAbvInput").value = "";
  $("amountError").textContent = "";
  $("amountDone").textContent = index === null ? "Add" : "Done";
  $("amountRemove").hidden = index === null;
  showAmountUnit();
  if (!$("pickDialog").open) openSheet($("pickDialog"));
  $("pickDialog").scrollTop = 0;
}

function showAmountUnit() {
  $("amountStepper").hidden = $("amountUnit").value === "top"; // no number to it
}

function changeAmount(by) {
  const size = stepOf($("amountUnit").value);
  const value = readAmount() || 0;
  $("amountInput").value = String(Math.max(size, Math.round((value + by * size) * 100) / 100));
}
$("amountLess").addEventListener("click", () => changeAmount(-1));
$("amountMore").addEventListener("click", () => changeAmount(1));

let unitBefore = ""; // to convert from; set by openAmount too
$("amountUnit").addEventListener("change", (event) => {
  const unit = event.target.value;
  const value = readAmount();
  // The same pour in the other measure; any other unit starts at its first step
  if (unitBefore === "ml" && unit === "oz" && value) $("amountInput").value = String(Math.round((value / 30) * 100) / 100);
  else if (unitBefore === "oz" && unit === "ml" && value) $("amountInput").value = String(Math.round(value * 30));
  else if (unit === "ml") $("amountInput").value = "30";
  else if (unit !== "top") $("amountInput").value = "1";
  unitBefore = unit;
  showAmountUnit();
});

$("pickBack").addEventListener("click", showPicker);
$("amountRemove").addEventListener("click", () => {
  draft.ingredients.splice(picked.index, 1);
  $("pickDialog").close();
  renderDraftIngredients();
});
$("amountForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const unit = $("amountUnit").value;
  const amount = unit === "top" ? null : readAmount();
  if (unit !== "top" && !(amount > 0 && amount <= 5000)) {
    $("amountError").textContent = "Fill in how much, like 30 or 1.5.";
    return;
  }
  const { item, index } = picked;
  const typed = $("typedAbvInput").value.trim().replace(",", ".").replace("%", "");
  const abv = item.typed ? Number(typed || 0) : item.abv;
  if (item.typed && !(abv >= 0 && abv <= 96)) {
    $("amountError").textContent = "The alcohol is a number from 0 to 96.";
    return;
  }
  const result = { name: item.name, amount, unit, ...(abv && { abv }) };
  if (index === null) draft.ingredients.push(result);
  else draft.ingredients[index] = result;
  $("editError").textContent = "";
  $("pickDialog").close();
  renderDraftIngredients();
});

$("amountUnit").replaceChildren(...AMOUNT_UNITS.map(([value, textContent]) => el("option", { value, textContent })));

// ---------- Step 3: how to make it ----------

$("editMethod").replaceChildren(...METHODS.map(([value, textContent]) => el("option", { value, textContent })));
$("editGlass").replaceChildren(...OWN_GLASSES.map((value) => el("option", { value, textContent: GLASS_NAMES[value] || value })));

function renderStandardSteps() {
  readDraft();
  $("editSteps").placeholder = standardSteps(draft).join("\n");
}
["editMethod", "editGlass", "editGarnish"].forEach((id) => $(id).addEventListener("input", renderStandardSteps));

// ---------- Step 4: the picture ----------

function renderPicture() {
  const drawing = !draft.photo;
  $("pictureFrame").replaceChildren(photo({ image: draft.photo || drawDrink(draft, draft.color || tintOfDraft(draft)) }, { alt: drawing ? "Drawing of your drink" : "Your photo", eager: true }));
  $("drawIt").hidden = drawing;
  $("drawTools").hidden = !drawing;
  $("drawColours").replaceChildren(
    ...[null, ...DRAW_COLOURS].map((color, index) => {
      const button = el("button", {
        type: "button",
        className: "draw-colour",
        ariaLabel: color ? `Colour ${index}` : "The colour of your ingredients",
        textContent: color ? "" : "Auto",
        onclick: () => {
          draft.color = color;
          const { scrollLeft } = $("drawColours");
          renderPicture();
          $("drawColours").scrollLeft = scrollLeft;
        },
      });
      button.style.setProperty("--swatch", color || tintOfDraft(draft));
      button.setAttribute("aria-pressed", String((draft.color || null) === color));
      return button;
    }),
  );
}

$("drawIt").addEventListener("click", () => {
  draft.photo = null;
  renderPicture();
});

// Small enough to save: at most 1200 px and about 400 kB. Drawing it again also
// leaves out where the photo was taken
const PHOTO_SIZE = 1200;
const PHOTO_LENGTH = 550000; // characters

async function shrinkPhoto(file) {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = document.createElement("canvas");
    for (let size = PHOTO_SIZE, quality = 0.82; ; size *= 0.8, quality = 0.75) {
      const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      const context = canvas.getContext("2d");
      context.fillStyle = "#000"; // behind a see-through picture
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL("image/jpeg", quality);
      if (result.length <= PHOTO_LENGTH || size < 300) return result;
    }
  } finally {
    URL.revokeObjectURL(address);
  }
}

["takePhoto", "choosePhoto"].forEach((id) => {
  const input = $(`${id}Input`);
  $(id).addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const [file] = input.files;
    input.value = ""; // the same photo again counts too
    if (!file) return;
    const target = draft;
    try {
      const result = await shrinkPhoto(file);
      target.photo = result;
      if (draft === target && STEPS[step] === "picture") renderPicture();
    } catch (error) {
      console.error("Could not read the photo:", error);
      showToast("Could not open that photo. Try another one.");
    }
  });
});

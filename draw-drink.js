// drinq: draws a drink, for your own drinks without a photo. In the style of
// pictures/sarti-spritz.svg: the glass you chose, filled with the colour your
// ingredients make together, with ice, bubbles and the garnish.

// ---------- Colour ----------

const isColour = (text) => /^#[0-9a-f]{6}$/i.test(text || "");
const toRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const toHex = (rgb) => `#${rgb.map((value) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, "0")).join("")}`;
const mixColours = (a, b, share) => toHex(toRgb(a).map((value, index) => value * (1 - share) + toRgb(b)[index] * share));

// parts: [{ color, ml }]. Clear ones (white in the list) only thin the rest out
function drinkColour(parts) {
  const poured = parts.filter((part) => isColour(part.color) && part.ml > 0);
  const isClear = ({ color }) => Math.min(...toRgb(color)) > 235;
  const coloured = poured.filter((part) => !isClear(part));
  const sum = (list) => list.reduce((total, part) => total + part.ml, 0);
  if (!coloured.length) return "#e4eef0";
  // Strong, dark ones colour more than their share: a dash of grenadine shows
  const weight = ({ color, ml }) => ml * (1 + (255 - Math.min(...toRgb(color))) / 128);
  const total = coloured.reduce((all, part) => all + weight(part), 0);
  const mixed = [0, 1, 2].map((channel) => coloured.reduce((all, part) => all + toRgb(part.color)[channel] * weight(part), 0) / total);
  const clear = sum(poured) - sum(coloured);
  return mixColours(toHex(mixed), "#f4f4ee", Math.min(0.6, (clear / sum(poured)) * 0.6));
}

// ---------- Glasses ----------
// bowl: the outline from the left rim, round to the right rim. rim and fill: the
// height of the rim and of the drink. ice: [x, y, size, turned]

const GLASS_SHAPES = {
  wine: { bowl: "M236 300H564C580 500 520 632 400 632S220 500 236 300Z", rim: 300, fill: 350, right: 564, stem: 632, ice: [[318, 368, 112, -12], [457, 381, 118, 14], [368, 502, 112, 20], [484, 510, 96, -16]] },
  coupe: { bowl: "M190 340H610C606 480 520 548 400 548S194 480 190 340Z", rim: 340, fill: 374, right: 610, stem: 548, ice: [] },
  martini: { bowl: "M176 320H624L400 580Z", rim: 320, fill: 356, right: 624, stem: 576, ice: [] },
  nick: { bowl: "M262 310H538C548 470 500 560 400 560S252 470 262 310Z", rim: 310, fill: 352, right: 538, stem: 560, ice: [] },
  flute: { bowl: "M322 200H478C492 420 470 620 400 640C330 620 308 420 322 200Z", rim: 200, fill: 262, right: 478, stem: 638, ice: [] },
  highball: { bowl: "M270 220H530L512 840Q511 860 490 860H310Q289 860 288 840Z", rim: 220, fill: 290, right: 530, ice: [[340, 330, 112, -10], [452, 392, 114, 14], [350, 486, 112, 18], [452, 560, 112, -12], [352, 648, 108, 8]] },
  lowball: { bowl: "M212 440H588L564 830Q562 860 532 860H268Q238 860 236 830Z", rim: 440, fill: 530, right: 588, ice: [[322, 560, 138, -10], [474, 580, 142, 13], [396, 720, 130, 30]] },
  shot: { bowl: "M300 520H500L478 836Q476 860 454 860H346Q324 860 322 836Z", rim: 520, fill: 566, right: 500, ice: [] },
  hurricane: { bowl: "M276 200H524C520 330 470 390 494 500C520 620 470 720 400 720S280 620 306 500C330 390 280 330 276 200Z", rim: 200, fill: 268, right: 524, stem: 716, ice: [[346, 318, 104, -12], [446, 380, 106, 14], [364, 480, 104, 20], [440, 580, 104, -12]] },
  mug: { bowl: "M228 400H572V812Q572 860 524 860H276Q228 860 228 812Z", rim: 400, fill: 462, right: 572, handle: true, ice: [] },
};

const GLASS_SHAPE = {
  Lowball: "lowball", Highball: "highball", Cocktail: "martini", Coupe: "coupe", "Nick and Nora": "nick", Wine: "wine", Champagne: "flute", Shot: "shot",
  Hurricane: "hurricane", "Copper mug": "mug", "Glass mug": "mug", Margarita: "coupe", Tiki: "hurricane",
};

// ---------- Garnish ----------

const citrus = (peel, pith, flesh) => (x, y) =>
  `<g transform="translate(${x} ${y})"><circle r="82" fill="${peel}"/><circle r="70" fill="${pith}"/><circle r="62" fill="${flesh}"/><path d="M0-62V62M-54-31L54 31M-54 31L54-31" stroke="${pith}" stroke-width="7"/></g>`;
const leaf = (x, y, turn, size = 1) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size})"><path d="M0 0C-46-34-44-104 0-140C44-104 46-34 0 0Z" fill="#4ea24a"/><path d="M0-8V-122" stroke="#2f7a35" stroke-width="5"/></g>`;
const berry = (color, shine) => (x, y) => `<g transform="translate(${x} ${y})"><path d="M0-34Q14-96 62-116" fill="none" stroke="#6b8f3a" stroke-width="7" stroke-linecap="round"/><circle r="40" fill="${color}"/><circle cx="-13" cy="-13" r="10" fill="${shine}" opacity=".7"/></g>`;

// The first one that's named, in the garnish or else the ingredients
const GARNISHES = [
  [/\bmint\b|\bbasil\b|\bsage\b/, (x, y) => leaf(x - 20, y + 40, -34) + leaf(x - 10, y + 40, 28) + leaf(x - 16, y + 34, -4, 1.15)],
  [/\bgrapefruit\b/, citrus("#ee8a4a", "#fde3d0", "#f4685f")],
  [/\blime\b/, citrus("#65a30d", "#ecfccb", "#a3e635")],
  [/\blemon\b/, citrus("#e5b800", "#fffbe0", "#fde047")],
  [/\borange\b/, citrus("#ea7a0c", "#fff0db", "#fb9f3c")],
  [/\bcherry\b|\bcherries\b/, berry("#b3122e", "#ffc2cc")],
  [/\bolives?\b/, berry("#8a9a3b", "#eef3c4")],
  [/\bberry\b|berries\b|\bstrawberry\b/, berry("#a11d4e", "#ffc2d6")],
];

// ---------- The picture ----------

// drink: { glass, method, garnish, ingredients }, color: what's in the glass
function drawDrink(drink, color) {
  const glass = GLASS_SHAPES[GLASS_SHAPE[drink.glass]] || GLASS_SHAPES.lowball;
  const drinkColor = isColour(color) ? color : "#e8b86b";
  const names = searchable(drink.ingredients.map((item) => item.name).join(" | ")); // drinks.js
  const isCopper = drink.glass === "Copper mug";
  // Shaken or stirred and served without ice in the glasses with a stem
  const ice = drink.glass === "Copper mug" ? [[320, 440, 112, -12], [460, 446, 116, 14]] : glass.ice;
  const hasBubbles = /soda|tonic|cola|beer|prosecco|champagne|sparkling|ting\b/.test(names);
  const garnish = GARNISHES.find(([name]) => name.test(searchable(drink.garnish || ""))) || (!drink.garnish && GARNISHES.find(([name]) => name.test(names)));

  const bubbles = [[286, 470], [300, 540], [430, 590], [408, 430], [372, 600], [450, 500], [460, 570], [350, 690], [430, 740], [384, 800]];
  const end = glass.stem || 860;
  const line = `fill="none" stroke="${isCopper ? "#ffd9bd" : "#fff"}" stroke-opacity=".8" stroke-width="7" stroke-linejoin="round"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" width="800" height="1000"><defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mixColours(drinkColor, "#14101c", 0.72)}"/><stop offset="1" stop-color="${mixColours(drinkColor, "#0c0a10", 0.88)}"/></linearGradient>
<linearGradient id="drink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mixColours(drinkColor, "#ffffff", 0.22)}"/><stop offset="1" stop-color="${mixColours(drinkColor, "#000000", 0.1)}"/></linearGradient>
<clipPath id="bowl"><path d="${glass.bowl}"/></clipPath></defs>
<rect width="800" height="1000" fill="url(#bg)"/>
<ellipse cx="400" cy="880" rx="250" ry="34" fill="#000" opacity=".4"/>
${garnish ? garnish[1](glass.right - 4, glass.rim - 38) : ""}
${glass.handle ? `<path d="M572 480H620Q672 480 672 540V680Q672 740 620 740H572" fill="none" stroke="${isCopper ? "#c9743f" : "#fff"}" stroke-opacity="${isCopper ? 1 : 0.6}" stroke-width="30"/>` : ""}
<g clip-path="url(#bowl)"><rect y="${glass.rim}" width="800" height="700" fill="#fff" opacity=".1"/><rect y="${glass.fill}" width="800" height="700" fill="url(#drink)"/>
<g fill="#fff" fill-opacity=".3" stroke="#fff" stroke-opacity=".55" stroke-width="5" stroke-linejoin="round">${ice
    .map(([x, y, size, turn]) => `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" rx="18" transform="rotate(${turn} ${x} ${y})"/>`)
    .join("")}</g>
${isCopper ? `<rect y="${glass.rim + 58}" width="800" height="700" fill="#c9743f"/><rect x="250" y="${glass.rim + 58}" width="46" height="700" fill="#f2a672" opacity=".6"/>` : ""}
${hasBubbles && !isCopper ? `<g fill="#fff" fill-opacity=".75">${bubbles.filter(([, y]) => y > glass.fill + 30 && y < end - 20).map(([x, y], index) => `<circle cx="${x}" cy="${y}" r="${4 + (index % 3)}"/>`).join("")}</g>` : ""}</g>
<path d="${glass.bowl}" ${line}/>
${glass.stem ? `<path d="M400 ${glass.stem}V866" stroke="#fff" stroke-opacity=".75" stroke-width="13"/><path d="M288 872Q400 842 512 872Q400 892 288 872Z" fill="#fff" fill-opacity=".3" stroke="#fff" stroke-opacity=".8" stroke-width="6" stroke-linejoin="round"/>` : ""}
</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

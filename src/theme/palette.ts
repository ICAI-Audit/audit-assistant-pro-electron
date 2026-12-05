/**
 * Tailwind palette as theme tokens. Every palette class in the app (bg-white, text-slate-700, border-blue-200, ...) reads
 * a CSS variable: in light it is Tailwind's own colour, so light is unchanged; in dark it is the mapping below.
 * Dark values apply on screen only, so printing is always light. `.theme-paper` keeps a document preview light.
 */
import plugin from "tailwindcss/plugin";
import colors from "tailwindcss/colors";

const NEUTRAL = ["slate", "gray", "zinc", "neutral", "stone"] as const;
const HUES = [
  "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan",
  "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose",
] as const;
const FAMILIES = [...NEUTRAL, ...HUES];
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"] as const;

type Role = "bg" | "text" | "line";
type Shade = (typeof SHADES)[number];
/** Shade shown in dark in place of the one written; a shade not listed keeps its own colour. */
type Swap = Partial<Record<Shade, Shade>>;

// Pale surfaces turn deep; solid fills (400 and up) stay, so white text on buttons keeps its contrast.
// Dark ink turns pale; pale text (used on solid fills) stays.
const DARK: Record<"neutral" | "hue", Record<Role, Swap>> = {
  neutral: {
    bg: { "50": "900", "100": "800", "200": "700", "300": "600" },
    text: { "500": "400", "600": "300", "700": "200", "800": "200", "900": "100", "950": "50" },
    line: { "50": "800", "100": "800", "200": "700", "300": "600" },
  },
  hue: {
    bg: { "50": "950", "100": "900", "200": "800", "300": "700" },
    text: { "500": "400", "600": "400", "700": "300", "800": "200", "900": "100", "950": "100" },
    line: { "50": "900", "100": "900", "200": "800", "300": "700" },
  },
};

const ROLES: Role[] = ["bg", "text", "line"];
const PREFIX: Record<Role, string> = { bg: "pb", text: "pt", line: "pl" };

const channels = (hex: string) => {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(" ");
};

const light: Record<string, string> = {};
const dark: Record<string, string> = {};
const palette = colors as unknown as Record<string, Record<string, string>>;

for (const family of FAMILIES) {
  const kind = (NEUTRAL as readonly string[]).includes(family) ? "neutral" : "hue";
  for (const role of ROLES) {
    for (const shade of SHADES) {
      const name = `--${PREFIX[role]}-${family}-${shade}`;
      light[name] = channels(palette[family][shade]);
      dark[name] = channels(palette[family][DARK[kind][role][shade] ?? shade]);
    }
  }
}

// White surfaces become the card colour and black ink becomes the page ink. White text stays white.
Object.assign(light, { "--pb-white": "255 255 255", "--pt-black": "0 0 0" });
Object.assign(dark, { "--pb-white": "18 27 46", "--pt-black": "241 245 249" });

const scale = (role: Role) =>
  Object.fromEntries(
    FAMILIES.map((family) => [
      family,
      Object.fromEntries(SHADES.map((shade) => [shade, `rgb(var(--${PREFIX[role]}-${family}-${shade}) / <alpha-value>)`])),
    ]),
  );

const white = "rgb(var(--pb-white) / <alpha-value>)";

export const paletteTheme = {
  colors: scale("line"),
  backgroundColor: { ...scale("bg"), white },
  gradientColorStops: { ...scale("bg"), white },
  textColor: { ...scale("text"), black: "rgb(var(--pt-black) / <alpha-value>)" },
  borderColor: scale("line"),
};

export const palettePlugin = plugin(({ addBase }) => {
  addBase({
    ":root, .theme-paper": light,
    "@media screen": { ".dark": dark },
  });
});

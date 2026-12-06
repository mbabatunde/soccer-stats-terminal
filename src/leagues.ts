export interface League {
  /** ESPN league slug, e.g. `eng.1`. */
  code: string
  name: string
  short: string
  country: string
  flag: string
  /** Accent color for the league badge. */
  color: `#${string}`
  aliases: string[]
}

export const LEAGUES: League[] = [
  {
    code: "eng.1",
    name: "Premier League",
    short: "EPL",
    country: "England",
    flag: "🏴",
    color: "#a855f7",
    aliases: ["epl", "pl", "premier", "premierleague", "england"],
  },
  {
    code: "esp.1",
    name: "LaLiga",
    short: "LIGA",
    country: "Spain",
    flag: "🇪🇸",
    color: "#ef4444",
    aliases: ["laliga", "liga", "spain", "esp"],
  },
  {
    code: "ger.1",
    name: "Bundesliga",
    short: "BUN",
    country: "Germany",
    flag: "🇩🇪",
    color: "#f43f5e",
    aliases: ["bundesliga", "bl", "germany", "ger"],
  },
  {
    code: "ita.1",
    name: "Serie A",
    short: "SA",
    country: "Italy",
    flag: "🇮🇹",
    color: "#3b82f6",
    aliases: ["seriea", "serie-a", "italy", "ita"],
  },
  {
    code: "fra.1",
    name: "Ligue 1",
    short: "L1",
    country: "France",
    flag: "🇫🇷",
    color: "#84cc16",
    aliases: ["ligue1", "ligue-1", "france", "fra"],
  },
  {
    code: "uefa.champions",
    name: "Champions League",
    short: "UCL",
    country: "Europe",
    flag: "🇪🇺",
    color: "#60a5fa",
    aliases: ["ucl", "cl", "champions", "championsleague"],
  },
  {
    code: "uefa.europa",
    name: "Europa League",
    short: "UEL",
    country: "Europe",
    flag: "🇪🇺",
    color: "#f97316",
    aliases: ["uel", "el", "europa", "europaleague"],
  },
  {
    code: "uefa.europa.conf",
    name: "Conference League",
    short: "UECL",
    country: "Europe",
    flag: "🇪🇺",
    color: "#22c55e",
    aliases: ["uecl", "conference", "conferenceleague"],
  },
  {
    code: "ned.1",
    name: "Eredivisie",
    short: "ERE",
    country: "Netherlands",
    flag: "🇳🇱",
    color: "#fb923c",
    aliases: ["eredivisie", "netherlands", "ned", "dutch"],
  },
  {
    code: "por.1",
    name: "Primeira Liga",
    short: "POR",
    country: "Portugal",
    flag: "🇵🇹",
    color: "#10b981",
    aliases: ["primeira", "liganos", "portugal", "por"],
  },
  {
    code: "eng.2",
    name: "Championship",
    short: "EFL",
    country: "England",
    flag: "🏴",
    color: "#eab308",
    aliases: ["championship", "efl", "eng2"],
  },
  {
    code: "sco.1",
    name: "Scottish Premiership",
    short: "SPFL",
    country: "Scotland",
    flag: "🏴",
    color: "#6366f1",
    aliases: ["spfl", "scotland", "scottish", "sco"],
  },
  {
    code: "bel.1",
    name: "Belgian Pro League",
    short: "BEL",
    country: "Belgium",
    flag: "🇧🇪",
    color: "#facc15",
    aliases: ["belgium", "bel", "jupiler"],
  },
  {
    code: "tur.1",
    name: "Süper Lig",
    short: "TUR",
    country: "Türkiye",
    flag: "🇹🇷",
    color: "#dc2626",
    aliases: ["superlig", "turkey", "tur"],
  },
]

/** The leagues shown when none are asked for: the big five and the UEFA club cups. */
export const DEFAULT_LEAGUES = ["eng.1", "esp.1", "ger.1", "ita.1", "fra.1", "uefa.champions", "uefa.europa", "uefa.europa.conf"]

const UNKNOWN: Omit<League, "code" | "name"> = { short: "?", country: "", flag: "⚽", color: "#94a3b8", aliases: [] }

export function leagueOf(code: string): League {
  return LEAGUES.find((league) => league.code === code) ?? { ...UNKNOWN, code, name: code, short: code.toUpperCase() }
}

/** Resolves a user-typed league name, alias or ESPN code. ESPN codes not in the catalog pass through. */
export function resolveLeague(input: string): string | null {
  const wanted = input.trim().toLowerCase().replace(/[\s_]/g, "")
  if (!wanted) return null
  for (const league of LEAGUES) {
    if (league.code === wanted || league.short.toLowerCase() === wanted || league.aliases.includes(wanted)) {
      return league.code
    }
  }
  return /^[a-z]+\.[a-z0-9.]+$/.test(wanted) ? wanted : null
}

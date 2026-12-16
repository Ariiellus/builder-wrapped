import type { GitHubEvidence, StoryScript, WrappedRequest } from "./types";

const MONTHS = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  es: ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"],
};

function clip(text: string, limit: number): string {
  const line = text.trim().replace(/\s+/g, " ");
  if (line.length <= limit) return line;

  let prefix = "";
  for (const character of line) {
    if (prefix.length + character.length >= limit) break;
    prefix += character;
  }
  return `${prefix.trimEnd()}…`;
}

function count(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

export function buildStoryScript(evidence: GitHubEvidence, req: WrappedRequest): StoryScript {
  const { language } = req;
  const t = (en: string, es: string) => (language === "es" ? es : en);
  const format = new Intl.NumberFormat(t("en-US", "es-ES"));
  const number = (value: number) => format.format(value);
  const year = String(req.year);
  const commits = "commits";
  const partialData = t("Partial GitHub data", "Datos parciales de GitHub");
  const empty = evidence.rateLimited ? t("No repository data", "Sin datos de repositorios") : t("No repositories", "Sin repositorios");
  const isTeam = evidence.users.length > 1;
  const activityOnly = isTeam || req.usernames.length > 1;
  const totalCommits = count(evidence.totalCommits);
  const activeDays = count(evidence.activeDaysEstimate);
  const repos = evidence.repos
    .filter((repo) => !activityOnly || count(repo.commitsInYear) > 0)
    .sort((a, b) => count(b.commitsInYear) - count(a.commitsInYear));
  const containsPrivateActivity = repos.some((repo) => repo.isPrivate);
  const usedNames = new Set<string>();
  const projects = repos.slice(0, 10).map((repo) => {
    const name = repo.name.trim() || t("Repository", "Repositorio");
    let label = clip(name, 23);
    for (let i = 2; usedNames.has(label.toLowerCase()); i++) {
      const suffix = ` (${i})`;
      label = clip(name, 23 - suffix.length) + suffix;
    }
    usedNames.add(label.toLowerCase());
    return {
      label,
      description: clip(repo.description || "", 37) || t("No description available", "Sin descripción disponible"),
      commits: count(repo.commitsInYear),
    };
  });

  const groups: StoryScript["groups"] = [];
  for (let i = 0; i < projects.length; i += 5) {
    const batch = projects.slice(i, i + 5);
    groups.push({
      title: [
        t("Top", "Principales"),
        projects.length <= 5 ? t("repositories", "repositorios") : t(`repositories ${i / 5 + 1}`, `repositorios ${i / 5 + 1}`),
      ],
      projects: batch.map(({ label, description }) => [label, description]),
    });
  }
  if (groups.length === 0) {
    groups.push({
      title: [t("Repository", "Actividad en"), t("activity", "repositorios")],
      projects: [[empty, evidence.rateLimited ? partialData : t("No repositories were found", "No se encontraron repositorios")]],
    });
  }

  const series: GitHubEvidence["monthlyCommits"] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < series.length; i++) {
    series[i] = count(evidence.monthlyCommits[i] ?? 0);
  }
  const monthlyTotal = series.reduce((sum, value) => sum + value, 0);
  const peak = Math.max(...series);
  const peakMonth = MONTHS[language][series.indexOf(peak)];
  const incomplete = evidence.rateLimited || evidence.upstreamIncomplete || Boolean(evidence.coverageNote?.trim());
  const partialMonths = incomplete || monthlyTotal !== totalCommits || evidence.monthlyCommits.length !== 12;
  const ranked = projects.slice(0, 5);
  const rankedTotal = ranked.reduce((sum, repo) => sum + repo.commits, 0);
  const scenes: StoryScript["scenes"] = [
    {
      kind: "months",
      value: monthlyTotal,
      unit: monthlyTotal === 1 ? "commit" : commits,
      series,
      headline: peak > 0
        ? t(`${peakMonth} led the year`, `${peakMonth} lideró el año`)
        : incomplete
          ? t("Commit history is incomplete", "El historial de commits está incompleto")
          : t("No commits recorded", "Sin commits registrados"),
      caption: partialMonths
        ? t("Monthly data may be incomplete", "Los datos mensuales pueden ser parciales")
        : t("Activity from January to December", "Actividad de enero a diciembre"),
      note: peak > 0
        ? t(`${number(peak)} ${peak === 1 ? "commit" : commits} in ${peakMonth}`, `${number(peak)} ${peak === 1 ? "commit" : commits} en ${peakMonth.toLowerCase()}`)
        : incomplete
          ? t("No commits in the data available", "No hubo commits en los datos disponibles")
          : t("0 commits in monthly data", "0 commits en los datos mensuales"),
    },
    {
      kind: "rank",
      value: rankedTotal,
      unit: rankedTotal === 1 ? "commit" : commits,
      headline: t("Commits by repository", "Commits por repositorio"),
      rows: ranked.length ? ranked.map(({ label, commits }) => [label, commits]) : [[empty, 0]],
      suffix: " commits",
    },
    {
      kind: "orbit",
      value: repos.length,
      unit: repos.length === 1 ? t("repository", "repositorio") : t("repositories", "repositorios"),
      headline: activityOnly ? t("With recorded commits", "Con commits registrados") : t("Repositories in the data", "Repositorios en los datos"),
      caption: incomplete ? t("GitHub coverage is partial", "La cobertura de GitHub es parcial") : t("Based on available GitHub data", "Según los datos disponibles de GitHub"),
    },
  ];

  if (isTeam) {
    const activity = new Map<string, number>();
    for (const repo of repos) {
      for (const [login, commits] of Object.entries(repo.commitsByContributor ?? {})) {
        activity.set(login, (activity.get(login) ?? 0) + count(commits));
      }
    }
    const builders = evidence.users
      .map(({ login }) => ({ login, commits: activity.get(login.toLowerCase()) ?? 0 }))
      .sort((a, b) => b.commits - a.commits);
    const rowsPerScene = Math.ceil(builders.length / Math.ceil(builders.length / 5));
    for (let i = 0; i < builders.length; i += rowsPerScene) {
      scenes.push({
        kind: "balance",
        title: [t("Builder", "Comparación"), t("comparison", "de actividad")],
        headline: commits,
        caption: containsPrivateActivity && evidence.privateActivityLogin
          ? t("Commits by author; private commits only for the connected account", "Commits por autor; privados solo de la cuenta conectada")
          : t("Recorded commits by author", "Commits registrados por autor"),
        rows: builders.slice(i, i + rowsPerScene).map(({ login, commits }) => [login, number(commits)]),
        note: incomplete ? t("Coverage is partial", "La cobertura es parcial") : t("GitHub activity", "Actividad en GitHub"),
      });
    }
  }

  scenes.push(
    {
      kind: "burst",
      title: [t("Building", "Creando"), t("through the year", "durante el año")],
      value: number(activeDays),
      unit: activeDays === 1 ? t("active day", "día de actividad") : t("active days", "días de actividad"),
      caption: t("Estimated from GitHub activity", "Estimación según la actividad en GitHub"),
      note: t("An activity estimate", "Una estimación de actividad"),
    },
    {
      kind: "summary",
      title: [t("The year", "El año"), t("in review", "en cifras")],
      rows: [
        [activityOnly ? t("Repos with recorded commits", "Repos con commits registrados") : t("Repositories", "Repositorios"), number(repos.length)],
        [activityOnly ? t("Recorded commits", "Commits registrados") : t("Commits", "Commits"), number(totalCommits)],
        [t("Estimated active days", "Días activos estimados"), number(activeDays)],
        [t("Builders", "Personas"), number(evidence.users.length)],
      ],
      note: [
        evidence.rateLimited || evidence.upstreamIncomplete ? partialData : null,
        repos.length > projects.length
          ? t(`${number(repos.length - projects.length)} more repositories not shown`, `${number(repos.length - projects.length)} repositorios más no mostrados`)
          : null,
      ].filter(Boolean).join(" · ") || `Builder Wrapped ${year}`,
    },
  );

  const creator = evidence.users.map(({ login, name }) => name?.trim() || login).join(" + ");

  return {
    ...(containsPrivateActivity ? { containsPrivateActivity: true } : {}),
    language,
    creator: creator || t("Builder", "Perfil de GitHub"),
    year,
    period: t(`Jan — Dec ${year}`, `Ene — dic ${year}`),
    intro: repos.length === 1 ? t("1 repository", "1 repositorio") : t(`${number(repos.length)} repositories`, `${number(repos.length)} repositorios`),
    intro2: evidence.rateLimited ? partialData : isTeam ? t("With recorded team activity", "Con actividad registrada del equipo") : t("A year of building on GitHub", "Un año creando en GitHub"),
    groups,
    scenes,
  };
}

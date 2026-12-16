export type WrappedLanguage = "es" | "en";

export interface WrappedRequest {
  usernames: string[];
  year: number;
  language: WrappedLanguage;
}

export interface GitHubUserProfile {
  login: string;
  name: string | null;
  avatarUrl: string;
  bio: string | null;
  followers: number;
  publicRepos: number;
  htmlUrl: string;
}

export interface GitHubRepoSummary {
  fullName: string;
  name: string;
  owner: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  createdAt: string;
  pushedAt: string;
  topics: string[];
  isFork: boolean;
  isPrivate?: boolean;
  homepage: string | null;
  htmlUrl: string;
  commitsInYear: number;
  commitsByContributor?: Record<string, number>;
  monthlyCommits: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
}

export interface LanguageStat {
  language: string;
  repos: number;
  commits: number;
}

export interface GitHubEvidence {
  year: number;
  users: GitHubUserProfile[];
  repos: GitHubRepoSummary[];
  totalCommits: number;
  monthlyCommits: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  languageBreakdown: LanguageStat[];
  activeDaysEstimate: number;
  privateActivityLogin?: string;
  rateLimited: boolean;
  upstreamIncomplete?: boolean;
  coverageNote?: string;
}

export type TextPair = [string, string];

export interface StoryGroup {
  title: TextPair;
  projects: TextPair[];
}

export interface MonthsScene {
  kind: "months";
  value: number;
  unit: string;
  series: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  headline: string;
  caption: string;
  note: string;
}

export interface RankScene {
  kind: "rank";
  value: number;
  unit: string;
  headline: string;
  rows: [string, number][];
  suffix: string;
}

export interface OrbitScene {
  kind: "orbit";
  value: number;
  unit: string;
  headline: string;
  caption: string;
}

export interface ReceiptScene {
  kind: "receipt";
  title: TextPair;
  headline: string;
  value: string;
  rows: [TextPair, TextPair];
  note: string;
}

export interface BalanceScene {
  kind: "balance";
  title: TextPair;
  headline: string;
  caption: string;
  rows: TextPair[];
  note: string;
}

export interface BurstScene {
  kind: "burst";
  title: TextPair;
  value: string;
  unit: string;
  caption: string;
  note: string;
}

export interface SummaryScene {
  kind: "summary";
  title: TextPair;
  rows: [TextPair, TextPair, TextPair, TextPair];
  note: string;
}

export type StoryScene =
  | MonthsScene
  | RankScene
  | OrbitScene
  | ReceiptScene
  | BalanceScene
  | BurstScene
  | SummaryScene;

export interface StoryScript {
  containsPrivateActivity?: boolean;
  language: WrappedLanguage;
  creator: string;
  year: string;
  period: string;
  intro: string;
  intro2: string;
  groups: StoryGroup[];
  scenes: StoryScene[];
}

export interface WrappedApiResponse {
  script: StoryScript;
  evidence: GitHubEvidence;
  warnings: string[];
}

export interface RenderIntroScene {
  kind: "intro";
  bg: string;
  frames: number;
}

export interface RenderProjectsScene extends StoryGroup {
  kind: "projects";
  bg: string;
  frames: number;
  offset: number;
}

export type RenderStoryScene = StoryScene & {
  bg: string;
  frames: number;
};

export type RenderScene =
  | RenderIntroScene
  | RenderProjectsScene
  | RenderStoryScene;

export interface SceneTimelineEntry {
  chapter: number;
  kind: RenderScene["kind"];
  fromFrame: number;
  frames: number;
  fromSeconds: number;
}

export interface StoryTimeline {
  fps: number;
  totalFrames: number;
  chapters: SceneTimelineEntry[];
}

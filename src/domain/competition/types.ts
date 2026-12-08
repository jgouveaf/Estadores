import { z } from "zod";

export const tieBreakerSchema = z.enum([
  "points",
  "wins",
  "goal_difference",
  "goals_for",
  "goals_against",
  "head_to_head",
  "fair_play",
  "draw",
]);

export type TieBreaker = z.infer<typeof tieBreakerSchema>;

export const regulationSchema = z.object({
  format: z.enum(["league", "groups", "knockout", "mixed"]).default("league"),
  points: z.object({
    win: z.number().int(),
    draw: z.number().int(),
    loss: z.number().int(),
  }),
  tieBreakers: z.array(tieBreakerSchema).min(1),
  legs: z.enum(["single", "double"]),
  homeAdvantage: z.number().min(0).max(1).default(0.1),
  penalties: z.boolean().default(true),
  extraTime: z.boolean().default(false),
  thirdPlace: z.boolean().default(false),
  awayGoals: z.boolean().default(false),
  zones: z
    .object({
      qualificationDirect: z.number().int().min(0).default(0),
      qualificationPlayoff: z.number().int().min(0).default(0),
      promotion: z.number().int().min(0).default(0),
      relegation: z.number().int().min(0).default(0),
    })
    .default({
      qualificationDirect: 0,
      qualificationPlayoff: 0,
      promotion: 0,
      relegation: 0,
    }),
});

export type Regulation = z.infer<typeof regulationSchema>;

export interface PlayedMatch {
  id: string;
  homeId: string;
  awayId: string;
  homeScore: number;
  awayScore: number;
  homePenalties?: number | null;
  awayPenalties?: number | null;
  status: "played" | "awarded";
}

export interface ByeRecord {
  id: string;
  participantId: string;
  status: "bye";
}

export type CompetitionRecord = PlayedMatch | ByeRecord;

export type FormResult = "W" | "D" | "L";

export interface StandingRow {
  participantId: string;
  position: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  winRate: number;
  form: FormResult[];
}

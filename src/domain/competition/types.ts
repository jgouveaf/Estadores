import { z } from "zod";

export const tieBreakerSchema = z.enum([
  "points",
  "wins",
  "goal_difference",
  "goals_for",
  "head_to_head",
  "fair_play",
  "draw",
]);

export const regulationSchema = z.object({
  points: z.object({ win: z.number().int(), draw: z.number().int(), loss: z.number().int() }),
  tieBreakers: z.array(tieBreakerSchema).min(1),
  legs: z.enum(["single", "double"]),
  homeAdvantage: z.number().min(0).max(1).default(0.1),
  penalties: z.boolean().default(true),
  thirdPlace: z.boolean().default(false),
});

export type Regulation = z.infer<typeof regulationSchema>;

export interface PlayedMatch {
  id: string;
  homeId: string;
  awayId: string;
  homeScore: number;
  awayScore: number;
  status: "played" | "awarded";
}

export interface ByeRecord {
  id: string;
  participantId: string;
  status: "bye";
}

export type CompetitionRecord = PlayedMatch | ByeRecord;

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
}


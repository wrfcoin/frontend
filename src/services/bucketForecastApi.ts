import { publicGet, type PublicReadResult } from './publicReadonlyApi';
import { walletCall, type WalletCallResult } from './walletApi';

/**
 * Daily-high bucket forecasts (backend routes/bucket-forecast-routes, epic 14). Every path 404s until the backend
 * switch BUCKET_FORECASTS_ENABLED=true. Status, questions and the leaderboard are public; saving a forecast and
 * "mine" are calls as the signed-in wallet (its login token is the only credential). Points only.
 */
export interface BucketStatus {
  enabled: boolean; variable: string; bucketWidthC: number; bucketCount: number; displayUnit: 'F' | 'C';
  walletSchemes: string[]; closes: string; stations: string[]; note: string;
}

export interface BucketLabel { index: number; labelF: string; labelC: string }

export type BucketResult = { highC: string; highF: string; bucket: number } | { void: true; reason?: string } | null;

export interface BucketQuestion {
  stationAlias: string; day: string; tab: 'today' | 'tomorrow'; status: 'open' | 'settled' | 'void'; closesAt: string; entries: number;
  variable: string; displayUnit: 'F' | 'C'; buckets: BucketLabel[]; result: BucketResult;
}

export interface MyBucketForecast {
  stationAlias: string; day: string; probs: number[]; submittedAt: string; closesAt: string; status: 'open' | 'settled' | 'void';
  buckets: BucketLabel[];
  result: ({ highC: string; highF: string; bucket: number; points: number; chanceOnOutcome: number }) | { void: true } | null;
}

export interface BucketLeader { rank: number; profileKey: string | null; forecasts: number; meanPoints: number }
export interface BucketLeaderboard { window: number; minForecasts: number; leaders: BucketLeader[]; note: string }

export const LEADERBOARD_WINDOWS = [7, 30] as const;

export const readBucketStatus = (): Promise<PublicReadResult<BucketStatus>> => publicGet<BucketStatus>('/bucket-forecasts/status');

export const readBucketQuestions = (): Promise<PublicReadResult<{ questions: BucketQuestion[]; note: string }>> =>
  publicGet<{ questions: BucketQuestion[]; note: string }>('/bucket-forecasts/questions');

export function bucketLeaderboardPath(window: number): string | null {
  return (LEADERBOARD_WINDOWS as readonly number[]).includes(window) ? `/bucket-forecasts/leaderboard?window=${window}` : null;
}

export async function readBucketLeaderboard(window: number): Promise<PublicReadResult<BucketLeaderboard>> {
  const path = bucketLeaderboardPath(window);
  return path ? publicGet<BucketLeaderboard>(path) : { kind: 'error', status: null };
}

export const readMyBucketForecasts = (): Promise<WalletCallResult<{ forecasts: MyBucketForecast[]; note: string }>> =>
  walletCall<{ forecasts: MyBucketForecast[]; note: string }>('GET', '/bucket-forecasts/mine');

export const saveBucketForecast = (body: { stationAlias: string; day: string; probs: number[] }): Promise<WalletCallResult<{ stationAlias: string; day: string; probs: number[]; closesAt: string }>> =>
  walletCall('POST', '/bucket-forecasts/forecast', body);

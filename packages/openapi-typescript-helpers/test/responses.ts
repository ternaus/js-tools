import type { ErrorResponse, FirstErrorStatus, SuccessResponse } from "../src/index.js";

export function responseContracts() {
  const fallback: SuccessResponse<{ default: { content: { "application/json": { id: string } } } }> = { id: "x" };
  type Specific = SuccessResponse<{
    200: { content: { "application/json": { id: number } } };
    default: { content: { "application/json": { error: string } } };
  }>;
  const explicit: Specific = { id: 1 };
  // @ts-expect-error an explicit success response takes precedence
  const error: Specific = { error: "x" };
  return { fallback, explicit, error };
}

export function statusContracts() {
  const reset: SuccessResponse<{ 205: { content: { "application/json": 205 } } }> = 205;
  const reported: SuccessResponse<{ 208: { content: { "application/json": 208 } } }> = 208;
  const used: SuccessResponse<{ 226: { content: { "application/json": 226 } } }> = 226;
  const bandwidth: ErrorResponse<{ 509: { content: { "application/json": 509 } } }> = 509;
  const expired: FirstErrorStatus<{ 419: 419 }> = 419;
  const first: FirstErrorStatus<{ 509: 509; 419: 419 }> = 509;
  return { reset, reported, used, bandwidth, expired, first };
}

/** 5xx, 408 and 429 are the server's or network's trouble, not a verdict on what we sent. */
export function isTransientStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

// Item 87: the app's react-query defaults. A save (mutation) is never sent again by itself; a read retries a
// connection problem (503, no answer) twice, never a 4xx.
import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: { auth: { getSession: vi.fn(), signOut: vi.fn() } } }));

const { ApiError } = await import("./apiClient");
const { queryClient } = await import("./queryClient");

const LOST = new ApiError(503, "CONNECTION", "Connection problem. Please try again.");

describe("queryClient defaults", () => {
  it("a mutation that fails with 503 is never retried", async () => {
    const save = vi.fn().mockRejectedValue(LOST);
    const mutation = queryClient.getMutationCache().build(queryClient, { mutationFn: save });
    await expect(mutation.execute()).rejects.toBe(LOST);
    expect(save).toHaveBeenCalledTimes(1);
    expect(queryClient.getDefaultOptions().mutations.retry).toBe(false);
  });

  it("a read retries a 503 or a lost answer, at most twice", () => {
    const retry = queryClient.getDefaultOptions().queries.retry;
    expect(retry(0, LOST)).toBe(true);
    expect(retry(1, new ApiError(0, "NETWORK", "Can't reach VERA right now."))).toBe(true);
    expect(retry(2, LOST)).toBe(false);
  });

  it("a read never retries a 4xx (a final answer: 401, 403, 404, 409, 422)", () => {
    const retry = queryClient.getDefaultOptions().queries.retry;
    for (const status of [400, 401, 403, 404, 409, 422]) expect(retry(0, new ApiError(status, "X", "No."))).toBe(false);
  });
});

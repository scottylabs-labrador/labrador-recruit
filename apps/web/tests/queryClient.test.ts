import { toast } from "react-toastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getQueryClient, refusalMessage } from "@/lib/queryClient";

vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const error = vi.mocked(toast.error);
const slugTaken = {
  name: "Conflict",
  message: "Spring 2027 already exists. Give this cycle a different name.",
};

async function fail(withOwnHandler: boolean) {
  const client = getQueryClient();
  const mutation = client.getMutationCache().build(client, {
    mutationFn: () => Promise.reject(slugTaken),
    ...(withOwnHandler ? { onError: () => undefined } : {}),
  });
  await mutation.execute(undefined).catch(() => undefined);
}

beforeEach(() => {
  error.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("reporting a refused change", () => {
  it("passes on a reason the server wrote for a person", () => {
    expect(refusalMessage(slugTaken, "Could not create this cycle.")).toBe(slugTaken.message);
    expect(refusalMessage({ name: "ValidationFailed", message: "Pick a date." }, "x")).toBe(
      "Pick a date.",
    );
  });

  it("uses the page's own wording for anything else", () => {
    const fallback = "Could not create this cycle. Check your access and try again.";
    expect(refusalMessage({ name: "Forbidden", message: "Forbidden" }, fallback)).toBe(fallback);
    expect(refusalMessage({ name: "InternalServerError", message: "boom" }, fallback)).toBe(
      fallback,
    );
    expect(refusalMessage(new TypeError("Failed to fetch"), fallback)).toBe(fallback);
    expect(refusalMessage(null, fallback)).toBe(fallback);
  });

  it("shows one message, not two, when the page reports the failure itself", async () => {
    await fail(true);
    expect(error).not.toHaveBeenCalled();
  });

  it("still reports a failure that no page handles", async () => {
    await fail(false);
    expect(error).toHaveBeenCalledExactlyOnceWith(slugTaken.message);
  });
});

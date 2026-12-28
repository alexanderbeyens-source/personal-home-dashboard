// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSyncedOps } from "./useSyncedOps";

interface Op { type: string; value: number }
interface Data { items: number[]; today: string; stale: boolean; updatedAt: string }

const BAD = 13;
const list = (data: Data) => data.items;
const apply = (items: number[], operations: Op[]) => [...items, ...operations.map((operation) => operation.value)];
const config = { url: "/api/test", cacheKey: "test", pendingKey: "test-pending", list, apply, delay: 1, csrfToken: "token" };

/** Like the real server: one wrong change refuses the whole batch. */
function fakeServer() {
  const state = { items: [] as number[], posts: [] as number[] };
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const data = () => ({ items: [...state.items], today: "2026-12-28", stale: false, updatedAt: "2026-12-28T10:00:00.000Z" });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return answer(200, data());
    const { operations } = JSON.parse(String(init.body)) as { operations: Op[] };
    state.posts.push(operations.length);
    if (operations.some((operation) => operation.value === BAD)) return answer(400, { error: "Ongeldig getal." });
    state.items.push(...operations.map((operation) => operation.value));
    return answer(200, data());
  }));
  return state;
}

describe("useSyncedOps", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  const run = async (values: number[]) => {
    const server = fakeServer();
    const { result, unmount } = renderHook(() => useSyncedOps<Data, number, Op>(config));
    await waitFor(() => expect(result.current.items).toEqual([]));
    act(() => result.current.change(values.map((value) => ({ type: "add", value }))));
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    return { server, result, unmount };
  };

  it("drops only the change the server refuses and keeps the rest, in order", async () => {
    const { server, result, unmount } = await run([1, BAD, 3]);
    expect(server.items).toEqual([1, 3]);
    expect(result.current.error).toContain("Ongeldig getal.");
    expect(result.current.connection).toBe("saved");
    expect(window.localStorage.getItem("test-pending")).toBeNull();
    unmount();
  });

  it("finds one wrong change among many in a few requests", async () => {
    const values = Array.from({ length: 50 }, (_, index) => (index === 36 ? BAD : 100 + index));
    const { server, unmount } = await run(values);
    expect(server.items).toEqual(values.filter((value) => value !== BAD));
    expect(server.posts.length).toBeLessThan(15);
    unmount();
  });

  it("does not take today from the copy on the device: that may be from yesterday", async () => {
    window.localStorage.setItem("test", JSON.stringify({ items: [1], today: "2026-12-27", stale: false, updatedAt: "2026-12-27T20:00:00.000Z" }));
    fakeServer();
    const { result, unmount } = renderHook(() => useSyncedOps<Data, number, Op>(config));
    expect([result.current.items, result.current.today]).toEqual([[1], null]);
    await waitFor(() => expect(result.current.today).toBe("2026-12-28"));
    unmount();
  });

  it("sends what still waits when the page goes away, and then clears only that from the device", async () => {
    const server = fakeServer();
    const { result, unmount } = renderHook(() => useSyncedOps<Data, number, Op>({ ...config, delay: 60_000 }));
    await waitFor(() => expect(result.current.items).toEqual([]));
    act(() => {
      result.current.change([{ type: "add", value: 5 }]);
      unmount();
    });
    expect(JSON.parse(window.localStorage.getItem("test-pending") ?? "[]")).toHaveLength(1);
    // The page is open again with a newer change before the first answer arrives.
    const first = JSON.parse(window.localStorage.getItem("test-pending")!);
    window.localStorage.setItem("test-pending", JSON.stringify([...first, { key: "nieuw", operation: { type: "add", value: 6 } }]));
    await waitFor(() => expect(server.items).toEqual([5]));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem("test-pending")!).map((entry: { key: string }) => entry.key)).toEqual(["nieuw"]));
  });
});

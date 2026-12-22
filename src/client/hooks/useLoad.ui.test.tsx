import { act, renderHook } from "@testing-library/preact";
import { beforeEach, expect, it } from "vitest";
import { forgetLoaded } from "../state/loaded";
import { setRole } from "../state/session";
import { useLoad } from "./useLoad";

beforeEach(forgetLoaded);

const never = () => new Promise<string>(() => {});
const load = (key: string, get: () => Promise<string | null>) => renderHook(() => useLoad(key, get)).result;

it("starts with what the key had when its screen was last open, and loads it again", async () => {
  load("a", () => Promise.resolve("first"));
  await act(async () => {});
  expect(load("a", never).current).toMatchObject({ data: "first", loading: true });
  expect(load("b", never).current.data).toBeUndefined();
});

it("tells an answer of nothing from no answer, also while it loads again", async () => {
  const answers = [Promise.resolve(null), never()];
  const result = load("a", () => answers.shift()!);
  expect(result.current.data).toBeUndefined();
  await act(async () => {});
  expect(result.current).toMatchObject({ data: null, loading: false });
  void act(() => { void result.current.reload(); });
  expect(result.current).toMatchObject({ data: null, loading: true });
});

it("keeps the last data and says so when a reload fails", async () => {
  const answers = [() => Promise.resolve("first"), () => Promise.reject(new Error("offline"))];
  const result = load("a", () => answers.shift()!());
  await act(async () => {});
  await act(() => result.current.reload());
  expect(result.current).toMatchObject({ data: "first", failed: true, loading: false });
});

it("forgets everything when the operator signs out, also an answer still on its way", async () => {
  load("a", () => Promise.resolve("private"));
  let answer = (_: string) => {};
  load("late", () => new Promise((resolve) => { answer = resolve; }));
  await act(async () => {});
  setRole("public");
  await act(async () => { answer("private"); });
  expect(load("a", never).current.data).toBeUndefined();
  expect(load("late", never).current.data).toBeUndefined();
});

it("has nothing once it may no longer ask", async () => {
  const { result, rerender } = renderHook(({ operator }) => useLoad("a", operator ? () => Promise.resolve("private") : null), { initialProps: { operator: true } });
  await act(async () => {});
  expect(result.current.data).toBe("private");
  rerender({ operator: false });
  expect(result.current).toMatchObject({ data: undefined, loading: false });
});

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import DeleteConfirmModal from "./DeleteConfirmModal";

GlobalRegistrator.register();
const realFetch = globalThis.fetch;
const realFlag = process.env.NEXT_PUBLIC_SERIES_ENABLED;
const confirm = mock(() => {});
const requests: Array<{ path: string; answer: (response: Response) => void; fail: () => void }> = [];

beforeEach(() => {
  process.env.NEXT_PUBLIC_SERIES_ENABLED = "true";
  confirm.mockClear();
  requests.length = 0;
  globalThis.fetch = ((input: string) => new Promise<Response>((resolve, reject) => {
    requests.push({
      path: new URL(String(input), "http://localhost:3000").pathname,
      answer: resolve,
      fail: () => reject(new TypeError("Failed to fetch")),
    });
  })) as unknown as typeof fetch;
});
afterEach(cleanup);
afterAll(async () => {
  globalThis.fetch = realFetch;
  if (realFlag === undefined) delete process.env.NEXT_PUBLIC_SERIES_ENABLED;
  else process.env.NEXT_PUBLIC_SERIES_ENABLED = realFlag;
  await GlobalRegistrator.unregister();
});

const dialog = (postId: string | null) => (
  <DeleteConfirmModal postId={postId} isPublished isDeleting={false} onClose={() => {}} onConfirm={confirm} />
);
const losesEntry = (seriesName: string) =>
  Response.json({ data: { memoryEntryDeletedWithPost: { seriesId: "series-1", seriesName } } });
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const open = async (postId = "post-1") => {
  const view = render(dialog(postId));
  await flush();
  return view;
};

test("reads the post before confirming, and names the Series that loses its entry", async () => {
  const view = await open();
  expect(requests.map(({ path }) => path.replace(/^.*\/posts/, "/posts"))).toEqual(["/posts/post-1"]);
  const button = view.getByRole("button", { name: "Checking…" });
  fireEvent.click(button);
  expect(confirm).not.toHaveBeenCalled();

  requests[0].answer(losesEntry("Weekly releases"));
  await flush();
  expect(view.getByText("Its memory entry in the Series “Weekly releases” will be deleted too, including anything you edited.")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Delete post" }));
  expect(confirm).toHaveBeenCalledTimes(1);
});

test("shows the ordinary confirmation when no entry goes", async () => {
  const view = await open();
  requests[0].answer(Response.json({ data: {} }));
  await flush();
  expect(view.queryByText(/memory entry/)).toBeNull();
  expect(view.getByText("This published post will also be removed from LinkedIn.")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Delete post" }));
  expect(confirm).toHaveBeenCalledTimes(1);
});

test("warns that an entry may go when the read fails, and still lets the post be deleted", async () => {
  for (const settle of [
    () => requests[0].answer(Response.json({ message: "Source artifact version not found" }, { status: 404 })),
    () => requests[0].fail(),
  ]) {
    requests.length = 0;
    confirm.mockClear();
    const view = await open();
    settle();
    await flush();
    expect(view.getByText(/couldn’t check whether this post has a memory entry/)).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Delete post" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    view.unmount();
  }
});

test("ignores the answer for a post whose dialog was closed", async () => {
  const view = await open();
  view.rerender(dialog(null));
  expect(view.queryByRole("dialog")).toBeNull();
  view.rerender(dialog("post-2"));
  await flush();
  requests[0].answer(losesEntry("Weekly releases"));
  requests[1].answer(Response.json({ data: {} }));
  await flush();
  expect(view.queryByText(/memory entry/)).toBeNull();
});

test("reads and says nothing about Series while it is off", async () => {
  delete process.env.NEXT_PUBLIC_SERIES_ENABLED;
  const view = await open();
  expect(requests).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: "Delete post" }));
  expect(confirm).toHaveBeenCalledTimes(1);
});

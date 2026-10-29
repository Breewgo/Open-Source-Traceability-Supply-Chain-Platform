/**
 * @jest-environment jsdom
 */
import { printLabel } from "@/lib/printLabel";

afterEach(() => jest.restoreAllMocks());

it("waits for the label image, prints, and finishes on afterprint", async () => {
  const order: string[] = [];
  const sheet = document.createElement("section");
  const img = document.createElement("img");
  Object.assign(img, { decode: () => (order.push("decoded"), Promise.resolve()) });
  sheet.append(img);
  jest.spyOn(window, "print").mockImplementation(() => void order.push("print"));
  const done = jest.fn();

  await printLabel(sheet, done);
  expect(order).toEqual(["decoded", "print"]);
  expect(done).not.toHaveBeenCalled(); // print() returned, but printing may not be over yet

  window.dispatchEvent(new Event("afterprint"));
  window.dispatchEvent(new Event("afterprint"));
  expect(done).toHaveBeenCalledTimes(1);
});

it("still prints when an image can't be decoded", async () => {
  const sheet = document.createElement("section");
  const img = document.createElement("img");
  Object.assign(img, { decode: () => Promise.reject(new Error("bad image")) });
  sheet.append(img);
  const print = jest.spyOn(window, "print").mockImplementation(() => {});
  await printLabel(sheet, () => {});
  expect(print).toHaveBeenCalled();
  window.dispatchEvent(new Event("afterprint"));
});

it("finishes and rethrows if printing fails", async () => {
  jest.spyOn(window, "print").mockImplementation(() => {
    throw new Error("blocked");
  });
  const done = jest.fn();
  await expect(printLabel(null, done)).rejects.toThrow("blocked");
  expect(done).toHaveBeenCalledTimes(1);
});

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { triggerDownload } from "../core/download";
import type { InputFile, WatermarkResult } from "../core/types";
import type { WatermarkBridge } from "../core/worker-bridge";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { LOCALE_STORAGE_KEY } from "../i18n/messages";
import { Shell } from "./Shell";

const processFile = vi.fn<WatermarkBridge["process"]>();
vi.mock("../core/worker-bridge", () => ({
  WatermarkBridge: class {
    process = processFile;
    dispose = vi.fn();
  },
}));
vi.mock("../core/download");
vi.mock("./Preview", () => ({ Preview: vi.fn() }));

afterEach(() => {
  localStorage.removeItem(LOCALE_STORAGE_KEY);
  vi.resetAllMocks();
});

function openShell(): void {
  localStorage.setItem(LOCALE_STORAGE_KEY, "en");
  render(
    <LocaleProvider>
      <Shell />
    </LocaleProvider>,
  );
}

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

async function addPdfs(...names: string[]): Promise<void> {
  const files = names.map((name) => new File(["%PDF-1.7"], name, { type: "application/pdf" }));
  fireEvent.drop(button("Browse files"), { dataTransfer: { files } });
  await screen.findByText(names[0] ?? "");
}

function remove(name: string): void {
  const row = screen.getByText(name).closest("li");
  if (row === null) throw new Error("Missing file row");
  fireEvent.click(within(row).getByRole("button", { name: "Remove" }));
}

function pauseAt(name: string) {
  const gate = Promise.withResolvers<undefined>();
  processFile.mockImplementation(async (input: InputFile): Promise<WatermarkResult> => {
    if (input.name === name) await gate.promise;
    return { ...input, mime: "application/pdf" };
  });
  return async () => {
    await act(async () => {
      gate.resolve(undefined);
      await gate.promise;
    });
  };
}

it("explains animation rejection in both languages and keeps valid files", async () => {
  openShell();
  const files = [
    new File(["RIFF\x0c\0\0\0WEBPANMF\0\0\0\0"], "movie.webp"),
    new File(["%PDF-1.7"], "doc.pdf"),
  ];
  fireEvent.drop(button("Browse files"), { dataTransfer: { files } });
  await screen.findByText("doc.pdf");
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByText("Animated images are not supported. movie.webp")).toBeVisible();
  fireEvent.click(button("Passer en français"));
  expect(
    screen.getByText("Les images animées ne sont pas prises en charge. movie.webp"),
  ).toBeVisible();
});

it("excludes removed completed, active and pending files from a batch ZIP", async () => {
  openShell();
  const finish = pauseAt("b.pdf");
  await addPdfs("a.pdf", "b.pdf", "c.pdf", "d.pdf", "e.pdf");
  fireEvent.click(button("Apply and download all"));
  await screen.findByText("Done");
  remove("a.pdf");
  remove("b.pdf");
  remove("e.pdf");
  await finish();
  expect(processFile.mock.calls.map(([input]) => input.name)).toEqual([
    "a.pdf",
    "b.pdf",
    "c.pdf",
    "d.pdf",
  ]);
  expect(triggerDownload).toHaveBeenCalledTimes(1);
  const zip = vi.mocked(triggerDownload).mock.calls[0]?.[0];
  if (zip === undefined) throw new Error("Missing ZIP");
  expect(Object.keys(unzipSync(zip))).toEqual(["c.pdf", "d.pdf"]);
});

it("stops a cleared batch without downloading its active file", async () => {
  openShell();
  const finish = pauseAt("a.pdf");
  await addPdfs("a.pdf", "b.pdf");
  fireEvent.click(button("Apply and download all"));
  fireEvent.click(button("Clear list"));
  await finish();
  expect(processFile).toHaveBeenCalledTimes(1);
  expect(triggerDownload).not.toHaveBeenCalled();
});

it("does not deliver an individually removed file after processing", async () => {
  openShell();
  const finish = pauseAt("a.pdf");
  await addPdfs("a.pdf");
  fireEvent.click(button("Apply"));
  remove("a.pdf");
  await finish();
  expect(processFile).toHaveBeenCalledTimes(1);
  expect(triggerDownload).not.toHaveBeenCalled();
});

it("locks batch and individual actions until the only batch finishes", async () => {
  openShell();
  const finish = pauseAt("a.pdf");
  await addPdfs("a.pdf", "b.pdf", "c.pdf");
  const applyAll = button("Apply and download all");
  fireEvent.click(applyAll);
  fireEvent.click(applyAll);
  expect(applyAll).toBeDisabled();
  expect(processFile).toHaveBeenCalledTimes(1);
  for (const apply of screen.getAllByRole("button", { name: "Apply" })) {
    expect(apply).toBeDisabled();
  }
  await finish();
  expect(processFile).toHaveBeenCalledTimes(3);
  expect(triggerDownload).toHaveBeenCalledTimes(1);
  await addPdfs("d.pdf");
  expect(button("Apply and download all")).toBeEnabled();
});

it("keeps a document pending after an animated logo is rejected", async () => {
  openShell();
  await addPdfs("sample.pdf");
  fireEvent.click(button("Logo / image"));
  const picker = screen.getByLabelText("Choose a still logo (PNG or JPG for PDFs)");
  const animated = new Uint8Array([0x89, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 8, 97, 99, 84, 76]);
  fireEvent.change(picker, { target: { files: [new File([animated], "animated.png")] } });
  expect(await screen.findByRole("alert")).toHaveTextContent("Animated images are not supported.");
  const apply = button("Apply");
  const all = button("Apply and download all");
  expect(apply).toBeDisabled();
  expect(all).toBeDisabled();
  fireEvent.click(apply);
  fireEvent.click(all);
  expect(processFile).not.toHaveBeenCalled();
  expect(screen.getByText("Pending")).toBeVisible();
  const still = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAABCAIAAABol6gpAAAAC0lEQVR4nGNgwAsAAB8AAYD9Q9oAAAAASUVORK5CYII=",
    ),
    (c) => c.charCodeAt(0),
  );
  fireEvent.change(picker, { target: { files: [new File([still], "still.png")] } });
  await waitFor(() => expect(apply).toBeEnabled());
  expect(all).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("names unsupported PDF characters before processing and allows corrections", async () => {
  openShell();
  await addPdfs("a.pdf");
  const input = screen.getByRole("textbox", { name: "Watermark text" });
  fireEvent.change(input, { target: { value: "Réservé à Ω🙂Ω" } });
  expect(screen.getByRole("alert")).toHaveTextContent("Ω 🙂");
  expect(button("Apply")).toBeDisabled();
  expect(button("Apply and download all")).toBeDisabled();
  expect(processFile).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "5\u202f€" } });
  expect(screen.getByRole("alert")).toHaveTextContent("U+202F");
  fireEvent.change(input, { target: { value: "Réservé à Zoé, 5 €" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(button("Apply")).toBeEnabled();
  expect(button("Apply and download all")).toBeEnabled();
});

it("downloads compatible images in a batch while keeping an incompatible PDF pending", async () => {
  openShell();
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
  const files = [new File(["%PDF-1.7"], "sample.pdf"), new File([png], "sample.png")];
  fireEvent.drop(button("Browse files"), { dataTransfer: { files } });
  await screen.findByText("sample.png");
  const input = screen.getByRole("textbox", { name: "Watermark text" });
  fireEvent.change(input, { target: { value: "Réservé à Ω" } });
  expect(screen.getByRole("alert")).toHaveTextContent("Ω");
  expect(processFile).not.toHaveBeenCalled();
  processFile.mockResolvedValue({
    id: "image",
    name: "sample-filigrane.png",
    bytes: png,
    mime: "image/png",
  });
  const applyAll = button("Apply and download images only");
  expect(screen.getByRole("alert")).toHaveTextContent("PDFs remain pending");
  fireEvent.click(button("Passer en français"));
  expect(button("Appliquer et télécharger les images uniquement")).toBeEnabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Les PDF restent en attente");
  fireEvent.click(button("Switch to English"));
  expect(applyAll).toBeEnabled();
  fireEvent.click(applyAll);
  await screen.findByText("Done");
  expect(processFile.mock.calls.map(([file]) => file.name)).toEqual(["sample.png"]);
  expect(triggerDownload).toHaveBeenCalledExactlyOnceWith(png, "sample-filigrane.png", "image/png");
  expect(screen.getByText("Pending")).toBeVisible();
  expect(applyAll).toBeDisabled();
  fireEvent.change(input, { target: { value: "Réservé" } });
  expect(applyAll).toBeEnabled();
  expect(applyAll).toHaveAccessibleName("Apply and download all");
});

it("shows the blank Braille pattern by code point in both PDF alerts", async () => {
  openShell();
  await addPdfs("sample.pdf");
  const input = screen.getByRole("textbox", { name: "Watermark text" });
  fireEvent.change(input, { target: { value: "A\u2800B" } });
  expect(screen.getByRole("alert")).toHaveTextContent("U+2800");
  fireEvent.click(button("Passer en français"));
  expect(screen.getByRole("alert")).toHaveTextContent("U+2800");
});

it("identifies the invisible Hangul filler in both PDF alerts", async () => {
  openShell();
  await addPdfs("sample.pdf");
  const input = screen.getByRole("textbox", { name: "Watermark text" });
  fireEvent.change(input, { target: { value: "A\u3164B" } });
  expect(screen.getByRole("alert")).toHaveTextContent("U+3164");
  fireEvent.click(button("Passer en français"));
  expect(screen.getByRole("alert")).toHaveTextContent("U+3164");
});

it("translates the initial watermark until the user edits it", () => {
  openShell();
  const input = screen.getByRole("textbox", { name: "Watermark text" });
  expect(input).toHaveValue("CONFIDENTIAL");
  fireEvent.click(button("Passer en français"));
  expect(input).toHaveValue("CONFIDENTIEL");
  fireEvent.change(input, { target: { value: "Texte saisi" } });
  fireEvent.click(button("Switch to English"));
  expect(input).toHaveValue("Texte saisi");
});

it("announces both selector groups and their active buttons", () => {
  openShell();
  for (const [label, selected, other] of [
    ["Watermark type", "Text", "Logo / image"],
    ["Layout", "Repeated (tiled)", "Single"],
  ] as const) {
    const group = within(screen.getByRole("group", { name: label }));
    const first = group.getByRole("button", { name: selected, pressed: true });
    const second = group.getByRole("button", { name: other, pressed: false });
    fireEvent.click(second);
    expect(first).toHaveAttribute("aria-pressed", "false");
    expect(second).toHaveAttribute("aria-pressed", "true");
  }
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadFile } from "../src/scripts/ui/download.js";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete URL.createObjectURL;
  delete URL.revokeObjectURL;
});

describe("downloadFile", () => {
  it("baixa o conteúdo com nome e tipo informados e libera a URL depois", async () => {
    vi.useFakeTimers();
    const blobs = [];
    URL.createObjectURL = vi.fn((blob) => { blobs.push(blob); return "blob:arquivo"; });
    URL.revokeObjectURL = vi.fn();
    const cliques = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function registrar() {
      cliques.push({ href: this.href, download: this.download });
    });

    downloadFile("a,b\n1,2", "dados.csv", "text/csv;charset=utf-8");

    expect(cliques).toEqual([{ href: "blob:arquivo", download: "dados.csv" }]);
    expect(blobs[0].type).toBe("text/csv;charset=utf-8");
    expect(await blobs[0].text()).toBe("a,b\n1,2");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:arquivo");
  });
});

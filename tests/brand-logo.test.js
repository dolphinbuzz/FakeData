import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

const read = (file) => readFileSync(resolve(file), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const ICON_SIZES = ["16", "32", "48", "128"];

// Lê largura, altura e tipo de cor do cabeçalho IHDR de um PNG.
function pngInfo(file) {
  const bytes = readFileSync(resolve(file));
  const signature = bytes.subarray(0, 8).toString("hex");
  return {
    signature,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colorType: bytes[25]
  };
}

const parse = (file) => new JSDOM(read(file)).window.document;

describe("logo - ícones da extensão no manifest", () => {
  it("declara os quatro tamanhos em icons e em action.default_icon", () => {
    expect(Object.keys(manifest.icons)).toEqual(ICON_SIZES);
    expect(manifest.action.default_icon).toEqual(manifest.icons);
    // O resto de action continua como estava.
    expect(manifest.action.default_popup).toBe("src/popup.html");
    expect(manifest.action.default_title).toBe("QATools");
    expect(manifest.name).toBe("QATools");
    expect(manifest.short_name).toBe("QAT");
  });

  ICON_SIZES.forEach((size) => {
    it(`o ícone de ${size} px existe, é PNG ${size}x${size} e tem canal alfa`, () => {
      const file = manifest.icons[size];
      expect(existsSync(resolve(file)), file).toBe(true);
      const info = pngInfo(file);
      expect(info.signature).toBe("89504e470d0a1a0a");
      expect([info.width, info.height]).toEqual([Number(size), Number(size)]);
      // 6 = RGBA: fundo transparente.
      expect(info.colorType).toBe(6);
    });
  });

  it("guarda os SVGs-fonte do símbolo ao lado dos PNGs", () => {
    const main = read("src/icons/qatools.svg");
    const pixel = read("src/icons/qatools-16.svg");
    expect(main).toContain('viewBox="0 0 32 32"');
    expect(main).toContain("#e5560b");
    expect(pixel).toContain('viewBox="0 0 16 16"');
    expect(pixel).toContain('shape-rendering="crispEdges"');
  });
});

describe("logo - favicon", () => {
  ["src/popup.html", "src/privacy.html"].forEach((file) => {
    it(`${file} aponta o favicon para os PNGs de 16 e 32 px, que existem`, () => {
      const links = [...parse(file).querySelectorAll('link[rel="icon"]')];
      expect(links.map((link) => link.getAttribute("sizes"))).toEqual(["16x16", "32x32"]);
      links.forEach((link) => {
        const target = resolve("src", link.getAttribute("href"));
        expect(existsSync(target), target).toBe(true);
      });
    });
  });
});

describe("logo - símbolo no cabeçalho", () => {
  ["src/popup.html", "src/privacy.html"].forEach((file) => {
    it(`${file}: troca o quadrado "FD" pelo símbolo SVG decorativo`, () => {
      const doc = parse(file);
      const mark = doc.querySelector("header .brand-mark");
      expect(mark.tagName.toLowerCase()).toBe("svg");
      expect(mark.textContent.trim()).not.toBe("FD");
      expect(mark.getAttribute("aria-hidden")).toBe("true");
      expect(mark.getAttribute("focusable")).toBe("false");
      expect(mark.querySelector(".logo-body")).not.toBeNull();
      expect(mark.querySelectorAll(".logo-pip")).toHaveLength(5);
      expect(mark.querySelector(".logo-field")).not.toBeNull();
    });
  });

  it("o nome QATools continua em texto no cabeçalho do popup", () => {
    expect(parse("src/popup.html").querySelector("header h1").textContent).toBe("QATools");
  });

  ["src/styles/popup.css", "src/styles/privacy.css"].forEach((file) => {
    it(`${file}: pinta o símbolo com os tokens do tema e com CanvasText em forced-colors`, () => {
      const css = read(file);
      expect(css).toMatch(/\.logo-body\s*\{[^}]*fill:\s*var\(--logo\)/);
      expect(css).toMatch(/\.logo-pip\s*\{[^}]*fill:\s*var\(--logo-on\)/);
      expect(css).toMatch(/\.logo-field\s*\{[^}]*fill:\s*var\(--logo-accent\)/);
      const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
      expect(forced).toMatch(/\.logo-body\s*\{[^}]*fill:\s*CanvasText/);
    });
  });
});

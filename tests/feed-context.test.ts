import { describe, expect, it } from "vitest";
import { buildLiveArticleDetail } from "../src/lib/pipeline/extractive";
import { parseFeedXml } from "../src/lib/pipeline/rss";

const body = [
  "Der Verkehrsausschuss der Stadt hat am Donnerstag die Erweiterung des Busnetzes für mehrere nördliche Stadtteile einstimmig beschlossen.",
  "Die Buslinie 18 verbindet künftig das Industriegebiet am Fluss mit der zentralen Umsteigestation an der Markthalle.",
  "Für die Finanzierung der zusätzlichen Fahrten stellt der Kreishaushalt im ersten Betriebsjahr 430.000 Euro bereit.",
  "Die Verkehrsplanung zählt im ersten Monat täglich die Zustiege und wertet die Daten gemeinsam mit den Gemeinden aus.",
].map((p) => `<p>${p}</p>`).join("");

describe("feed context", () => {
  it("keeps <content:encoded> as article text next to a short teaser", () => {
    const xml = `<?xml version="1.0"?><rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item>
      <title>Stadt erweitert Busnetz im Norden</title>
      <link>https://example.org/bus</link>
      <description>Mehr Busse im Norden.</description>
      <content:encoded><![CDATA[${body}<p>The post Stadt erweitert Busnetz appeared first on Stadtblatt.</p>]]></content:encoded>
    </item></channel></rss>`;
    const [item] = parseFeedXml(xml);
    expect(item.fullText).toContain("430.000 Euro");
    expect(item.fullText).not.toMatch(/appeared first on/);
    // A one-line teaser is replaced by the opening of the body.
    expect(item.summary).toMatch(/^Der Verkehrsausschuss/);
  });

  it("keeps a substantial teaser and reads Atom <content>", () => {
    const teaser =
      "Der Ausschuss hat die Erweiterung des Busnetzes beschlossen. Neue Linien verbinden das Industriegebiet mit der Innenstadt und dem Stadtpark, finanziert aus dem Kreishaushalt.";
    const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry>
      <title>Stadt erweitert Busnetz im Norden</title>
      <link rel="alternate" href="https://example.org/bus"/>
      <summary>${teaser}</summary>
      <content type="html"><![CDATA[${body}]]></content>
    </entry></feed>`;
    const [item] = parseFeedXml(xml);
    expect(item.summary).toBe(teaser);
    expect(item.fullText).toContain("Buslinie 18");
  });

  it("leaves fullText empty when the feed has only a teaser", () => {
    const xml = `<rss><channel><item><title>Kurze Meldung zum Busnetz</title><link>https://example.org/k</link>
      <description>Mehr Busse im Norden.</description></item></channel></rss>`;
    const [item] = parseFeedXml(xml);
    expect(item.fullText).toBe("");
    expect(item.summary).toBe("Mehr Busse im Norden.");
  });

  it("shows the whole teaser on the detail page when no full text is available", () => {
    const teaser = [
      "Der Ausschuss hat die Erweiterung des Busnetzes beschlossen.",
      "Neue Linien verbinden das Industriegebiet mit der Innenstadt.",
      "Die Stadt stellt dafür im ersten Jahr 430.000 Euro bereit.",
      "Fahrgäste können während des Probebetriebs Rückmeldungen geben.",
    ].join(" ");
    const detail = buildLiveArticleDetail(
      { title: "Stadt erweitert Busnetz im Norden", summarySnippet: teaser, content: teaser },
      [],
    );
    const shown = [detail.summary, ...detail.context].join(" ");
    expect(shown).toContain("430.000 Euro");
    expect(shown).toContain("Rückmeldungen");
    expect(detail.limitedSource).toBe(true);
  });
});

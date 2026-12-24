import { describe, expect, it } from "vitest";
import { buildExtractiveArticle, buildLiveArticleDetail } from "../src/lib/pipeline/extractive";

const title = "Stadt erweitert Busnetz im Norden";
const summarySnippet = "Im Norden ergänzt die Stadt mehrere Buslinien.";
const story = [
  "Der Verkehrsausschuss der Stadt hat am Donnerstag die Erweiterung des Busnetzes für mehrere nördliche Stadtteile einstimmig beschlossen.",
  "Die Buslinie 18 verbindet künftig das Industriegebiet am Fluss mit der zentralen Umsteigestation an der Markthalle.",
  "Auf der Strecke zum Stadtpark halten die Fahrzeuge erstmals auch nahe der Jugendherberge und der städtischen Bibliothek.",
  "Während der Schulferien setzt der Betreiber auf den neu eingerichteten Verbindungen kleinere Fahrzeuge mit niedrigem Einstieg ein.",
  "Der Fahrplan sieht an Werktagen einen zusätzlichen Spätbus vor, der die Haltestelle Rosenweg in Richtung Innenstadt um Mitternacht verlässt.",
  "Für die Finanzierung der zusätzlichen Fahrten stellt der Kreishaushalt im ersten Betriebsjahr im Rahmen des Pilotprojekts 430.000 Euro bereit.",
  "Zwei neue Haltestellen erhalten taktile Leitstreifen, überdachte Sitzgelegenheiten und Ansagen für Fahrgäste, die nicht gut sehen können.",
  "Die Werkstatt schult im Frühjahr das Personal, damit die eingesetzten Elektrobusse auch bei niedrigen Temperaturen zuverlässig verfügbar sind.",
  "Die Verkehrsplanung zählt im ersten Monat täglich die Zustiege und wertet die Daten anschließend gemeinsam mit den beteiligten Gemeinden aus.",
  "Fahrgäste können ihre Rückmeldungen während des Probebetriebs schriftlich einreichen oder bei einer öffentlichen Sprechstunde im Rathaus abgeben.",
  "Die Anbindung des Gewerbegebiets soll vor allem Beschäftigten aus dem Umland den Weg zum Arbeitsplatz ohne eigenes Auto ermöglichen.",
  "Wegen einer Baustelle am Nordring beginnt der Betrieb auf einem Teilabschnitt zunächst mit einer Umleitung über den Bahnhof.",
  "Der Fahrgastbeirat empfahl eine bessere Beschilderung an den Übergängen zwischen Bussteigen und Bahnsteigen, um das Umsteigen verständlicher zu machen.",
  "Mit dem Beschluss sind auch feste Ruhezeiten für die Fahrerinnen und Fahrer an den Endhaltestellen erstmals schriftlich festgelegt.",
  "Das Nahverkehrsunternehmen wird den Zeitplan nach einem halben Jahr prüfen und bei größeren Abweichungen erneut mit dem Ausschuss beraten.",
  "Die neuen Abfahrtstafeln informieren mobilitätseingeschränkte Reisende außerdem in Echtzeit, wenn eine Haltestelle vorübergehend mit einem anderen Bus bedient wird.",
  "Bis zum regulären Start kennzeichnet die Leitstelle die Haltepunkte auf den bestehenden Linienplänen gesondert, um unnötige Wartezeiten zu vermeiden.",
  "Die Ergebnisse des Betriebsversuchs sollen im kommenden Winter als öffentlich zugänglicher Bericht einschließlich der Kostenentwicklung vorgelegt werden.",
].join(" ");

describe("live article detail", () => {
  it("adds distinct, bounded detail when the primary source has enough material", () => {
    const original = buildExtractiveArticle(
      [{ title, publisher: "Stadtblatt", content: story, url: "https://example.org/stadt" }],
      "Verkehr",
    );
    const detail = buildLiveArticleDetail({ title, summarySnippet, content: story }, []);
    const shown = [detail.summary, ...detail.context].join(" ");
    expect(detail.context.length).toBeGreaterThan(3);
    expect(detail.limitedSource).toBe(false);
    expect(shown.split(/\s+/).length).toBeGreaterThan(
      (original.summary + " " + original.background).split(/\s+/).length,
    );
    expect(shown.split(/\s+/).length).toBeLessThanOrEqual(130);
    expect(detail.context.every((sentence) => story.includes(sentence))).toBe(true);
    expect(new Set(detail.context).size).toBe(detail.context.length);
  });

  it("shows a real legacy RSS teaser and no invented background when extraction fails", () => {
    const teaser = "Im Norden ergänzt die Stadt mehrere Buslinien";
    const detail = buildLiveArticleDetail({ title, summarySnippet: teaser, content: "" }, []);
    expect(detail.summary).toBe(teaser);
    expect(detail.context).toEqual([]);
    expect(detail.limitedSource).toBe(true);
  });

  it("does not turn a bare headline into a repeated summary", () => {
    const detail = buildLiveArticleDetail({ title, summarySnippet: title, content: title }, []);
    expect(detail.summary).toBe("");
    expect(detail.context).toEqual([]);
  });

  it("adds only attributable and non-repeated excerpts from related reports", () => {
    const extra = "Die Tarife und der Preis für das Monatsticket bleiben laut Verkehrsverbund unverändert.";
    const detail = buildLiveArticleDetail({ title, summarySnippet, content: summarySnippet }, [
      { id: 1, title: "Mehr Busse für nördliche Stadtteile", summarySnippet: summarySnippet + " " + extra },
      { id: 2, title: "Neue Busverbindungen angekündigt", summarySnippet: extra },
      { id: 3, title: "Bericht zur neuen Buslinie", summarySnippet: "Jetzt abonnieren und alle aktuellen Meldungen in unserer App lesen." },
    ]);
    expect([...detail.relatedExcerpts]).toEqual([[1, extra]]);
  });
});

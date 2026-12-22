/**
 * Pull seitenweise: PostgREST schneidet Antworten still beim Server-Limit ab.
 * Geprueft wird das echte Verhalten von alleZeilen() mit einem Fake-Client.
 */

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { alleZeilen } from "../js/sync.js";

// Fake, der wirklich filtert, sortiert und begrenzt (plus Server-Limit).
function fakeClient(zeilen, { serverLimit = Infinity, fehlerAbAbfrage = 0 } = {}) {
  const client = {
    abfragen: 0,
    from() {
      let order, limit = Infinity, gt;
      const q = {
        select: () => q,
        order: (spalte) => ((order = spalte), q),
        limit: (n) => ((limit = n), q),
        gt: (spalte, wert) => ((gt = [spalte, wert]), q),
        then(resolve, reject) {
          client.abfragen += 1;
          if (client.abfragen === fehlerAbAbfrage) {
            return Promise.resolve({ data: null, error: new Error("Seite kaputt") }).then(resolve, reject);
          }
          let data = gt ? zeilen.filter((z) => z[gt[0]] > gt[1]) : [...zeilen];
          if (order) data.sort((a, b) => (a[order] < b[order] ? -1 : 1));
          data = data.slice(0, Math.min(limit, serverLimit));
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return q;
    },
  };
  return client;
}

const testZeilen = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: `z${String(n - i).padStart(5, "0")}` }));

test("2500 Zeilen kommen vollstaendig an", async () => {
  const sb = fakeClient(testZeilen(2500));
  const zeilen = await alleZeilen(sb, "lagerbewegungen");
  assert.equal(zeilen.length, 2500);
  assert.equal(new Set(zeilen.map((z) => z.id)).size, 2500);
  assert.equal(sb.abfragen, 4);
});

test("Server-Limit 300 kleiner als die Seitengroesse liefert trotzdem alles", async () => {
  const zeilen = await alleZeilen(fakeClient(testZeilen(1000), { serverLimit: 300 }), "positionen");
  assert.equal(new Set(zeilen.map((z) => z.id)).size, 1000);
});

test("Fehler auf Seite 2 wirft", async () => {
  const sb = fakeClient(testZeilen(2500), { fehlerAbAbfrage: 2 });
  await assert.rejects(alleZeilen(sb, "positionen"), /Seite kaputt/);
});

// Geschaeftslogik der Tablet-Kasse - Pendant zu kiosk/repository.py.
// Seit Runde 43 deckt das Tablet denselben Funktionsumfang wie die
// Windows-App ab: Verkauf + automatischer Warenausgang, Storno,
// Kassensturz, Schiedsrichter-Auszahlungen, Bargeld-Einzahlungen, die
// uebrige Warenwirtschaft (Wareneingang/Korrektur/Inventur/Abschreibungen/
// Beleg-Foto), Produktverwaltung, Benutzerverwaltung sowie Auswertung/
// Monatsabrechnung (Drucken laeuft auf dem Tablet ueber den Browser-Druck
// statt Qt, siehe main.js druckenOeffnen()). Vorher waren diese Bereiche
// bewusst der Windows-App vorbehalten (siehe Projekt-Status-Dokument,
// Runde 43 - "Tablet um Windows-Funktionen erweitern").
//
// Wie am Rechner sind Kassiervorgaenge, Positionen, Lagerbewegungen,
// Kassenstuerze, Schiedsrichter-Auszahlungen und Bargeld-Einzahlungen
// unveraenderliche Ereignisse: sie werden nur angelegt, nie nachtraeglich
// veraendert oder geloescht. Ein Storno legt einen neuen, gegenlaeufigen
// Vorgang an statt den Original-Vorgang zu veraendern. Produkte/Benutzer
// sind (wie am Rechner) per Audit-Trail-Prinzip nie hart loeschbar, nur
// deaktivierbar (Benutzer zusaetzlich wieder aktivierbar).

import { getAll, get, put, geraetId, jetzt, neueId } from "./db.js";
import {
  GERAET_NAME,
  PFAND_RUECKGABE_PRODUKT_ID,
  VERANSTALTUNGEN,
  MWST_SAETZE,
  KASSENSTURZ_STICHTAG,
  NACHBESTELLUNG_KASSE_STICHTAG,
  KASSENSTURZ_GRUNDBESTAND,
  KASSENSTURZ_VERANSTALTUNG_GESAMT,
} from "./config.js";
import { rund2, mwstBetrag, lokalerMonat } from "./format.js";
import { pinPruefen, pinHashen } from "./auth.js";

// ---------------------------------------------------------------------
// Produkte - seit Runde 43 auch auf dem Tablet verwaltbar (Pendant zu
// repository.produkt_anlegen/produkt_aktualisieren/produkt_deaktivieren).
// Wie am Rechner: nie hart loeschen, nur deaktivieren (Audit-Trail-
// Prinzip) - dafuer gibt es bewusst KEINE produktAktivieren()-Funktion,
// analog zur Windows-App.
// ---------------------------------------------------------------------

export async function listeProdukte(nurAktive = true) {
  const alle = await getAll("produkte");
  const gefiltert = nurAktive ? alle.filter((p) => p.aktiv) : alle;
  return gefiltert.sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Das feste Pseudo-Produkt fuer die Ein-Klick-Pfandrückgabe (siehe
// PFAND_RUECKGABE_PRODUKT_ID in config.js). undefined, falls es lokal noch
// nicht synchronisiert wurde.
export async function pfandPauschalProdukt() {
  return get("produkte", PFAND_RUECKGABE_PRODUKT_ID);
}

export async function produktAnlegen(
  name, kategorie, mwstSatz, einkaufspreis, verkaufspreis, helferpreis, pfandBetrag, benutzerName
) {
  const id = neueId();
  const gid = await geraetId();
  await put("produkte", {
    id,
    name: (name || "").trim(),
    kategorie,
    mwst_satz: mwstSatz,
    einkaufspreis: rund2(einkaufspreis || 0),
    verkaufspreis: rund2(verkaufspreis || 0),
    helferpreis: helferpreis == null ? rund2(verkaufspreis || 0) : rund2(helferpreis),
    pfand_betrag: rund2(pfandBetrag || 0),
    aktiv: true,
    aktualisiert_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
  return id;
}

export async function produktAktualisieren(
  produktId, name, kategorie, mwstSatz, einkaufspreis, verkaufspreis, helferpreis, pfandBetrag
) {
  const produkt = await get("produkte", produktId);
  if (!produkt) throw new Error("Produkt nicht gefunden.");
  const gid = await geraetId();
  await put("produkte", {
    ...produkt,
    name: (name || "").trim(),
    kategorie,
    mwst_satz: mwstSatz,
    einkaufspreis: rund2(einkaufspreis || 0),
    verkaufspreis: rund2(verkaufspreis || 0),
    helferpreis: helferpreis == null ? rund2(verkaufspreis || 0) : rund2(helferpreis),
    pfand_betrag: rund2(pfandBetrag || 0),
    aktualisiert_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

export async function produktDeaktivieren(produktId) {
  const produkt = await get("produkte", produktId);
  if (!produkt) throw new Error("Produkt nicht gefunden.");
  const gid = await geraetId();
  await put("produkte", {
    ...produkt,
    aktiv: false,
    aktualisiert_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

export { MWST_SAETZE };

// ---------------------------------------------------------------------
// Benutzer - seit Runde 43 auch auf dem Tablet verwaltbar (Pendant zu
// repository.benutzer_anlegen/benutzer_aktualisieren/benutzer_pin_setzen/
// benutzer_deaktivieren/benutzer_aktivieren). Die Regel "mindestens ein
// aktiver Administrator" wird - wie am Rechner - NICHT hier im Backend
// erzwungen, sondern in main.js vor dem Aufruf geprueft (siehe
// anzahlAktiveAdmins unten).
// ---------------------------------------------------------------------

export async function listeBenutzer(nurAktive = true) {
  const alle = await getAll("benutzer");
  const gefiltert = nurAktive ? alle.filter((b) => b.aktiv) : alle;
  return gefiltert.sort((a, b) => a.name.localeCompare(b.name, "de"));
}

export async function anzahlAktiveAdmins(ausserId = null) {
  const alle = await getAll("benutzer");
  return alle.filter((b) => b.aktiv && b.ist_admin && b.id !== ausserId).length;
}

export async function benutzerAnmelden(benutzerId, pin) {
  const b = await get("benutzer", benutzerId);
  if (!b || !b.aktiv) return null;
  const ok = await pinPruefen(pin, b.pin_hash, b.pin_salt);
  return ok ? b : null;
}

export async function benutzerAnlegen(name, pin, istAdmin) {
  const { hash, salt } = await pinHashen(pin);
  const id = neueId();
  const gid = await geraetId();
  const jetztIso = jetzt();
  await put("benutzer", {
    id,
    name: (name || "").trim(),
    pin_hash: hash,
    pin_salt: salt,
    ist_admin: !!istAdmin,
    aktiv: true,
    erstellt_am: jetztIso,
    aktualisiert_am: jetztIso,
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
  return id;
}

export async function benutzerAktualisieren(benutzerId, name, istAdmin) {
  const benutzer = await get("benutzer", benutzerId);
  if (!benutzer) throw new Error("Benutzer nicht gefunden.");
  const gid = await geraetId();
  await put("benutzer", {
    ...benutzer,
    name: (name || "").trim(),
    ist_admin: !!istAdmin,
    aktualisiert_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

export async function benutzerPinSetzen(benutzerId, neuerPin) {
  const benutzer = await get("benutzer", benutzerId);
  if (!benutzer) throw new Error("Benutzer nicht gefunden.");
  const { hash, salt } = await pinHashen(neuerPin);
  const gid = await geraetId();
  await put("benutzer", {
    ...benutzer,
    pin_hash: hash,
    pin_salt: salt,
    aktualisiert_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

export async function benutzerDeaktivieren(benutzerId) {
  const benutzer = await get("benutzer", benutzerId);
  if (!benutzer) throw new Error("Benutzer nicht gefunden.");
  const gid = await geraetId();
  await put("benutzer", {
    ...benutzer,
    aktiv: false,
    aktualisiert_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

export async function benutzerAktivieren(benutzerId) {
  const benutzer = await get("benutzer", benutzerId);
  if (!benutzer) throw new Error("Benutzer nicht gefunden.");
  const gid = await geraetId();
  await put("benutzer", {
    ...benutzer,
    aktiv: true,
    aktualisiert_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

// ---------------------------------------------------------------------
// Lagerbewegungen - urspruenglich nur der automatische Warenausgang beim
// Verkauf sowie die Korrektur-Gegenbuchung bei einem Storno (Pendant zu
// repository._lagerbewegung_erfassen); seit den erweiterten
// Nachbestellungen (siehe unten) bucht das Tablet darueber auch echte
// Wareneingaenge, optional mit Preis/MwSt.-Satz - deshalb jetzt exportiert
// und mit denselben optionalen Preis-Parametern wie am Rechner.
// ---------------------------------------------------------------------

export async function lagerbewegungErfassen(
  produktId,
  typ,
  menge,
  kommentar,
  benutzerName,
  gid,
  einzelpreis = null,
  mwstSatz = null,
  belegPfad = null,
  istAbschreibung = false,
  abschreibungGrund = null,
  stornoVon = null
) {
  const id = neueId();
  await put("lagerbewegungen", {
    id,
    produkt_id: produktId,
    typ,
    menge,
    datum: jetzt(),
    kommentar,
    beleg_pfad: belegPfad,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    einzelpreis,
    mwst_satz: mwstSatz,
    benutzer: benutzerName,
    // Runde 43: Abschreibungen (siehe kiosk/repository.py, Runde 42) -
    // ist_abschreibung/abschreibung_grund/storno_von sind bei einer
    // normalen Buchung immer false/null/null.
    ist_abschreibung: !!istAbschreibung,
    abschreibung_grund: abschreibungGrund,
    storno_von: stornoVon,
  });
  return id;
}

// ---------------------------------------------------------------------
// Kassiervorgaenge (Verkauf + Bezahlen + Storno) - Pendant zu
// repository.kassiervorgang_abschliessen / vorgang_stornieren
// ---------------------------------------------------------------------

// warenkorb: Liste von {produktId, name, menge, einzelpreis, einkaufspreis,
// mwstSatz, istHelferpreis, pfandBetrag, istPfandrueckgabe}. pfandBetrag
// (pro Stueck, 0 falls kein Pfand) fliesst mit in den Gesamtbetrag ein -
// das Pfand landet real in der Kasse und muss beim Kassensturz genauso
// mitgezaehlt werden wie der eigentliche Warenerloes (Pendant zu
// repository.kassiervorgang_abschliessen). Eine Pfandrueckgabe-Position
// (istPfandrueckgabe = true, siehe main.js "Pfand zurueckgeben"-Knopf) hat
// einzelpreis = 0 und einen NEGATIVEN pfandBetrag - sie mindert den
// Gesamtbetrag dadurch automatisch, ohne dass an dieser Berechnung etwas
// geaendert werden musste. Sie bucht bewusst KEINEN Warenausgang: das
// Zurueckbringen einer leeren Flasche ist kein Lagerbestands-Ereignis fuer
// das Getraenk, sondern eine reine Bargeld-Rueckzahlung.
// Runde 59: optionaler Parameter deckelId = Buchung auf einen Bierdeckel
// (anschreiben, spaeter bezahlen). Dann gegeben = rueckgeld = 0, keine
// Pruefung "gegeben >= Summe"; Erloes/MwSt./Lager/Pfand zaehlen sofort,
// das Kassensturz-Soll aber nicht (siehe kassensturzGesamtVorschau).
export async function kassiervorgangAbschliessen(
  veranstaltung,
  warenkorb,
  gegeben,
  benutzerName,
  deckelId = null
) {
  if (!warenkorb.length) throw new Error("Warenkorb ist leer.");
  if (deckelId) {
    // Runde 60: Auf Deckel gibt es kein Pfand. Pfandrueckgaben gehen nur bar
    // ueber "Bezahlen"; alle anderen Positionen werden pfandfrei (pfand_betrag
    // 0, pfand_erlassen true, sofern sie Pfand hatten) gebucht - unabhaengig
    // vom Haekchen "Pfandmarke vorhanden". Der Warenkorb des Aufrufers bleibt
    // unveraendert (es wird nur eine Kopie angepasst).
    if (warenkorb.some((p) => p.istPfandrueckgabe)) {
      throw new Error("Pfandrückgaben bitte separat bar über „Bezahlen“ abwickeln.");
    }
    warenkorb = warenkorb.map((p) => {
      const hattePfand =
        (p.pfandBetrag || 0) > 0 || (p.pfandBetragOhneErlass || 0) > 0 || !!p.pfandErlassen;
      return hattePfand ? { ...p, pfandBetrag: 0, pfandErlassen: true } : { ...p, pfandBetrag: 0 };
    });
  }
  const gesamtbetrag = rund2(
    warenkorb.reduce((s, p) => s + p.menge * (p.einzelpreis + (p.pfandBetrag || 0)), 0)
  );
  if (deckelId) {
    if (!(await get("deckel", deckelId))) throw new Error("Deckel nicht gefunden.");
    gegeben = 0;
  }
  const rueckgeld = deckelId ? 0 : rund2(gegeben - gesamtbetrag);
  if (rueckgeld < 0) throw new Error("Gegebener Betrag ist kleiner als der Gesamtbetrag.");

  const vorgangId = neueId();
  const datum = jetzt();
  const gid = await geraetId();

  await put("kassiervorgaenge", {
    id: vorgangId,
    datum,
    veranstaltung,
    gesamtbetrag,
    gegeben,
    rueckgeld,
    storno_von: null,
    deckel_id: deckelId || null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });

  for (const position of warenkorb) {
    await put("positionen", {
      id: neueId(),
      vorgang_id: vorgangId,
      produkt_id: position.produktId,
      menge: position.menge,
      einzelpreis: position.einzelpreis,
      einkaufspreis: position.einkaufspreis,
      mwst_satz: position.mwstSatz,
      ist_helferpreis: position.istHelferpreis ? 1 : 0,
      pfand_betrag: position.pfandBetrag || 0,
      ist_pfandrueckgabe: position.istPfandrueckgabe ? 1 : 0,
      // Runde 38 (Feedback #2): Kunde hatte bereits eine bezahlte
      // Pfandmarke - rein informativ, die Geldwirkung steckt schon in
      // pfand_betrag = 0 (siehe warenkorbPfandErlassUmschalten in main.js).
      pfand_erlassen: position.pfandErlassen ? 1 : 0,
      geraet_id: gid,
      synced: false,
      synced_at: null,
    });
    if (position.istPfandrueckgabe) continue;
    await lagerbewegungErfassen(
      position.produktId,
      "Warenausgang",
      -position.menge,
      deckelId ? `Verkauf auf Deckel (${veranstaltung})` : `Verkauf (${veranstaltung})`,
      benutzerName,
      gid
    );
  }
  return { vorgangId, gesamtbetrag, rueckgeld };
}

export async function letzteVorgaenge(limit = 30) {
  const alle = await getAll("kassiervorgaenge");
  return alle.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

export async function positionenFuerVorgang(vorgangId) {
  const alle = await getAll("positionen");
  return alle.filter((p) => p.vorgang_id === vorgangId);
}

export async function vorgangIstStorniert(vorgangId) {
  const alle = await getAll("kassiervorgaenge");
  return alle.some((v) => v.storno_von === vorgangId);
}

export async function vorgangStornieren(vorgangId, benutzerName, kommentar = null) {
  const vorgang = await get("kassiervorgaenge", vorgangId);
  if (!vorgang) throw new Error("Vorgang nicht gefunden.");
  if (vorgang.storno_von) throw new Error("Ein Storno-Vorgang kann nicht erneut storniert werden.");
  if (await vorgangIstStorniert(vorgangId)) {
    throw new Error("Dieser Vorgang wurde bereits storniert.");
  }

  const positionen = await positionenFuerVorgang(vorgangId);
  const stornoId = neueId();
  const datum = jetzt();
  const gid = await geraetId();

  await put("kassiervorgaenge", {
    id: stornoId,
    datum,
    veranstaltung: vorgang.veranstaltung,
    gesamtbetrag: -vorgang.gesamtbetrag,
    gegeben: null,
    rueckgeld: null,
    storno_von: vorgangId,
    deckel_id: vorgang.deckel_id || null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });

  for (const pos of positionen) {
    await put("positionen", {
      id: neueId(),
      vorgang_id: stornoId,
      produkt_id: pos.produkt_id,
      menge: -pos.menge,
      einzelpreis: pos.einzelpreis,
      einkaufspreis: pos.einkaufspreis,
      mwst_satz: pos.mwst_satz,
      ist_helferpreis: pos.ist_helferpreis,
      pfand_betrag: pos.pfand_betrag || 0,
      ist_pfandrueckgabe: pos.ist_pfandrueckgabe || 0,
      pfand_erlassen: pos.pfand_erlassen || 0,
      geraet_id: gid,
      synced: false,
      synced_at: null,
    });
    if (pos.ist_pfandrueckgabe) continue;
    await lagerbewegungErfassen(
      pos.produkt_id,
      "Korrektur",
      pos.menge,
      kommentar || `Storno zu Vorgang ${vorgangId}`,
      benutzerName,
      gid
    );
  }
  return stornoId;
}

// ---------------------------------------------------------------------
// Schiedsrichter-Auszahlungen - Pendant zu
// repository.schiedsrichter_auszahlung_erfassen /
// schiedsrichter_auszahlung_stornieren. Wie ein Kassiervorgang ein
// unveraenderliches Ereignis - eine Korrektur erfolgt ausschliesslich per
// Storno, nie durch Aendern/Loeschen. Mindert das Bargeld in der Kasse
// (siehe Kassensturz-Soll oben), ist aber kein Wareneinsatz.
// ---------------------------------------------------------------------

// Runde 33: kostenlosProduktId/kostenlosMenge sind optional - kostenlose
// Artikel (z.B. Wasser), die zusaetzlich zum/statt des Bargelds an den
// Schiedsrichter gegeben werden. Bucht automatisch eine Bestandskorrektur
// (typ="Korrektur", wie bei Schwund/Bruch am Rechner) ueber die bereits
// vorhandene lagerbewegungErfassen() - eine bewusste, kleine Ausnahme von
// der oben beschriebenen Regel "uebrige Warenwirtschaft bleibt der
// Windows-App vorbehalten", analog zur bestehenden Ausnahme fuer
// Nachbestellungen. Mindert NICHT das erwartete Bargeld (nur betrag tut
// das) - eine Auszahlung kann daher aus reinem Bargeld, reinen kostenlosen
// Artikeln (betrag=0) oder beidem bestehen; mindestens eines von beidem
// ist erforderlich.
export async function schiedsrichterAuszahlungErfassen(
  veranstaltung,
  betrag,
  mannschaft,
  schiedsrichterName,
  kommentar,
  benutzerName,
  kostenlosProduktId = null,
  kostenlosMenge = null
) {
  const hatKostenloseArtikel = kostenlosProduktId != null && !!kostenlosMenge;
  const betragWert = betrag == null ? 0 : betrag;
  if (betragWert < 0) throw new Error("Betrag darf nicht negativ sein.");
  if (hatKostenloseArtikel && kostenlosMenge <= 0) {
    throw new Error("Menge der kostenlosen Artikel muss größer als 0 sein.");
  }
  if (betragWert <= 0 && !hatKostenloseArtikel) {
    throw new Error("Bitte einen Betrag größer als 0 und/oder kostenlose Artikel angeben.");
  }
  const id = neueId();
  const gid = await geraetId();
  await put("schiedsrichter_auszahlungen", {
    id,
    datum: jetzt(),
    veranstaltung,
    mannschaft: mannschaft || null,
    schiedsrichter_name: schiedsrichterName || null,
    betrag: rund2(betragWert),
    kommentar: kommentar || null,
    storno_von: null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
    kostenlos_produkt_id: hatKostenloseArtikel ? kostenlosProduktId : null,
    kostenlos_menge: hatKostenloseArtikel ? kostenlosMenge : null,
  });
  if (hatKostenloseArtikel) {
    let kbKommentar = "Kostenlose Ausgabe an Schiedsrichter";
    if (mannschaft) kbKommentar += ` (${mannschaft})`;
    if (schiedsrichterName) kbKommentar += ` – ${schiedsrichterName}`;
    await lagerbewegungErfassen(
      kostenlosProduktId, "Korrektur", -kostenlosMenge, kbKommentar, benutzerName, gid
    );
  }
  return id;
}

export async function letzteSchiedsrichterAuszahlungen(limit = 30) {
  const alle = await getAll("schiedsrichter_auszahlungen");
  return alle.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

export async function schiedsrichterAuszahlungIstStorniert(auszahlungId) {
  const alle = await getAll("schiedsrichter_auszahlungen");
  return alle.some((a) => a.storno_von === auszahlungId);
}

// Runde 42: der Kommentar laesst sich - anders als Betrag/Mannschaft/
// kostenlose Artikel - direkt nachtraeglich aendern (analog zu
// feedbackStatusSetzen), da er reine Anmerkung ist, kein Geldbetrag.
export async function schiedsrichterAuszahlungKommentarSetzen(auszahlungId, kommentar) {
  const auszahlung = await get("schiedsrichter_auszahlungen", auszahlungId);
  if (!auszahlung) throw new Error("Auszahlung nicht gefunden.");
  const gid = await geraetId();
  await put("schiedsrichter_auszahlungen", {
    ...auszahlung,
    kommentar: (kommentar || "").trim() || null,
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

export async function schiedsrichterAuszahlungStornieren(auszahlungId, benutzerName, kommentar = null) {
  const auszahlung = await get("schiedsrichter_auszahlungen", auszahlungId);
  if (!auszahlung) throw new Error("Auszahlung nicht gefunden.");
  if (auszahlung.storno_von) throw new Error("Eine Storno-Auszahlung kann nicht erneut storniert werden.");
  if (await schiedsrichterAuszahlungIstStorniert(auszahlungId)) {
    throw new Error("Diese Auszahlung wurde bereits storniert.");
  }
  const stornoId = neueId();
  const gid = await geraetId();
  await put("schiedsrichter_auszahlungen", {
    id: stornoId,
    datum: jetzt(),
    veranstaltung: auszahlung.veranstaltung,
    mannschaft: auszahlung.mannschaft,
    schiedsrichter_name: auszahlung.schiedsrichter_name,
    betrag: -auszahlung.betrag,
    kommentar: kommentar || `Storno zu Auszahlung ${auszahlungId}`,
    storno_von: auszahlungId,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
    // Runde 33: unveraendert uebernommen (nur fuer die Anzeige) - der
    // tatsaechliche Bestand kommt ueber die separate Korrektur-Buchung
    // unten zurueck.
    kostenlos_produkt_id: auszahlung.kostenlos_produkt_id ?? null,
    kostenlos_menge: auszahlung.kostenlos_menge ?? null,
  });
  if (auszahlung.kostenlos_produkt_id && auszahlung.kostenlos_menge) {
    await lagerbewegungErfassen(
      auszahlung.kostenlos_produkt_id,
      "Korrektur",
      auszahlung.kostenlos_menge,
      kommentar || `Storno zu Auszahlung ${auszahlungId} (kostenlose Artikel)`,
      benutzerName,
      gid
    );
  }
  return stornoId;
}

// ---------------------------------------------------------------------
// Bargeld-Einzahlungen - Pendant zu
// repository.bargeld_einzahlung_erfassen / bargeld_einzahlung_stornieren.
// Gegenstueck zu den Schiedsrichter-Auszahlungen oben: erhoeht statt
// mindert das in der Kasse erwartete Bargeld (Kassensturz-Soll), z.B. fuer
// Wechselgeld-Nachschub oder einen Vorschuss fuer den Wareneinkauf. Wie
// dort ein unveraenderliches Ereignis - eine Korrektur erfolgt
// ausschliesslich per Storno, nie durch Aendern/Loeschen.
// ---------------------------------------------------------------------

export async function bargeldEinzahlungErfassen(veranstaltung, betrag, kommentar, benutzerName) {
  if (betrag == null || betrag <= 0) throw new Error("Betrag muss größer als 0 sein.");
  const id = neueId();
  const gid = await geraetId();
  await put("bargeld_einzahlungen", {
    id,
    datum: jetzt(),
    veranstaltung,
    betrag: rund2(betrag),
    kommentar: kommentar || null,
    storno_von: null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return id;
}

export async function letzteBargeldEinzahlungen(limit = 30) {
  const alle = await getAll("bargeld_einzahlungen");
  return alle.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

export async function bargeldEinzahlungIstStorniert(einzahlungId) {
  const alle = await getAll("bargeld_einzahlungen");
  return alle.some((e) => e.storno_von === einzahlungId);
}

export async function bargeldEinzahlungStornieren(einzahlungId, benutzerName, kommentar = null) {
  const einzahlung = await get("bargeld_einzahlungen", einzahlungId);
  if (!einzahlung) throw new Error("Einzahlung nicht gefunden.");
  if (einzahlung.storno_von) throw new Error("Eine Storno-Einzahlung kann nicht erneut storniert werden.");
  if (await bargeldEinzahlungIstStorniert(einzahlungId)) {
    throw new Error("Diese Einzahlung wurde bereits storniert.");
  }
  const stornoId = neueId();
  const gid = await geraetId();
  await put("bargeld_einzahlungen", {
    id: stornoId,
    datum: jetzt(),
    veranstaltung: einzahlung.veranstaltung,
    betrag: -einzahlung.betrag,
    kommentar: kommentar || `Storno zu Einzahlung ${einzahlungId}`,
    storno_von: einzahlungId,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return stornoId;
}

async function bargeldEinzahlungenSumme(veranstaltung, seit) {
  const alle = await getAll("bargeld_einzahlungen");
  const summe = alle
    .filter((e) => e.veranstaltung === veranstaltung && e.datum > seit)
    .reduce((s, e) => s + e.betrag, 0);
  return rund2(summe);
}

// ---------------------------------------------------------------------
// Sonstige Ausgaben - Pendant zu repository.sonstige_ausgabe_erfassen /
// sonstige_ausgabe_stornieren (Runde 27). Allgemeine Kiosk-Ausgaben (z.B.
// Reinigungsmittel, Reparaturen, Material) - AUSDRUECKLICH OHNE Strom,
// dafuer zahlt der Verein nicht. Wie eine Schiedsrichter-Auszahlung ein
// unveraenderliches Ereignis - eine Korrektur erfolgt ausschliesslich per
// Storno, nie durch Aendern/Loeschen.
// ---------------------------------------------------------------------

export async function sonstigeAusgabeErfassen(veranstaltung, betrag, beschreibung, benutzerName) {
  if (betrag == null || betrag <= 0) throw new Error("Betrag muss größer als 0 sein.");
  if (!beschreibung || !beschreibung.trim()) throw new Error("Beschreibung ist erforderlich.");
  const id = neueId();
  const gid = await geraetId();
  await put("sonstige_ausgaben", {
    id,
    datum: jetzt(),
    veranstaltung,
    betrag: rund2(betrag),
    beschreibung: beschreibung.trim(),
    storno_von: null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return id;
}

export async function letzteSonstigeAusgaben(limit = 30) {
  const alle = await getAll("sonstige_ausgaben");
  return alle.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

export async function sonstigeAusgabeIstStorniert(ausgabeId) {
  const alle = await getAll("sonstige_ausgaben");
  return alle.some((a) => a.storno_von === ausgabeId);
}

export async function sonstigeAusgabeStornieren(ausgabeId, benutzerName, kommentar = null) {
  const ausgabe = await get("sonstige_ausgaben", ausgabeId);
  if (!ausgabe) throw new Error("Ausgabe nicht gefunden.");
  if (ausgabe.storno_von) throw new Error("Eine Storno-Ausgabe kann nicht erneut storniert werden.");
  if (await sonstigeAusgabeIstStorniert(ausgabeId)) {
    throw new Error("Diese Ausgabe wurde bereits storniert.");
  }
  const stornoId = neueId();
  const gid = await geraetId();
  await put("sonstige_ausgaben", {
    id: stornoId,
    datum: jetzt(),
    veranstaltung: ausgabe.veranstaltung,
    betrag: -ausgabe.betrag,
    beschreibung: ausgabe.beschreibung,
    storno_von: ausgabeId,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return stornoId;
}

async function sonstigeAusgabenSumme(veranstaltung, seit) {
  const alle = await getAll("sonstige_ausgaben");
  const summe = alle
    .filter((a) => a.veranstaltung === veranstaltung && a.datum > seit)
    .reduce((s, a) => s + a.betrag, 0);
  return rund2(summe);
}

// ---------------------------------------------------------------------
// Bargeld-Entnahmen - Pendant zu repository.bargeld_entnahme_erfassen /
// bargeld_entnahme_stornieren (Runde 27). Dokumentiert, wer Bargeld aus
// der Kasse erhalten hat (Pflichtfeld Empfaenger). WICHTIG: kassensturzId
// nur setzen, wenn diese Entnahme den beim Kassensturz gezaehlten
// Ueberschuss abbildet - eine so verknuepfte Entnahme ist rein informativ
// und mindert das kuenftige Kassensturz-Soll NICHT zusaetzlich, weil dieser
// Ueberschuss bereits ueber den Anfangsbestand-Uebertrag (naechsterStartbetrag)
// aus dem Soll ausgeschlossen ist (siehe kassensturzVorschau/
// bargeldEntnahmenAdhocSumme unten). Nur echte Ad-hoc-Entnahmen zwischen
// zwei Kassenstuerzen (kassensturzId nicht gesetzt) mindern das Soll
// tatsaechlich. Wie eine Schiedsrichter-Auszahlung ein unveraenderliches
// Ereignis - eine Korrektur erfolgt ausschliesslich per Storno.
// ---------------------------------------------------------------------

// Runde 62: Einkaeufe werden nur noch ueber eine Entnahme bezahlt. Mit
// einkauf = {haendler, bonNr, kaufdatum (YYYY-MM-DD)} sind alle drei Angaben
// Pflicht - der Bon wird beim Monatsabschluss zu Hause in die Handkasse
// gebucht. Ohne einkauf bleiben die Spalten null (Pendant zu
// repository._einkauf_angaben_pruefen).
export function einkaufAngabenPruefen(einkauf) {
  if (!einkauf) return { haendler: null, bon_nr: null, kaufdatum: null };
  const haendler = (einkauf.haendler || "").trim();
  const bonNr = (einkauf.bonNr || "").trim();
  const kaufdatum = (einkauf.kaufdatum || "").trim();
  if (!haendler) throw new Error("Bei einem Einkauf ist der Händler erforderlich.");
  if (!bonNr) throw new Error("Bei einem Einkauf ist die Bonnummer erforderlich.");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(kaufdatum);
  const tag = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  if (!tag || tag.getMonth() !== Number(m[2]) - 1 || tag.getDate() !== Number(m[3])) {
    throw new Error("Bei einem Einkauf ist ein gültiges Kaufdatum erforderlich.");
  }
  const heute = new Date();
  heute.setHours(0, 0, 0, 0);
  if (tag > heute) throw new Error("Das Kaufdatum darf nicht in der Zukunft liegen.");
  return { haendler, bon_nr: bonNr, kaufdatum };
}

export async function bargeldEntnahmeErfassen(
  veranstaltung,
  betrag,
  empfaenger,
  kommentar,
  benutzerName,
  kassensturzId = null,
  einkauf = null
) {
  if (betrag == null || betrag <= 0) throw new Error("Betrag muss größer als 0 sein.");
  if (!empfaenger || !empfaenger.trim()) throw new Error("Empfänger ist erforderlich.");
  const bon = einkaufAngabenPruefen(einkauf);
  const id = neueId();
  const gid = await geraetId();
  await put("bargeld_entnahmen", {
    id,
    datum: jetzt(),
    veranstaltung,
    betrag: rund2(betrag),
    empfaenger: empfaenger.trim(),
    kommentar: kommentar || null,
    kassensturz_id: kassensturzId || null,
    storno_von: null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
    haendler: bon.haendler,
    bon_nr: bon.bon_nr,
    kaufdatum: bon.kaufdatum,
  });
  return id;
}

export async function letzteBargeldEntnahmen(limit = 30) {
  const alle = await getAll("bargeld_entnahmen");
  return alle.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

export async function bargeldEntnahmeIstStorniert(entnahmeId) {
  const alle = await getAll("bargeld_entnahmen");
  return alle.some((e) => e.storno_von === entnahmeId);
}

export async function bargeldEntnahmeStornieren(entnahmeId, benutzerName, kommentar = null) {
  const entnahme = await get("bargeld_entnahmen", entnahmeId);
  if (!entnahme) throw new Error("Entnahme nicht gefunden.");
  if (entnahme.storno_von) throw new Error("Eine Storno-Entnahme kann nicht erneut storniert werden.");
  if (await bargeldEntnahmeIstStorniert(entnahmeId)) {
    throw new Error("Diese Entnahme wurde bereits storniert.");
  }
  const stornoId = neueId();
  const gid = await geraetId();
  await put("bargeld_entnahmen", {
    id: stornoId,
    datum: jetzt(),
    veranstaltung: entnahme.veranstaltung,
    betrag: -entnahme.betrag,
    empfaenger: entnahme.empfaenger,
    kommentar: kommentar || `Storno zu Entnahme ${entnahmeId}`,
    kassensturz_id: entnahme.kassensturz_id,
    storno_von: entnahmeId,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
    haendler: entnahme.haendler ?? null,
    bon_nr: entnahme.bon_nr ?? null,
    kaufdatum: entnahme.kaufdatum ?? null,
  });
  return stornoId;
}

// Nur Entnahmen OHNE kassensturzId (echte Ad-hoc-Entnahmen zwischen zwei
// Kassenstuerzen) - siehe bargeldEntnahmeErfassen fuer die Begruendung,
// warum an einen Kassensturz gekoppelte Entnahmen hier bewusst NICHT
// mitgezaehlt werden (sonst Doppelzaehlung mit dem bereits per
// Anfangsbestand-Uebertrag ausgeschlossenen Ueberschuss).
async function bargeldEntnahmenAdhocSumme(veranstaltung, seit) {
  const alle = await getAll("bargeld_entnahmen");
  const summe = alle
    .filter((e) => e.veranstaltung === veranstaltung && e.datum > seit && !e.kassensturz_id)
    .reduce((s, e) => s + e.betrag, 0);
  return rund2(summe);
}

// ---------------------------------------------------------------------
// Lieferanten-Pfand (Nachbestellungen) - Pendant zu den entsprechenden
// repository.py-Funktionen. Pfand, das beim Nachbestellen von Getraenken
// beim Haendler bezahlt bzw. von ihm zurueckerhalten wird - bewusst
// getrennt vom Kunden-Pfand am Kiosk und ohne Kassenzuordnung (anders als
// bargeld_einzahlungen), da es nicht Teil des Kassenbestands ist. Nur fuer
// Administratoren nutzbar (siehe main.js). Wie Bargeld-Einzahlungen ein
// unveraenderliches Ereignis - eine Korrektur erfolgt ausschliesslich per
// Storno, nie durch Aendern/Loeschen.
// ---------------------------------------------------------------------

// positionen: optionale Liste von {produktId, menge, einzelpreis, mwstSatz,
// pfandBezahlt, pfandErhalten} - die nachbestellten Produkte (Getraenke UND
// Speisen), analog zu repository.lieferanten_pfand_erfassen. einzelpreis
// (Netto-Preis pro Stueck), mwstSatz und pfandBezahlt/pfandErhalten
// (jeweils PRO STUECK, Runde 32) sind optional; fuer jede Position mit
// menge > 0 wird zusaetzlich ein echter Wareneingang gebucht (siehe
// lagerbewegungErfassen oben) - der Warenbestand aktualisiert sich dadurch
// direkt. bezahlt/erhalten hier sind bereits die GESAMTSUMME inkl. eines
// etwaigen Pfand-Anteils aus den Positionen (der Aufrufer in main.js
// rechnet Positions-Pfand * Menge bereits mit ein) - diese Funktion
// speichert das Positions-Pfand nur zusaetzlich (pro Stueck) fuer die
// Anzeige je Produkt.
export async function lieferantenPfandErfassen(
  bezahlt,
  erhalten,
  kommentar,
  benutzerName,
  positionen = []
) {
  bezahlt = rund2(bezahlt || 0);
  erhalten = rund2(erhalten || 0);
  positionen = (positionen || []).filter((p) => p.menge);
  if (bezahlt === 0 && erhalten === 0 && positionen.length === 0) {
    throw new Error(
      "Bitte mindestens einen Betrag (bezahlt/zurückerhalten) oder eine " +
        "Produktposition angeben."
    );
  }
  const id = neueId();
  const gid = await geraetId();
  await put("lieferanten_pfand", {
    id,
    datum: jetzt(),
    bezahlt,
    erhalten,
    kommentar: kommentar || null,
    storno_von: null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  for (const position of positionen) {
    await put("nachbestellung_positionen", {
      id: neueId(),
      nachbestellung_id: id,
      produkt_id: position.produktId,
      menge: position.menge,
      einzelpreis: position.einzelpreis ?? null,
      mwst_satz: position.mwstSatz ?? null,
      pfand_bezahlt: position.pfandBezahlt ?? null,
      pfand_erhalten: position.pfandErhalten ?? null,
      geraet_id: gid,
      synced: false,
      synced_at: null,
    });
    await lagerbewegungErfassen(
      position.produktId,
      "Wareneingang",
      position.menge,
      kommentar || "Nachbestellung",
      benutzerName,
      gid,
      position.einzelpreis ?? null,
      position.mwstSatz ?? null
    );
  }
  return id;
}

export async function letzteLieferantenPfandEintraege(limit = 30) {
  const alle = await getAll("lieferanten_pfand");
  return alle.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

export async function nachbestellungPositionen(nachbestellungId) {
  const alle = await getAll("nachbestellung_positionen");
  return alle.filter((p) => p.nachbestellung_id === nachbestellungId);
}

export async function lieferantenPfandIstStorniert(eintragId) {
  const alle = await getAll("lieferanten_pfand");
  return alle.some((e) => e.storno_von === eintragId);
}

export async function lieferantenPfandStornieren(eintragId, benutzerName, kommentar = null) {
  const eintrag = await get("lieferanten_pfand", eintragId);
  if (!eintrag) throw new Error("Eintrag nicht gefunden.");
  if (eintrag.storno_von) throw new Error("Ein Storno-Eintrag kann nicht erneut storniert werden.");
  if (await lieferantenPfandIstStorniert(eintragId)) {
    throw new Error("Dieser Eintrag wurde bereits storniert.");
  }
  const positionen = await nachbestellungPositionen(eintragId);
  const stornoId = neueId();
  const gid = await geraetId();
  const stornoKommentar = kommentar || `Storno zu Nachbestellung ${eintragId}`;
  await put("lieferanten_pfand", {
    id: stornoId,
    datum: jetzt(),
    bezahlt: -eintrag.bezahlt,
    erhalten: -eintrag.erhalten,
    kommentar: stornoKommentar,
    storno_von: eintragId,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  for (const position of positionen) {
    await put("nachbestellung_positionen", {
      id: neueId(),
      nachbestellung_id: stornoId,
      produkt_id: position.produkt_id,
      menge: -position.menge,
      einzelpreis: position.einzelpreis,
      mwst_satz: position.mwst_satz,
      pfand_bezahlt: position.pfand_bezahlt ?? null,
      pfand_erhalten: position.pfand_erhalten ?? null,
      geraet_id: gid,
      synced: false,
      synced_at: null,
    });
    // Runde 5 Schritt 5.1: Stornierung als negativer Wareneingang buchen
    // (nicht als Korrektur), damit Wareneinkauf und Vorsteuer korrekt sinken.
    // Mit denselben Preisangaben wie die Originalposition, sodass sich beide
    // aufheben (negative Menge x Einkaufspreis = Gegenbuchung).
    await lagerbewegungErfassen(
      position.produkt_id,
      "Wareneingang",
      -position.menge,
      stornoKommentar,
      benutzerName,
      gid,
      position.einzelpreis,
      position.mwst_satz
    );
  }
  return stornoId;
}

// Runde 58: Bar aus der Kiosk-Kasse bezahlter Betrag einer Nachbestellung -
// Pendant zu repository._nachbestellung_barbetrag_sql: Warenwert brutto (je
// Position Menge x Netto-Stueckpreis x (1 + MwSt.), auf den Cent gerundet)
// + Pfand bezahlt - Pfand zurueckerhalten. Stornos gehen automatisch negativ
// ein (negierte Menge bzw. Pfandbetraege der Gegenbuchung).
function barbetragAusPositionen(eintrag, positionen) {
  let summe = (eintrag.bezahlt || 0) - (eintrag.erhalten || 0);
  for (const p of positionen) {
    summe += rund2(p.menge * (p.einzelpreis || 0) * (1 + (p.mwst_satz || 0) / 100));
  }
  return rund2(summe);
}

export async function nachbestellungBarbetrag(eintragId) {
  const eintrag = await get("lieferanten_pfand", eintragId);
  if (!eintrag) return 0;
  return barbetragAusPositionen(eintrag, await nachbestellungPositionen(eintragId));
}

// Summe der seit `seit` bar bezahlten Nachbestellungen fuer das
// Kassensturz-Soll. Es zaehlen nur Nachbestellungen ab
// NACHBESTELLUNG_KASSE_STICHTAG, und ein Storno nur, wenn die stornierte
// Nachbestellung selbst ab dem Stichtag erfasst wurde (aeltere Einkaeufe
// wurden nie automatisch abgezogen, ihr Storno darf das Soll nicht erhoehen).
async function nachbestellungenBarSummeGesamt(seit) {
  const alle = await getAll("lieferanten_pfand");
  const jeId = new Map(alle.map((e) => [e.id, e]));
  const allePositionen = await getAll("nachbestellung_positionen");
  let summe = 0;
  for (const e of alle) {
    if (!(e.datum > seit)) continue;
    const bezug = e.storno_von ? jeId.get(e.storno_von) : e;
    const bezugsDatum = bezug ? bezug.datum : e.datum;
    if (bezugsDatum < NACHBESTELLUNG_KASSE_STICHTAG) continue;
    const positionen = allePositionen.filter((p) => p.nachbestellung_id === e.id);
    summe += barbetragAusPositionen(e, positionen);
  }
  return rund2(summe);
}

// Runde 58: Werte einer Nachbestellung zum Vorbelegen des Formulars
// ("Korrigieren"). Positionen behalten ihren exakten Netto-Stueckpreis,
// sodass eine unveraenderte Korrektur centgenau denselben Betrag ergibt.
export async function nachbestellungKorrekturVorlage(eintragId) {
  const eintrag = await get("lieferanten_pfand", eintragId);
  if (!eintrag) throw new Error("Eintrag nicht gefunden.");
  const positionen = await nachbestellungPositionen(eintragId);
  let posBezahlt = 0;
  let posErhalten = 0;
  const ergebnis = positionen.map((p) => {
    posBezahlt += (p.pfand_bezahlt || 0) * p.menge;
    posErhalten += (p.pfand_erhalten || 0) * p.menge;
    return {
      produktId: p.produkt_id,
      menge: p.menge,
      einzelpreis: p.einzelpreis ?? null,
      mwstSatz: p.einzelpreis ? p.mwst_satz : null,
      preisBrutto: p.einzelpreis ? p.einzelpreis * (1 + (p.mwst_satz || 0) / 100) : 0,
      pfandBezahlt: p.pfand_bezahlt || null,
      pfandErhalten: p.pfand_erhalten || null,
    };
  });
  return {
    id: eintrag.id,
    kommentar: eintrag.kommentar || "",
    sonstigesBezahlt: Math.max(rund2((eintrag.bezahlt || 0) - posBezahlt), 0),
    sonstigesErhalten: Math.max(rund2((eintrag.erhalten || 0) - posErhalten), 0),
    positionen: ergebnis,
  };
}

// Runde 58: "Bearbeiten" = Storno der alten Nachbestellung + Neuerfassung.
// IndexedDB-Schreibvorgaenge laufen hier nicht in einer gemeinsamen
// Transaktion - deshalb wird die Eingabe VOR dem Storno geprueft, damit eine
// leere Korrektur die alte Buchung nicht storniert.
export async function nachbestellungKorrigieren(
  eintragId,
  bezahlt,
  erhalten,
  kommentar,
  benutzerName,
  positionen = []
) {
  const gefiltert = (positionen || []).filter((p) => p.menge);
  if (rund2(bezahlt || 0) === 0 && rund2(erhalten || 0) === 0 && gefiltert.length === 0) {
    throw new Error(
      "Bitte mindestens einen Betrag (bezahlt/zurückerhalten) oder eine " +
        "Produktposition angeben."
    );
  }
  await lieferantenPfandStornieren(
    eintragId,
    benutzerName,
    `Korrektur: Storno zu Nachbestellung ${eintragId}`
  );
  return lieferantenPfandErfassen(bezahlt, erhalten, kommentar, benutzerName, gefiltert);
}

// ---------------------------------------------------------------------
// Kassensturz (mit explizitem Anfangsbestand / Wechselgeld) - Pendant zu
// repository.letzter_kassensturz / kassensturz_vorschau /
// kassensturz_durchfuehren
// ---------------------------------------------------------------------

export async function letzterKassensturz(veranstaltung) {
  const alle = await getAll("kassenstuerze");
  const passende = alle
    .filter((k) => k.veranstaltung === veranstaltung)
    .sort((a, b) => (a.datum < b.datum ? 1 : -1));
  return passende[0] ?? null;
}

async function schiedsrichterAuszahlungenSumme(veranstaltung, seit) {
  const alle = await getAll("schiedsrichter_auszahlungen");
  const summe = alle
    .filter((a) => a.veranstaltung === veranstaltung && a.datum > seit)
    .reduce((s, a) => s + a.betrag, 0);
  return rund2(summe);
}

export async function kassensturzVorschau(veranstaltung) {
  const letzter = await letzterKassensturz(veranstaltung);
  const anfangsbestand = letzter ? letzter.naechster_startbetrag : 0.0;
  const seit = letzter ? letzter.datum : "0000-01-01T00:00:00+00:00";

  const alleVorgaenge = await getAll("kassiervorgaenge");
  const einnahmen = rund2(
    alleVorgaenge
      // Runde 59: Deckel-Buchungen sind kein Bargeld in der Kasse.
      .filter((v) => v.veranstaltung === veranstaltung && v.datum > seit && !v.deckel_id)
      .reduce((s, v) => s + v.gesamtbetrag, 0)
  );
  const auszahlungen = await schiedsrichterAuszahlungenSumme(veranstaltung, seit);
  const sonstigeAusgaben = await sonstigeAusgabenSumme(veranstaltung, seit);
  const einzahlungen = await bargeldEinzahlungenSumme(veranstaltung, seit);
  const entnahmen = await bargeldEntnahmenAdhocSumme(veranstaltung, seit);

  return {
    istErsterKassensturz: letzter === null,
    anfangsbestand: rund2(anfangsbestand),
    einnahmen,
    auszahlungen,
    sonstigeAusgaben,
    einzahlungen,
    entnahmen,
    soll: rund2(
      anfangsbestand + einnahmen - auszahlungen - sonstigeAusgaben + einzahlungen - entnahmen
    ),
  };
}

export async function kassensturzDurchfuehren(
  veranstaltung,
  gezaehlterBetrag,
  naechsterStartbetrag,
  anfangsbestandOverride,
  benutzerName
) {
  const vorschau = await kassensturzVorschau(veranstaltung);
  const anfangsbestand = anfangsbestandOverride ?? vorschau.anfangsbestand;
  const soll = rund2(
    anfangsbestand + vorschau.einnahmen - vorschau.auszahlungen - vorschau.sonstigeAusgaben
      + vorschau.einzahlungen - vorschau.entnahmen
  );
  const differenz = rund2(gezaehlterBetrag - soll);
  const ksId = neueId();
  const gid = await geraetId();

  await put("kassenstuerze", {
    id: ksId,
    datum: jetzt(),
    veranstaltung,
    anfangsbestand,
    erwarteter_betrag: soll,
    gezaehlter_betrag: gezaehlterBetrag,
    differenz,
    naechster_startbetrag: naechsterStartbetrag,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return { ksId, soll, differenz };
}

// Runde 52: EIN kombinierter Kassensturz fuer DIE EINE physische Geldkasse.
// Jugend/Senioren ist rein eine Buchungs-Kategorie fuer Erloes/Gewinn-Aufteilung.
// WICHTIG: anfangsbestand und seit kommen aus verschiedenen Quellen:
// - anfangsbestand: aus der letzten "Gesamt"-Zeile oder KASSENSTURZ_GRUNDBESTAND
//   (neue Zahlweise, logisch konsistent).
// - seit: aus der LETZTEN ZAEHLUNG UEBERHAUPT (MAX(datum), ohne Filter).
//   Sonst wuerden Einnahmen zwischen der letzten alten Zaehlung und dem
//   Stichtag aus jeder Abrechnung herausfallen, obwohl das Geld in der
//   physischen Kasse liegt. Nur bei leerer Tabelle wird der Stichtag ein Rueckfall.
//
// kassen enthaelt nur die Einnahmen je Abteilung (erloes_netto, informativ,
// fuer die Gewinnaufteilung), OHNE Anfangsbestand und ohne Bargeldwerte.
export async function kassensturzGesamtVorschau() {
  const letzterGesamt = await letzterKassensturzGesamt();
  const anfangsbestand = letzterGesamt
    ? letzterGesamt.naechster_startbetrag
    : KASSENSTURZ_GRUNDBESTAND;

  // seit: letzter Zeitpunkt aus der Kassensturz-Tabelle UEBERHAUPT
  // (unabhaengig von Veranstaltung oder Stichtag), damit Einnahmen zwischen
  // der letzten alten Zaehlung und dem Stichtag nicht verloren gehen.
  // Nur wenn die Tabelle leer ist, wird der Stichtag ein Rueckfall.
  const alle = await getAll("kassenstuerze");
  let seit = KASSENSTURZ_STICHTAG;
  if (alle.length > 0) {
    // Finde die maximale (neueste) Datum
    let max = alle[0].datum;
    for (const k of alle) {
      if (k.datum > max) max = k.datum;
    }
    seit = max;
  }

  // Einnahmen, Auszahlungen, Ausgaben, Einzahlungen, Entnahmen (seit der letzten Zaehlung)
  const alleVorgaenge = await getAll("kassiervorgaenge");
  let gesamtEinnahmen = 0;

  const kassen = [];
  for (const veranstaltung of VERANSTALTUNGEN) {
    const einnahmen = rund2(
      alleVorgaenge
        // Runde 59: Vorgaenge auf Bierdeckel zaehlen nicht zu den Einnahmen.
        .filter((v) => v.veranstaltung === veranstaltung && v.datum > seit && !v.deckel_id)
        .reduce((s, v) => s + v.gesamtbetrag, 0)
    );
    gesamtEinnahmen += einnahmen;
    kassen.push({
      veranstaltung,
      erloes_netto: einnahmen,
    });
  }

  const gesamtAuszahlungen = await schiedsrichterAuszahlungenSummeGesamt(seit);
  const gesamtSonstigeAusgaben = await sonstigeAusgabenSummeGesamt(seit);
  const gesamtEinzahlungen = await bargeldEinzahlungenSummeGesamt(seit);
  const gesamtEntnahmen = await bargeldEntnahmenAdhocSummeGesamt(seit);
  // Runde 58: Nachbestellungen werden bar aus der Kiosk-Kasse bezahlt.
  const gesamtNachbestellungen = await nachbestellungenBarSummeGesamt(seit);
  // Runde 59: Bar-bezahlte Bierdeckel (inkl. Stornos) erhoehen das Soll;
  // Ueberweisung/Ausbuchung nicht. offeneDeckel nur zur Info.
  const gesamtDeckelZahlungen = await deckelZahlungenBarSumme(seit);
  const offeneDeckel = await offeneDeckelGesamt();

  const soll = rund2(
    anfangsbestand +
      gesamtEinnahmen +
      gesamtDeckelZahlungen -
      gesamtAuszahlungen -
      gesamtSonstigeAusgaben +
      gesamtEinzahlungen -
      gesamtEntnahmen -
      gesamtNachbestellungen
  );

  return {
    anfangsbestand: rund2(anfangsbestand),
    seit,
    einnahmen: rund2(gesamtEinnahmen),
    auszahlungen: gesamtAuszahlungen,
    sonstigeAusgaben: gesamtSonstigeAusgaben,
    einzahlungen: gesamtEinzahlungen,
    entnahmen: gesamtEntnahmen,
    nachbestellungen: gesamtNachbestellungen,
    deckelZahlungen: gesamtDeckelZahlungen,
    offeneDeckel,
    soll,
    sollNegativ: soll < 0,
    kassen,
    stand: jetzt(),
  };
}

async function letzterKassensturzGesamt() {
  const alle = await getAll("kassenstuerze");
  const gesamt = alle.filter(
    (k) => k.veranstaltung === KASSENSTURZ_VERANSTALTUNG_GESAMT && k.datum >= KASSENSTURZ_STICHTAG
  );
  if (gesamt.length === 0) return null;
  gesamt.sort((a, b) => (a.datum < b.datum ? 1 : -1));
  return gesamt[0];
}

async function schiedsrichterAuszahlungenSummeGesamt(seit) {
  const alle = await getAll("schiedsrichter_auszahlungen");
  const summe = alle
    .filter((a) => a.datum > seit)
    .reduce((s, a) => s + a.betrag, 0);
  return rund2(summe);
}

async function sonstigeAusgabenSummeGesamt(seit) {
  const alle = await getAll("sonstige_ausgaben");
  const summe = alle
    .filter((a) => a.datum > seit)
    .reduce((s, a) => s + a.betrag, 0);
  return rund2(summe);
}

async function bargeldEinzahlungenSummeGesamt(seit) {
  const alle = await getAll("bargeld_einzahlungen");
  const summe = alle
    .filter((e) => e.datum > seit)
    .reduce((s, e) => s + e.betrag, 0);
  return rund2(summe);
}

async function bargeldEntnahmenAdhocSummeGesamt(seit) {
  const alle = await getAll("bargeld_entnahmen");
  const summe = alle
    .filter((e) => e.datum > seit && !e.kassensturz_id)
    .reduce((s, e) => s + e.betrag, 0);
  return rund2(summe);
}

// Runde 52: Fuehrt EINEN Kassensturz fuer DIE EINE physische Kasse durch.
// Es wird EINE Zeile mit veranstaltung='Gesamt' geschrieben.
// Sperre: gezaelter_betrag und naechster_startbetrag duerfen NICHT negativ sein.
export async function kassensturzGesamtDurchfuehren(
  gezaehlterBetragGesamt,
  naechsterStartbetragGesamt,
  vorschau,
  benutzerName
) {
  if (gezaehlterBetragGesamt < 0) {
    throw new Error(
      "Gezählter Betrag darf nicht negativ sein - eine Geldkasse kann nicht negativ sein."
    );
  }
  if (naechsterStartbetragGesamt < 0) {
    throw new Error(
      "Startbetrag für die nächste Runde darf nicht negativ sein - eine Geldkasse kann nicht negativ sein."
    );
  }

  // Prüfe, dass vorschau vollständig ist - die zählende Person hat genau DIESE
  // Momentaufnahme auf dem Bildschirm gesehen, wir speichern genau diese.
  // Ein Zurückfallen auf Neuberechnung darf es nicht geben (das war der Fehler).
  if (!vorschau || typeof vorschau !== "object") {
    throw new Error(
      "Die Vorschau muss übergeben werden. Bitte die Seite neu laden und es erneut versuchen."
    );
  }
  if (
    vorschau.anfangsbestand === undefined ||
    vorschau.soll === undefined ||
    vorschau.stand === undefined
  ) {
    throw new Error(
      "Die Vorschau ist unvollständig (anfangsbestand, soll oder stand fehlt). Bitte die Seite neu laden und es erneut versuchen."
    );
  }

  const anfangsbestand = vorschau.anfangsbestand;
  const soll = vorschau.soll;
  const differenz = rund2(gezaehlterBetragGesamt - soll);

  const ksId = neueId();
  const gid = await geraetId();

  // Berechne eine frische Vorschau VORHER, um zu sehen, was zwischen der
  // Momentaufnahme (vorschau.stand) und jetzt (Speicher-Zeitpunkt) gebucht wurde.
  // Die Reihenfolge ist zwingend: NACH dem put() hätte die neue Kassensturz-Zeile
  // selbst den "seit"-Wert (die Basis der Vorschau-Berechnung) verändert, und die
  // Differenz würde nicht das Dazwischengekommen messen, sondern den Anfangsbestand
  // verdoppeln. Mit der Vorschau VORHER haben beide Aufrufe (vorschau und neueVorschau)
  // dieselbe Grundlage (anfangsbestand, seit), und die Soll-Differenz ist exakt
  // das, was in der Zwischenzeit hinzugekommen ist.
  const neueVorschau = await kassensturzGesamtVorschau();
  const nachtraeglicheBuchungen = rund2(neueVorschau.soll - soll);

  // Speichere mit dem Zeitpunkt der Momentaufnahme, nicht des Speicherns.
  // Begründung: Der nächste Kassensturz zählt alle Buchungen mit
  // datum > <datum der letzten Zählung>. Stünde hier der Speicher-Zeitpunkt,
  // fielen alle Buchungen zwischen Momentaufnahme und Speichern in keinen
  // Abrechnungszeitraum - sie wären aus dem Soll dauerhaft verschwunden.
  // Mit dem Zeitpunkt der Momentaufnahme schließen die Zeiträume lückenlos.
  await put("kassenstuerze", {
    id: ksId,
    datum: vorschau.stand,
    veranstaltung: KASSENSTURZ_VERANSTALTUNG_GESAMT,
    anfangsbestand,
    erwarteter_betrag: soll,
    gezaehlter_betrag: gezaehlterBetragGesamt,
    differenz,
    naechster_startbetrag: naechsterStartbetragGesamt,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });

  return {
    id: ksId,
    anfangsbestand,
    soll,
    gezaehlterBetrag: gezaehlterBetragGesamt,
    differenz,
    naechsterStartbetrag: naechsterStartbetragGesamt,
    nachtraeglicheBuchungen,
  };
}

// Runde 52: zeigt nur Kassensturz-Zeilen ab KASSENSTURZ_STICHTAG an.
// Aeltere Zeilen wurden bei Aufteilung auf Jugend/Senioren angelegt und
// sind physisch unmoeglich (negative gezaehlte Betraege).
export async function kassensturzHistorie(limit = 30) {
  const alle = await getAll("kassenstuerze");
  const gefiltert = alle.filter((k) => k.datum >= KASSENSTURZ_STICHTAG);
  return gefiltert.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

// ---------------------------------------------------------------------
// Kassenvorschlag (Trainingsplan + Heimspiele) - schlaegt anhand der
// aktuellen Uhrzeit vor, welche Kasse vermutlich gerade gebraucht wird.
// Schaltet NIE selbststaendig um, nur main.js zeigt anhand des
// Rueckgabewerts einen Vorschlag mit Bestaetigen/Verwerfen-Knopf an - wer
// kassiert, behaelt immer die Kontrolle. Trainingszeiten kommen aus einer
// festen woechentlichen Struktur (siehe sync.js, reine Lesekopie).
// Heimspiele werden von den Nutzer:innen selbst eingetragen, weil
// fussball.de bewusst gegen automatisiertes Auslesen der Spieltermine
// geschuetzt ist (verschleierte Mannschafts-/Datumsangaben im Daten-
// Feed) - das haben wir nicht umgangen.
// ---------------------------------------------------------------------

function lokalesDatumIso(d) {
  const jahr = d.getFullYear();
  const monat = String(d.getMonth() + 1).padStart(2, "0");
  const tag = String(d.getDate()).padStart(2, "0");
  return `${jahr}-${monat}-${tag}`;
}

function zuMinuten(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// Heimspiel-Ende ohne Angabe: grob geschaetzt als Anstoss + 2 Stunden
// (Spiel inkl. Nachspielzeit/Halbzeit plus etwas Kassenbetrieb danach).
const HEIMSPIEL_STANDARDDAUER_MINUTEN = 120;

export async function empfohleneKasse(jetztDatum = new Date()) {
  const wochentagJs = jetztDatum.getDay(); // 0=So..6=Sa
  const wochentag = wochentagJs === 0 ? 7 : wochentagJs; // 1=Mo..7=So
  const minutenJetzt = jetztDatum.getHours() * 60 + jetztDatum.getMinutes();
  const heute = lokalesDatumIso(jetztDatum);

  // Heimspiele haben Vorrang vor Training: konkretes Einzelereignis statt
  // wiederkehrender Regel.
  const heimspiele = await getAll("heimspiele");
  for (const spiel of heimspiele.filter((s) => s.datum === heute)) {
    const start = zuMinuten(spiel.start_uhrzeit);
    const ende = spiel.ende_uhrzeit ? zuMinuten(spiel.ende_uhrzeit) : start + HEIMSPIEL_STANDARDDAUER_MINUTEN;
    if (minutenJetzt >= start && minutenJetzt <= ende) {
      return {
        kasse: spiel.kasse,
        grund: `Heimspiel ${spiel.team}${spiel.gegner ? " vs. " + spiel.gegner : ""}`,
        schluessel: `heimspiel:${spiel.id}`,
      };
    }
  }

  const trainingszeiten = await getAll("trainingszeiten");
  for (const training of trainingszeiten.filter((t) => t.aktiv && t.wochentag === wochentag)) {
    const start = zuMinuten(training.start_uhrzeit);
    const ende = zuMinuten(training.ende_uhrzeit);
    if (minutenJetzt >= start && minutenJetzt <= ende) {
      return {
        kasse: training.kasse,
        grund: `Training ${training.team}`,
        schluessel: `training:${training.id}`,
      };
    }
  }

  return null;
}

export async function listeTrainingszeiten() {
  const alle = await getAll("trainingszeiten");
  return alle
    .filter((t) => t.aktiv)
    .sort((a, b) => a.wochentag - b.wochentag || a.start_uhrzeit.localeCompare(b.start_uhrzeit));
}

export async function heimspielEintragen(team, kasse, datum, startUhrzeit, endeUhrzeit, gegner, kommentar, benutzerName) {
  if (!team || !kasse || !datum || !startUhrzeit) {
    throw new Error("Team, Datum und Anstoßzeit sind erforderlich.");
  }
  const id = neueId();
  const gid = await geraetId();
  await put("heimspiele", {
    id,
    team,
    kasse,
    datum,
    start_uhrzeit: startUhrzeit,
    ende_uhrzeit: endeUhrzeit || null,
    gegner: gegner || null,
    kommentar: kommentar || null,
    erstellt_am: jetzt(),
    erstellt_von: benutzerName,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
  return id;
}

export async function listeKommendeHeimspiele(anzahlTage = 30) {
  const heute = new Date();
  const heuteIso = lokalesDatumIso(heute);
  const grenze = new Date(heute);
  grenze.setDate(grenze.getDate() + anzahlTage);
  const grenzeIso = lokalesDatumIso(grenze);

  const alle = await getAll("heimspiele");
  return alle
    .filter((s) => s.datum >= heuteIso && s.datum <= grenzeIso)
    .sort((a, b) => (a.datum + a.start_uhrzeit).localeCompare(b.datum + b.start_uhrzeit));
}

// ---------------------------------------------------------------------
// Feedback (Funktions-/Produktwuensche) - Pendant zu kiosk/repository.py,
// Abschnitt "Feedback". Offenes Ideen-Board: alle Benutzer sehen alle
// Eintraege (siehe main.js), nicht nur die eigenen. Anders als z.B.
// Kassiervorgaenge eine ganz normale mutable Aktualisierung (status/
// antwort werden nachtraeglich per put() ueberschrieben, kein eigenes
// Storno-Konzept), genau wie benutzer.ist_admin/aktiv.
// ---------------------------------------------------------------------

export async function feedbackEinreichen(kategorie, text, benutzerName) {
  const getrimmt = (text || "").trim();
  if (!kategorie || !getrimmt) {
    throw new Error("Kategorie und Text sind erforderlich.");
  }
  const id = neueId();
  const gid = await geraetId();
  await put("feedback", {
    id,
    kategorie,
    text: getrimmt,
    ersteller: benutzerName || null,
    erstellt_am: jetzt(),
    status: "offen",
    antwort: null,
    beantwortet_von: null,
    beantwortet_am: null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
  return id;
}

export async function listeFeedback() {
  const alle = await getAll("feedback");
  return alle.sort((a, b) => (a.erstellt_am < b.erstellt_am ? 1 : -1));
}

export async function feedbackStatusSetzen(feedbackId, status, antwort, benutzerName) {
  const gueltig = ["offen", "in_bearbeitung", "erledigt", "abgelehnt"];
  if (!gueltig.includes(status)) {
    throw new Error("Ungültiger Status.");
  }
  const eintrag = await get("feedback", feedbackId);
  if (!eintrag) {
    throw new Error("Feedback-Eintrag wurde nicht gefunden.");
  }
  const gid = await geraetId();
  await put("feedback", {
    ...eintrag,
    status,
    antwort: (antwort || "").trim() || null,
    beantwortet_von: benutzerName || null,
    beantwortet_am: jetzt(),
    geraet_id: gid,
    synced: false,
    synced_at: null,
  });
}

// ---------------------------------------------------------------------
// Warenwirtschaft (Runde 43) - Pendant zu den entsprechenden
// repository.py-Funktionen (Bestand, Wareneingang/Korrektur, Inventur,
// Abschreibungen). Der Bestand ist wie am Rechner KEIN eigenes Feld,
// sondern immer die Summe aller lagerbewegungen.menge je Produkt (reine
// Ereignisquelle). Der Reiter "Warenwirtschaft" ist wie am Rechner NICHT
// admin-only - fuer alle angemeldeten Benutzer nutzbar (siehe
// _admin_sichtbarkeit_anwenden-Aequivalent in main.js, das nur Admin/
// Auswertung/Benutzer/Produkte-Verwaltung schuetzt).
// ---------------------------------------------------------------------

export async function bestandJeProdukt() {
  const alle = await getAll("lagerbewegungen");
  const bestand = {};
  for (const l of alle) {
    bestand[l.produkt_id] = (bestand[l.produkt_id] || 0) + l.menge;
  }
  return bestand;
}

export async function bestand(produktId) {
  const map = await bestandJeProdukt();
  return map[produktId] || 0;
}

async function bestandJeProduktZumZeitpunkt(zeitpunkt) {
  const alle = await getAll("lagerbewegungen");
  const bestand = {};
  for (const l of alle.filter((x) => x.datum <= zeitpunkt)) {
    bestand[l.produkt_id] = (bestand[l.produkt_id] || 0) + l.menge;
  }
  return bestand;
}

// zeitpunkt (optional, ISO-String): wie repository.warenbestand_bericht -
// ohne Angabe der aktuelle Bestand, sonst der Bestand zu diesem Zeitpunkt
// (z.B. fuer "Warenbestand zu diesem Kassensturz-Zeitpunkt"). Schliesst
// (wie am Rechner) das Pfandrueckgabe-Pseudoprodukt aus und zeigt ALLE
// Produkte (auch deaktivierte), sortiert nach Kategorie, Name.
export async function warenbestandBericht(zeitpunkt = null) {
  const produkte = await getAll("produkte");
  const bestandMap = zeitpunkt
    ? await bestandJeProduktZumZeitpunkt(zeitpunkt)
    : await bestandJeProdukt();
  return produkte
    .filter((p) => p.id !== PFAND_RUECKGABE_PRODUKT_ID)
    .map((p) => ({
      produkt_id: p.id,
      name: p.name,
      kategorie: p.kategorie,
      bestand: bestandMap[p.id] || 0,
    }))
    .sort((a, b) => a.kategorie.localeCompare(b.kategorie, "de") || a.name.localeCompare(b.name, "de"));
}

// zaehlungen: {produktId: gezaehlterBestand}. Bucht je Produkt mit
// Abweichung genau eine Korrektur-Lagerbewegung (Pendant zu
// repository.inventur_durchfuehren) - keine eigene Inventur-Tabelle, der
// Lagerbewegungsverlauf IST der Inventurverlauf. Liefert eine Zeile je
// UEBERGEBENEM Produkt zurueck (auch ohne Abweichung).
export async function inventurDurchfuehren(zaehlungen, kommentar, benutzerName) {
  const produkte = await getAll("produkte");
  const nameJeId = Object.fromEntries(produkte.map((p) => [p.id, p.name]));
  const bestandVor = await bestandJeProdukt();
  const gid = await geraetId();
  const jetztIso = jetzt();
  let hinweis = `Inventur vom ${datumLokal(jetztIso)}`;
  if (kommentar && kommentar.trim()) hinweis += ` – ${kommentar.trim()}`;
  const ergebnis = [];
  for (const [produktId, gezaehlt] of Object.entries(zaehlungen)) {
    const vorher = bestandVor[produktId] || 0;
    const differenz = gezaehlt - vorher;
    if (differenz !== 0) {
      await lagerbewegungErfassen(
        produktId, "Korrektur", differenz, hinweis, benutzerName, gid
      );
    }
    ergebnis.push({
      produkt_id: produktId,
      name: nameJeId[produktId] || "",
      bestand_vorher: vorher,
      gezaehlt,
      differenz,
    });
  }
  return ergebnis;
}

// ---------------------------------------------------------------------
// Abschreibungen (Runde 42 am Rechner, Runde 43 auch auf dem Tablet) -
// Pendant zu repository.abschreibung_erfassen/-stornieren/-ist_storniert/
// letzte_abschreibungen/abschreibungen_bericht. Technisch eine normale
// "Korrektur"-Lagerbewegung mit negativer Menge, zusaetzlich markiert
// (ist_abschreibung/abschreibung_grund) - Storno per Gegenbuchung
// (storno_von), Original bleibt unveraendert (siehe lagerbewegungErfassen
// oben).
// ---------------------------------------------------------------------

export const ABSCHREIBUNG_GRUENDE = ["Bruch", "Verderb/abgelaufen", "Diebstahl/Verlust", "Sonstiges"];

export async function abschreibungErfassen(produktId, menge, grund, kommentar, benutzerName) {
  if (menge == null || menge <= 0) throw new Error("Menge muss größer als 0 sein.");
  if (!ABSCHREIBUNG_GRUENDE.includes(grund)) throw new Error(`Unbekannter Grund: ${grund}`);
  const gid = await geraetId();
  return lagerbewegungErfassen(
    produktId, "Korrektur", -Math.abs(Math.trunc(menge)), kommentar || null, benutzerName, gid,
    null, null, null, true, grund, null
  );
}

export async function abschreibungIstStorniert(abschreibungId) {
  const alle = await getAll("lagerbewegungen");
  return alle.some((l) => l.storno_von === abschreibungId);
}

export async function abschreibungStornieren(abschreibungId, benutzerName, kommentar = null) {
  const original = await get("lagerbewegungen", abschreibungId);
  if (!original || !original.ist_abschreibung) throw new Error("Abschreibung nicht gefunden.");
  if (original.storno_von) {
    throw new Error("Eine Storno-Buchung kann nicht erneut storniert werden.");
  }
  if (await abschreibungIstStorniert(abschreibungId)) {
    throw new Error("Diese Abschreibung wurde bereits storniert.");
  }
  const gid = await geraetId();
  return lagerbewegungErfassen(
    original.produkt_id, "Korrektur", -original.menge,
    kommentar || `Storno zu Abschreibung ${abschreibungId}`, benutzerName, gid,
    null, null, null, true, original.abschreibung_grund, abschreibungId
  );
}

export async function letzteAbschreibungen(limit = 50) {
  const alle = await getAll("lagerbewegungen");
  const produkte = await getAll("produkte");
  const nameJeId = Object.fromEntries(produkte.map((p) => [p.id, p.name]));
  return alle
    .filter((l) => l.ist_abschreibung)
    .sort((a, b) => (a.datum < b.datum ? 1 : -1))
    .slice(0, limit)
    .map((l) => ({ ...l, produkt_name: nameJeId[l.produkt_id] || "" }));
}

// Gruppiert wie am Rechner nach (produkt_id, abschreibung_grund) - eine
// Storno-Gegenbuchung (positive Menge) hebt Menge/Wert in derselben Summe
// automatisch wieder auf. Nutzt immer den AKTUELLEN Einkaufspreis
// (Abschreibungen speichern keinen eigenen einzelpreis).
export async function abschreibungenBericht(jahr, monat) {
  const monatStr = `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}`;
  const alle = await getAll("lagerbewegungen");
  const produkte = await getAll("produkte");
  const produktJeId = Object.fromEntries(produkte.map((p) => [p.id, p]));
  const zeilen = alle.filter(
    (l) => l.ist_abschreibung && lokalerMonat(l.datum) === monatStr
  );
  const zwischenstand = {};
  for (const l of zeilen) {
    const p = produktJeId[l.produkt_id];
    if (!p) continue;
    const schluessel = `${l.produkt_id}::${l.abschreibung_grund || ""}`;
    const eintrag = zwischenstand[schluessel] || {
      produkt_id: l.produkt_id,
      name: p.name,
      grund: l.abschreibung_grund || "",
      menge: 0,
      wert: 0,
    };
    eintrag.menge = eintrag.menge - l.menge;
    eintrag.wert = rund2(eintrag.wert - l.menge * (p.einkaufspreis || 0));
    zwischenstand[schluessel] = eintrag;
  }
  return Object.values(zwischenstand).sort(
    (a, b) => a.name.localeCompare(b.name, "de") || a.grund.localeCompare(b.grund, "de")
  );
}

// Lokale Zeitformatierung - Pendant zu kiosk/format.py datum_lokal(),
// analog zum Windows-Fix aus Runde 41/42 (Anzeige in Systemzeit statt
// rohem UTC-Zeitstempel). Der ISO-String traegt bereits die UTC-
// Zeitzoneninfo, new Date(...) rechnet automatisch in die lokale
// Zeitzone des Geraets um.
export function datumLokal(isoDatum) {
  if (!isoDatum) return "";
  try {
    const d = new Date(isoDatum);
    if (Number.isNaN(d.getTime())) return isoDatum.slice(0, 16).replace("T", " ");
    const jahr = d.getFullYear();
    const monat = String(d.getMonth() + 1).padStart(2, "0");
    const tag = String(d.getDate()).padStart(2, "0");
    const stunde = String(d.getHours()).padStart(2, "0");
    const minute = String(d.getMinutes()).padStart(2, "0");
    return `${jahr}-${monat}-${tag} ${stunde}:${minute}`;
  } catch {
    return isoDatum.slice(0, 16).replace("T", " ");
  }
}

// ---------------------------------------------------------------------
// Auswertung / Monatsabrechnung (Runde 43, "Gewinn" ab Runde 44 ueber
// anteiligen Wareneinkauf statt Pro-Position-Einkaufspreis - siehe
// auswertungJeKasse()/monatsabrechnung() unten) - Pendant zu
// repository.auswertung_je_kasse/monatsabrechnung und den zugehoerigen
// Hilfsfunktionen. Rundungsstrategie: jede Zwischensumme wird nach jeder
// Positions-Zeile sofort auf 2 Nachkommastellen gerundet (rund2), analog
// zum Python-Original.
// ---------------------------------------------------------------------

// Ungenutzt seit Runde 44, bewusst stehen gelassen statt geloescht: der
// pro Position hinterlegte Einkaufspreis war nur eine grobe Schaetzung je
// Produkt, keine tatsaechlich gezahlte Nachbestellungs-Rechnung. Seit
// Runde 45 rechnet der Gewinn wieder pro verkaufter Position - aber mit
// dem ECHTEN Einkaufspreis aus den Wareneingaengen (siehe
// einkaufspreiseJeProdukt/wareneinsatzAusPositionen).
function berechneGewinnPosition(einzelpreis, einkaufspreis, mwstSatz) {
  const netto = rund2(einzelpreis - mwstBetrag(einzelpreis, mwstSatz));
  return rund2(netto - (einkaufspreis || 0));
}

// Runde 45: tatsaechlicher Netto-Einkaufspreis PRO STUECK je Produkt,
// mengengewichtet ueber alle Wareneingaenge MIT erfasstem Preis (Summe der
// Netto-Kosten / Summe der Stueckzahl). Pendant zu
// repository.einkaufspreise_je_produkt. Fallback wie dort: ohne einen
// einzigen preislich erfassten Wareneingang gilt der am Produkt
// hinterlegte einkaufspreis, sonst 0.
export async function einkaufspreiseJeProdukt() {
  const alle = await getAll("lagerbewegungen");
  const produkte = await getAll("produkte");
  const summen = {};
  for (const l of alle) {
    if (l.typ !== "Wareneingang") continue;
    // Ein erfasster Preis von 0,00 EUR ist kein realistischer
    // Einkaufspreis - wird deshalb wie nicht erfasst behandelt (Runde 46).
    if (l.einzelpreis == null || l.einzelpreis <= 0) continue;
    if (!(l.menge > 0)) continue;
    const eintrag = summen[l.produkt_id] || { menge: 0, netto: 0 };
    eintrag.menge += l.menge;
    eintrag.netto += l.einzelpreis * l.menge;
    summen[l.produkt_id] = eintrag;
  }
  const ergebnis = {};
  for (const p of produkte) {
    const eintrag = summen[p.id];
    ergebnis[p.id] = eintrag && eintrag.menge ? eintrag.netto / eintrag.menge : p.einkaufspreis || 0;
  }
  return ergebnis;
}

// Runde 45: Wareneinsatz je Kasse = Einkaufswert der tatsaechlich
// VERKAUFTEN Stuecke - Pendant zu repository._wareneinsatz_aus_positionen.
// Bewusst nicht der gesamte Wareneinkauf des Zeitraums (Runde 44): noch
// nicht verkaufte Ware ist Lagerbestand (siehe lagerwertGesamt), kein
// Verlust. Pfandrueckgabe-Positionen zaehlen nicht mit.
function wareneinsatzAusPositionen(positionen, preise) {
  const ergebnis = {};
  for (const v of VERANSTALTUNGEN) ergebnis[v] = 0;
  for (const p of positionen) {
    if (!(p.veranstaltung in ergebnis)) continue;
    if (p.ist_pfandrueckgabe) continue;
    ergebnis[p.veranstaltung] += p.menge * (preise[p.produkt_id] || 0);
  }
  for (const v of VERANSTALTUNGEN) ergebnis[v] = rund2(ergebnis[v]);
  return ergebnis;
}

// Runde 46: Warengruppen der Monatsabrechnung - dieselben beiden Werte wie
// in produkte.kategorie, in der Reihenfolge, in der sie im Bericht stehen.
// Pendant zu repository.KATEGORIEN.
export const KATEGORIEN = ["Getraenk", "Speise"];

// Runde 62 (Nutzerwunsch 23.10.2026, loest die 50/50-Regel aus Runde 61 ab):
// Allgemeine ("sonstige") Ausgaben - Reinigungsmittel, Reparaturen, Material -
// werden nach dem UMSATZANTEIL der Kassen verteilt, unabhaengig davon, auf
// welcher Kasse sie gebucht wurden. Gleicher Schluessel wie bei der
// Verteilung der Kassenbons auf die Handkassen. erloes = Warenerloes brutto
// OHNE Pfand je Kasse; ohne Umsatz 50/50. Gerechnet in ganzen CENT, der
// Rest geht an die Jugendkasse. Pendant zu
// repository._allgemeine_ausgaben_nach_umsatz (dort floor(x + 0,5), damit
// beide Apps identisch runden).
export function allgemeineAusgabenNachUmsatz(summe, erloes) {
  const cents = Math.round(summe * 100);
  const jugend = Math.max(erloes.Jugend || 0, 0);
  const senioren = Math.max(erloes.Senioren || 0, 0);
  const seniorenCents =
    jugend + senioren <= 0
      ? Math.floor(cents / 2)
      : Math.round((cents * senioren) / (jugend + senioren));
  return { Jugend: (cents - seniorenCents) / 100, Senioren: seniorenCents / 100 };
}

// Runde 62: allgemeine Ausgaben und Warenerloes (ohne Pfand) je Kasse vom
// 1. Januar bis Ende des Monats (Ortszeit). monat = 0 -> leer.
// Pendant zu repository._jahreswerte_bis.
async function jahreswerteBis(jahr, monat) {
  const erloes = { Jugend: 0, Senioren: 0 };
  if (monat < 1) return { summe: 0, erloes };
  const von = `${String(jahr).padStart(4, "0")}-01`;
  const bis = `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}`;
  const imZeitraum = (datum) => {
    const m = lokalerMonat(datum);
    return m >= von && m <= bis;
  };
  let summe = 0;
  for (const a of await getAll("sonstige_ausgaben")) {
    if (imZeitraum(a.datum)) summe += a.betrag || 0;
  }
  const vorgaenge = await getAll("kassiervorgaenge");
  const vorgangJeId = Object.fromEntries(vorgaenge.map((v) => [v.id, v]));
  for (const p of await getAll("positionen")) {
    const v = vorgangJeId[p.vorgang_id];
    if (!v || !(v.veranstaltung in erloes) || !imZeitraum(v.datum)) continue;
    erloes[v.veranstaltung] += (p.menge || 0) * (p.einzelpreis || 0);
  }
  return { summe: rund2(summe), erloes };
}

// Runde 62: Anteil der allgemeinen Ausgaben je Kasse fuer EINEN Monat,
// kumuliert seit Jahresbeginn: (Ausgaben Jan..Monat x Umsatzanteil
// Jan..Monat) - (Ausgaben Jan..Vormonat x Umsatzanteil Jan..Vormonat). Ueber
// das Jahr traegt so jede Kasse exakt ihren Umsatzanteil; Verschiebungen
// werden im Folgemonat ausgeglichen. Pendant zu
// repository.allgemeine_ausgaben_anteile_monat.
export async function allgemeineAusgabenAnteileMonat(jahr, monat) {
  const bisW = await jahreswerteBis(jahr, monat);
  const vorW = await jahreswerteBis(jahr, monat - 1);
  const bis = allgemeineAusgabenNachUmsatz(bisW.summe, bisW.erloes);
  const vor = allgemeineAusgabenNachUmsatz(vorW.summe, vorW.erloes);
  return {
    Jugend: rund2(bis.Jugend - vor.Jugend),
    Senioren: rund2(bis.Senioren - vor.Senioren),
  };
}
const MONATS_FELDER = ["erloes", "mwst_7", "mwst_19", "gewinn", "pfand", "wareneinsatz"];

// Runde 46: Erst je Kasse UND Warengruppe summieren; die Werte je Kasse sind
// danach bewusst die Summe ihrer beiden Warengruppen-Zeilen, damit die
// gedruckte Tabelle auf den Cent genau aufgeht (haette man beides unabhaengig
// gerundet, koennte die Summenzeile um einen Cent abweichen).
// Pendant zum entsprechenden Block in repository.monatsabrechnung().
function auswertungNachKategorie(positionen, preise) {
  const roh = {};
  for (const v of VERANSTALTUNGEN) {
    roh[v] = {};
    for (const k of KATEGORIEN) {
      roh[v][k] = { erloes: 0, mwst_7: 0, mwst_19: 0, netto: 0, pfand: 0, wareneinsatz: 0 };
    }
  }
  for (const p of positionen) {
    if (!(p.veranstaltung in roh)) continue;
    // Faellt ein Produkt einmal weg, landet die Position unter "Getraenk" -
    // sie geht so nie verloren.
    const kategorie = KATEGORIEN.includes(p.produkt?.kategorie) ? p.produkt.kategorie : "Getraenk";
    const d = roh[p.veranstaltung][kategorie];
    const brutto = p.menge * p.einzelpreis;
    const mwst = mwstBetrag(p.einzelpreis, p.mwst_satz) * p.menge;
    d.erloes += brutto;
    d.netto += brutto - mwst;
    d.pfand += p.menge * (p.pfand_betrag || 0);
    if (Math.round(p.mwst_satz) === 7) d.mwst_7 += mwst;
    else d.mwst_19 += mwst;
    // Wie in wareneinsatzAusPositionen(): Pfandrueckgaben sind kein Warenverkauf.
    if (!p.ist_pfandrueckgabe) d.wareneinsatz += p.menge * (preise[p.produkt_id] || 0);
  }

  const jeKasseKategorie = {};
  for (const v of VERANSTALTUNGEN) {
    jeKasseKategorie[v] = {};
    for (const k of KATEGORIEN) {
      const d = roh[v][k];
      const w = {
        erloes: rund2(d.erloes),
        mwst_7: rund2(d.mwst_7),
        mwst_19: rund2(d.mwst_19),
        pfand: rund2(d.pfand),
        wareneinsatz: rund2(d.wareneinsatz),
      };
      // Runde 63: Gewinn = Netto-Erloes ohne Wareneinsatz (Bons laufen ueber die Handkasse).
      w.gewinn = rund2(d.netto);
      jeKasseKategorie[v][k] = w;
    }
  }
  const summiere = (quellen) => {
    const ergebnis = {};
    for (const feld of MONATS_FELDER) {
      ergebnis[feld] = rund2(quellen.reduce((s, q) => s + q[feld], 0));
    }
    return ergebnis;
  };
  const jeKasse = {};
  for (const v of VERANSTALTUNGEN) {
    jeKasse[v] = summiere(KATEGORIEN.map((k) => jeKasseKategorie[v][k]));
  }
  const gesamtJeKategorie = {};
  for (const k of KATEGORIEN) {
    gesamtJeKategorie[k] = summiere(VERANSTALTUNGEN.map((v) => jeKasseKategorie[v][k]));
  }
  return { jeKasse, jeKasseKategorie, gesamtJeKategorie };
}

// Runde 45: Wert der aktuell noch im Kiosk liegenden Ware (Bestand x
// tatsaechlichem Einkaufspreis pro Stueck) - Pendant zu
// repository.lagerwert_gesamt, rein informativ neben dem Gewinn.
export async function lagerwertGesamt() {
  const preise = await einkaufspreiseJeProdukt();
  const alle = await getAll("lagerbewegungen");
  const bestaende = {};
  for (const l of alle) {
    bestaende[l.produkt_id] = (bestaende[l.produkt_id] || 0) + l.menge;
  }
  let summe = 0;
  for (const [produktId, menge] of Object.entries(bestaende)) {
    summe += menge * (preise[produktId] || 0);
  }
  return rund2(summe);
}

async function positionenMitKasse(monatFilter = null) {
  const positionen = await getAll("positionen");
  const vorgaenge = await getAll("kassiervorgaenge");
  const vorgangJeId = Object.fromEntries(vorgaenge.map((v) => [v.id, v]));
  const produkte = await getAll("produkte");
  const produktJeId = Object.fromEntries(produkte.map((p) => [p.id, p]));
  return positionen
    .map((p) => {
      const vorgang = vorgangJeId[p.vorgang_id];
      if (!vorgang) return null;
      if (monatFilter && lokalerMonat(vorgang.datum) !== monatFilter) return null;
      return { ...p, veranstaltung: vorgang.veranstaltung, produkt: produktJeId[p.produkt_id] };
    })
    .filter(Boolean);
}

// Runde 44: k.gewinn ist hier bewusst nur ein ZWISCHENWERT (reiner
// Netto-Erloes = brutto - mwst je Position, OHNE Einkaufspreis-Abzug) -
// der tatsaechliche, anteilig nach Erloesanteil verteilte Wareneinkauf
// wird erst danach in auswertungJeKasse() bzw. monatsabrechnung()
// abgezogen (siehe dort). Vorher (bis Runde 43) wurde hier pro Position
// der am Produkt hinterlegte einkaufspreis abgezogen
// (berechneGewinnPosition) - das war nur eine grobe Schaetzung je Produkt,
// keine tatsaechlich gezahlte Nachbestellungs-Rechnung.
async function auswertungAusPositionen(positionen) {
  const ergebnis = {};
  for (const v of VERANSTALTUNGEN) {
    ergebnis[v] = { erloes: 0, mwst_7: 0, mwst_19: 0, gewinn: 0, pfand: 0 };
  }
  for (const p of positionen) {
    const k = ergebnis[p.veranstaltung];
    if (!k) continue;
    const brutto = p.menge * p.einzelpreis;
    const mwst = mwstBetrag(p.einzelpreis, p.mwst_satz) * p.menge;
    const gewinn = brutto - mwst;
    const pfand = p.menge * (p.pfand_betrag || 0);
    k.erloes = rund2(k.erloes + brutto);
    k.gewinn = rund2(k.gewinn + gewinn);
    k.pfand = rund2(k.pfand + pfand);
    if (Math.round(p.mwst_satz) === 7) {
      k.mwst_7 = rund2(k.mwst_7 + mwst);
    } else {
      k.mwst_19 = rund2(k.mwst_19 + mwst);
    }
  }
  return ergebnis;
}

// Ueber die GESAMTE Laufzeit (kein Zeitraumfilter), inkl. bereits als
// Gewinn verbuchtem Pfand (anders als in monatsabrechnung() - siehe dort).
// Runde 45: "Gewinn" je Kasse ist Netto-Erloes (aus
// auswertungAusPositionen) MINUS dem Wareneinsatz der tatsaechlich
// VERKAUFTEN Ware (wareneinsatzAusPositionen, mit den echten
// Einkaufspreisen aus den Wareneingaengen). Runde 44 hatte hier stattdessen
// den kompletten Lebenszeit-Wareneinkauf anteilig abgezogen - dadurch sah
// jeder Lageraufbau wie ein Verlust aus. Der bezahlte Wareneinkauf bleibt
// ueber wareneinkaufGesamt()/lagerwertGesamt() separat abrufbar.
export async function auswertungJeKasse() {
  const positionen = await positionenMitKasse();
  const ergebnis = await auswertungAusPositionen(positionen);

  const preise = await einkaufspreiseJeProdukt();
  const wareneinsatz = wareneinsatzAusPositionen(positionen, preise);
  for (const v of VERANSTALTUNGEN) {
    ergebnis[v].wareneinsatz = wareneinsatz[v];
    // Runde 63: nur informativ, nicht mehr vom Gewinn abgezogen.
  }

  const verbucht = await pfandGewinnVerbuchtJeKasse();
  for (const v of VERANSTALTUNGEN) {
    const k = ergebnis[v];
    const betrag = verbucht[v] || 0;
    k.gewinn = rund2(k.gewinn + betrag);
    k.pfand = rund2(k.pfand - betrag);
  }

  // Runde 61: allgemeine Ausgaben mindern jetzt den Gewinn (vorher standen sie
  // erst eine Stufe spaeter im Endergebnis). Schiedsrichter-Auszahlungen
  // bleiben bewusst DRAUSSEN - die bucht der Nutzer in seiner Handkasse.
  const ausgabenGesamt = await sonstigeAusgabenJeKasse();
  // Runde 62: nach Umsatzanteil (Warenerloes ohne Pfand) statt 50/50.
  const anteile = allgemeineAusgabenNachUmsatz(
    VERANSTALTUNGEN.reduce((s, v) => s + (ausgabenGesamt[v] || 0), 0),
    { Jugend: ergebnis.Jugend.erloes, Senioren: ergebnis.Senioren.erloes }
  );
  for (const v of VERANSTALTUNGEN) {
    const anteil = anteile[v] || 0;
    ergebnis[v].sonstige_ausgaben_anteil = anteil;
    // Runde 63: nur informativ - Bons werden in der Handkasse abgerechnet.
  }
  return ergebnis;
}

// Liefert die Anzahl der aktuell offenen (noch im Umlauf befindlichen)
// Pfandmarken je Kasse, berechnet aus dem offenen Pfandbetrag in Euro.
// Pendant zu repository.offene_pfandmarken_je_kasse() in der Windows-App.
//
// Die Stückzahl wird ermittelt, indem der Pfandbetrag durch den
// vorherrschenden Pfandbetrag der aktiven, pfandpflichtigen Produkte
// geteilt wird. Gibt es genau einen Pfandbetrag unter den aktiven
// Produkten, wird die Markenanzahl berechnet. Gibt es keinen oder mehrere
// verschiedene Pfandbeträge, wird null zurückgegeben, damit die
// Oberfläche nur den Euro-Betrag anzeigt statt einer potenziell falschen
// Stückzahl (mehrere unterschiedliche Pfandbeträge würden zu Mehrdeutigkeit führen).
//
// Rückgabewert: dict mit Kassennamen als Schlüssel und einem dict
// als Wert:
//   {
//     "Jugend": {"menge": 13, "betrag": 26.00}  oder  {"menge": null, "betrag": 26.00},
//     "Senioren": {"menge": 14, "betrag": 28.00}  oder  {"menge": null, "betrag": 28.00},
//   }
// Runde 57 (Feedback "Pfandmarken Zaehler", Miriam Kuehl, 08.09.2026):
// Die Marken werden GEZAEHLT statt aus dem offenen Pfandbetrag
// zurueckgerechnet. Die alte Fassung teilte den Euro-Betrag durch den
// Pfandbetrag der Produkte und lieferte null, sobald es mehr als einen
// Pfandbetrag gab - bei uns 1,00 € und 2,00 €, die Anzeige zeigte also nie
// eine Stueckzahl. Aus dem Betrag allein ist sie auch gar nicht ermittelbar:
// 2,00 € offen koennen eine 2-€-Marke oder zwei 1-€-Marken sein.
//
// Gezaehlt wird ueber die Positionen: pfand_betrag > 0 ist eine Ausgabe,
// pfand_betrag < 0 eine Ruecknahme; Stornos tragen ihre negative Menge und
// gehen automatisch gegen. Positionen mit erlassenem Pfand ("Marke
// vorhanden", Runde 38) stehen mit pfand_betrag = 0 da und zaehlen
// korrekterweise nicht mit. Ein negativer Wert je Markenwert bleibt sichtbar -
// er zeigt, dass mehr Marken dieses Werts zurueckgenommen als ausgegeben
// wurden. "betrag" ist weiterhin der offene Pfandbetrag aus
// auswertungJeKasse() und damit um verbuchtes Pfand vermindert; die
// Markenzaehlung ist es nicht (verbuchtes Pfand laesst sich keinem Markenwert
// zuordnen). Pendant zu repository.offene_pfandmarken_je_kasse.
export async function offenePfandmarkenJeKasse() {
  const positionen = await positionenMitKasse();
  const jeWert = {};
  const bruttoPfand = {};
  for (const v of VERANSTALTUNGEN) {
    jeWert[v] = new Map();
    bruttoPfand[v] = 0;
  }
  for (const p of positionen) {
    if (!p.pfand_betrag) continue;
    const werte = jeWert[p.veranstaltung];
    if (!werte) continue;
    const wert = rund2(Math.abs(p.pfand_betrag));
    const richtung = p.pfand_betrag > 0 ? 1 : -1;
    werte.set(wert, (werte.get(wert) || 0) + richtung * p.menge);
    bruttoPfand[p.veranstaltung] += p.menge * p.pfand_betrag;
  }

  const verbucht = await pfandGewinnVerbuchtJeKasse();
  const ergebnis = {};
  for (const kasse of VERANSTALTUNGEN) {
    const offenBrutto = rund2(bruttoPfand[kasse]);
    const schonVerbucht = rund2(verbucht[kasse] || 0);
    const restWerte = markenNachVerbuchung(jeWert[kasse], offenBrutto, schonVerbucht);
    // Markenwerte ohne offene Marken gar nicht auffuehren - sonst stuende in
    // der Oberflaeche dauerhaft "0 x 1,00 €" herum.
    const sortiert = [...restWerte.entries()]
      .filter(([, anzahl]) => anzahl !== 0)
      .sort((a, b) => a[0] - b[0]);
    ergebnis[kasse] = {
      menge: sortiert.reduce((s, [, anzahl]) => s + anzahl, 0),
      betrag: rund2(offenBrutto - schonVerbucht),
      jeWert: sortiert,
    };
  }
  return ergebnis;
}

// Runde 58: Zieht als Gewinn verbuchtes Pfand von der Markenzaehlung ab -
// Pendant zu repository._marken_nach_verbuchung, gleiche Regel:
//   1. Ist das GESAMTE offene Pfand verbucht, ist nichts mehr offen und der
//      Zaehler geht auf null (Normalfall Saisonabschluss, eindeutig; raeumt
//      bewusst auch negative Markenstaende ab).
//   2. Bei einem Teilbetrag ist nicht ableitbar, welche Marken gemeint waren
//      (2,00 € koennen eine 2-€-Marke oder zwei 1-€-Marken sein). Regel: vom
//      hoechsten Markenwert abwaerts abschreiben - das schreibt so wenige
//      Marken wie moeglich ab, laesst den Zaehler also eher zu hoch stehen.
//      Negative Staende werden uebersprungen: was nicht ausgegeben wurde,
//      kann auch nicht abgeschrieben werden.
// Stornierte Verbuchungen sind in "verbucht" bereits gegengerechnet, ein
// Storno stellt die Marken also von selbst wieder her.
function markenNachVerbuchung(werte, offenBrutto, verbucht) {
  if (verbucht <= 0) return new Map(werte);
  if (verbucht >= offenBrutto) return new Map();

  const rest = new Map(werte);
  let offenBetrag = verbucht;
  for (const wert of [...rest.keys()].sort((a, b) => b - a)) {
    const vorhanden = rest.get(wert);
    if (offenBetrag < wert || vorhanden <= 0) continue;
    const abschreibbar = Math.min(vorhanden, Math.floor(offenBetrag / wert));
    rest.set(wert, vorhanden - abschreibbar);
    offenBetrag = rund2(offenBetrag - abschreibbar * wert);
  }
  return rest;
}

// ---------------------------------------------------------------------
// Pfand-Gewinn-Verbuchung (Runde 40 am Rechner, Runde 43 auch auf dem
// Tablet) - Pendant zu repository.pfand_gewinn_verbuchen/-stornieren.
// Reine Umbuchung Kaution->Gewinn, kein Geldfluss.
// ---------------------------------------------------------------------

export async function pfandGewinnVerbuchen(veranstaltung, betrag, kommentar, benutzerName) {
  if (betrag == null || betrag <= 0) throw new Error("Betrag muss größer als 0 sein.");
  const auswertung = await auswertungJeKasse();
  const offenesPfand = auswertung[veranstaltung]?.pfand ?? 0;
  if (betrag > offenesPfand + 0.005) {
    throw new Error(
      `Betrag darf das aktuell offene Pfand (${offenesPfand.toFixed(2)} €) nicht übersteigen.`
    );
  }
  const id = neueId();
  const gid = await geraetId();
  await put("pfand_gewinn_verbuchungen", {
    id,
    datum: jetzt(),
    veranstaltung,
    betrag: rund2(betrag),
    kommentar: (kommentar || "").trim() || null,
    storno_von: null,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return id;
}

export async function pfandGewinnVerbuchungIstStorniert(verbuchungId) {
  const alle = await getAll("pfand_gewinn_verbuchungen");
  return alle.some((v) => v.storno_von === verbuchungId);
}

export async function pfandGewinnStornieren(verbuchungId, benutzerName, kommentar = null) {
  const verbuchung = await get("pfand_gewinn_verbuchungen", verbuchungId);
  if (!verbuchung) throw new Error("Verbuchung nicht gefunden.");
  if (verbuchung.storno_von) {
    throw new Error("Eine Storno-Verbuchung kann nicht erneut storniert werden.");
  }
  if (await pfandGewinnVerbuchungIstStorniert(verbuchungId)) {
    throw new Error("Diese Verbuchung wurde bereits storniert.");
  }
  const id = neueId();
  const gid = await geraetId();
  await put("pfand_gewinn_verbuchungen", {
    id,
    datum: jetzt(),
    veranstaltung: verbuchung.veranstaltung,
    betrag: -verbuchung.betrag,
    kommentar: kommentar || `Storno zu Verbuchung ${verbuchungId}`,
    storno_von: verbuchungId,
    rechner: GERAET_NAME,
    geraet_id: gid,
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return id;
}

export async function letztePfandGewinnVerbuchungen(limit = 30) {
  const alle = await getAll("pfand_gewinn_verbuchungen");
  return alle.sort((a, b) => (a.datum < b.datum ? 1 : -1)).slice(0, limit);
}

export async function pfandGewinnVerbuchtJeKasse() {
  const alle = await getAll("pfand_gewinn_verbuchungen");
  const summe = {};
  for (const v of alle) {
    summe[v.veranstaltung] = rund2((summe[v.veranstaltung] || 0) + v.betrag);
  }
  return summe;
}

// ---------------------------------------------------------------------
// Weitere Auswertungs-Bausteine (Reiter "Auswertung" -> "Helfer &
// Zahlungen") - Pendant zu den jeweiligen repository.py-Funktionen.
// ---------------------------------------------------------------------

export async function helferkonsumJeKasse() {
  const positionen = await positionenMitKasse();
  const ergebnis = {};
  for (const v of VERANSTALTUNGEN) ergebnis[v] = { anzahl: 0, betrag: 0 };
  for (const p of positionen.filter((p) => p.ist_helferpreis)) {
    const k = ergebnis[p.veranstaltung];
    if (!k) continue;
    k.anzahl += p.menge;
    k.betrag = rund2(k.betrag + p.menge * p.einzelpreis);
  }
  return ergebnis;
}

export async function helferkonsumJeProdukt() {
  const positionen = await positionenMitKasse();
  const gruppen = {};
  for (const p of positionen.filter((p) => p.ist_helferpreis)) {
    const schluessel = `${p.veranstaltung}::${p.produkt_id}`;
    const eintrag = gruppen[schluessel] || {
      veranstaltung: p.veranstaltung,
      produkt_name: p.produkt?.name || "",
      anzahl: 0,
      betrag: 0,
    };
    eintrag.anzahl += p.menge;
    eintrag.betrag = rund2(eintrag.betrag + p.menge * p.einzelpreis);
    gruppen[schluessel] = eintrag;
  }
  return Object.values(gruppen).filter((g) => g.anzahl !== 0);
}

async function summeJeKasse(store, seit = null, betragsFeld = "betrag") {
  const alle = await getAll(store);
  const ergebnis = {};
  for (const v of VERANSTALTUNGEN) ergebnis[v] = 0;
  for (const zeile of alle) {
    if (seit && zeile.datum <= seit) continue;
    if (!(zeile.veranstaltung in ergebnis)) continue;
    ergebnis[zeile.veranstaltung] = rund2(ergebnis[zeile.veranstaltung] + zeile[betragsFeld]);
  }
  return ergebnis;
}

export async function schiedsrichterAuszahlungenJeKasse() {
  return summeJeKasse("schiedsrichter_auszahlungen");
}

export async function bargeldEinzahlungenJeKasse() {
  return summeJeKasse("bargeld_einzahlungen");
}

export async function sonstigeAusgabenJeKasse() {
  return summeJeKasse("sonstige_ausgaben");
}

export async function bargeldEntnahmenJeKasse() {
  return summeJeKasse("bargeld_entnahmen");
}

export async function lieferantenPfandGesamt() {
  const alle = await getAll("lieferanten_pfand");
  const bezahlt = rund2(alle.reduce((s, e) => s + e.bezahlt, 0));
  const erhalten = rund2(alle.reduce((s, e) => s + e.erhalten, 0));
  return { bezahlt, erhalten, saldo: rund2(bezahlt - erhalten) };
}

export async function lieferantenPfandMonat(jahr, monat) {
  const monatStr = `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}`;
  const alle = await getAll("lieferanten_pfand");
  const zeilen = alle.filter((e) => lokalerMonat(e.datum) === monatStr);
  const bezahlt = rund2(zeilen.reduce((s, e) => s + e.bezahlt, 0));
  const erhalten = rund2(zeilen.reduce((s, e) => s + e.erhalten, 0));
  return { bezahlt, erhalten, saldo: rund2(bezahlt - erhalten) };
}

export async function verkaeufeJeProdukt(jahr, monat) {
  const monatStr = `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}`;
  const alle = await getAll("positionen");
  const vorgaenge = await getAll("kassiervorgaenge");
  const vorgangJeId = Object.fromEntries(vorgaenge.map((v) => [v.id, v]));
  const produkte = await getAll("produkte");
  const produktJeId = Object.fromEntries(produkte.map((p) => [p.id, p]));
  const gruppen = {};
  for (const p of alle) {
    if (p.ist_pfandrueckgabe) continue;
    const vorgang = vorgangJeId[p.vorgang_id];
    if (!vorgang || lokalerMonat(vorgang.datum) !== monatStr) continue;
    const produkt = produktJeId[p.produkt_id];
    const schluessel = `${vorgang.veranstaltung}::${p.produkt_id}`;
    const eintrag = gruppen[schluessel] || {
      veranstaltung: vorgang.veranstaltung,
      produkt_name: produkt ? produkt.name : "",
      anzahl: 0,
      betrag: 0,
    };
    eintrag.anzahl += p.menge;
    eintrag.betrag = rund2(eintrag.betrag + p.menge * p.einzelpreis);
    gruppen[schluessel] = eintrag;
  }
  return Object.values(gruppen).filter((g) => g.anzahl !== 0);
}

export async function wareneinkaufBericht(jahr, monat) {
  const monatStr = `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}`;
  const alle = await getAll("lagerbewegungen");
  const produkte = await getAll("produkte");
  const produktJeId = Object.fromEntries(produkte.map((p) => [p.id, p]));
  const gruppen = {};
  for (const l of alle) {
    if (l.typ !== "Wareneingang" || lokalerMonat(l.datum) !== monatStr) continue;
    const produkt = produktJeId[l.produkt_id];
    if (!produkt) continue;
    const eintrag = gruppen[l.produkt_id] || {
      produkt_id: l.produkt_id,
      name: produkt.name,
      menge: 0,
      netto: 0,
      mwst: 0,
      geschaetzt: false,
    };
    eintrag.menge += l.menge;
    // Ein erfasster Preis von 0,00 EUR ist kein realistischer
    // Einkaufspreis - wird deshalb wie nicht erfasst behandelt (Runde 46).
    const geschaetzt = l.einzelpreis == null || l.einzelpreis <= 0;
    const einzelpreis = geschaetzt ? produkt.einkaufspreis || 0 : l.einzelpreis;
    const satz = geschaetzt ? produkt.mwst_satz || 0 : l.mwst_satz || 0;
    eintrag.netto = rund2(eintrag.netto + einzelpreis * l.menge);
    eintrag.mwst = rund2(eintrag.mwst + (einzelpreis * l.menge * satz) / 100);
    eintrag.geschaetzt = eintrag.geschaetzt || geschaetzt;
    gruppen[l.produkt_id] = eintrag;
  }
  return Object.values(gruppen)
    .map((e) => ({ ...e, brutto: rund2(e.netto + e.mwst) }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Runde 44: GESAMTE (Lebenszeit, kein Zeitraumfilter) Netto-
// Wareneinkaufssumme ueber ALLE Wareneingaenge - Grundlage fuer den
// anteiligen Wareneinkaufsabzug in auswertungJeKasse(). Gleiches
// Fallback-Prinzip wie wareneinkaufBericht(): fehlt einzelpreis/mwst_satz
// an der Lagerbewegung (z.B. eine Alt-Buchung ohne erfassten Preis), wird
// ersatzweise der am Produkt hinterlegte einkaufspreis verwendet. Anders
// als wareneinkaufBericht() nur die reine Netto-Summe, keine Gruppierung
// nach Produkt.
export async function wareneinkaufGesamt() {
  const alle = await getAll("lagerbewegungen");
  const produkte = await getAll("produkte");
  const produktJeId = Object.fromEntries(produkte.map((p) => [p.id, p]));
  let netto = 0;
  for (const l of alle) {
    if (l.typ !== "Wareneingang") continue;
    const produkt = produktJeId[l.produkt_id];
    if (!produkt) continue;
    // Ein erfasster Preis von 0,00 EUR ist kein realistischer
    // Einkaufspreis - wird deshalb wie nicht erfasst behandelt (Runde 46).
    const geschaetzt = l.einzelpreis == null || l.einzelpreis <= 0;
    const einzelpreis = geschaetzt ? produkt.einkaufspreis || 0 : l.einzelpreis;
    netto = rund2(netto + einzelpreis * l.menge);
  }
  return rund2(netto);
}

// Vollstaendige Monatsabrechnung - Pendant zu repository.monatsabrechnung.
// WICHTIG: je_kasse rechnet hier - anders als auswertungJeKasse() - die
// Pfand-Gewinn-Verbuchung NICHT ein (reine Monatszahlen aus den
// Positionen), exakt wie am Rechner. Runde 44: "Gewinn" je Kasse ist ab
// hier Netto-Erloes (aus auswertungAusPositionen) MINUS dem tatsaechlichen
// Wareneinkauf DIESES MONATS (aus wareneinkaufBericht(), echte
// Nachbestellungs-/Wareneingangspreise), anteilig nach Erloesanteil
// verteilt (siehe wareneinkaufAnteile()) - nicht mehr der pro Position
// geschaetzte Einkaufspreis.
export async function monatsabrechnung(jahr, monat) {
  const monatStr = `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}`;
  const positionenAlle = await positionenMitKasse(monatStr);

  const kassenstuerzeAlle = await getAll("kassenstuerze");
  const kassensturzHistorie = kassenstuerzeAlle
    .filter((k) => lokalerMonat(k.datum) === monatStr)
    .sort((a, b) => (a.datum < b.datum ? -1 : 1));

  const entnahmeJeKasse = {};
  for (const v of VERANSTALTUNGEN) entnahmeJeKasse[v] = 0;
  for (const k of kassensturzHistorie) {
    if (!(k.veranstaltung in entnahmeJeKasse)) continue;
    entnahmeJeKasse[k.veranstaltung] = rund2(
      entnahmeJeKasse[k.veranstaltung] + (k.gezaehlter_betrag - k.naechster_startbetrag)
    );
  }

  const einzahlungenAlle = await getAll("bargeld_einzahlungen");
  const ausgabenAlle = await getAll("sonstige_ausgaben");
  const entnahmenAlle = await getAll("bargeld_entnahmen");
  const schiedsrichterAlle = await getAll("schiedsrichter_auszahlungen");

  const einzahlungJeKasse = await summeMonat(einzahlungenAlle, monatStr);
  const sonstigeAusgabenJeKasseM = await summeMonat(ausgabenAlle, monatStr);
  const schiedsrichterJeKasse = await summeMonat(schiedsrichterAlle, monatStr);
  const bargeldEntnahmenGebucht = entnahmenAlle
    .filter((e) => lokalerMonat(e.datum) === monatStr)
    .sort((a, b) => (a.datum < b.datum ? -1 : 1));

  const verkaeufe = await verkaeufeJeProdukt(jahr, monat);
  const gesamtMengeVerkauft = verkaeufe.reduce((s, v) => s + v.anzahl, 0);
  const wareneinkauf = await wareneinkaufBericht(jahr, monat);
  const gesamtMengeEingekauft = wareneinkauf.reduce((s, w) => s + w.menge, 0);
  const wareneinkaufGeschaetzt = wareneinkauf.some((w) => w.geschaetzt);
  const gesamtWareneinkaufNetto = rund2(wareneinkauf.reduce((s, w) => s + w.netto, 0));
  const gesamtVorsteuer = rund2(wareneinkauf.reduce((s, w) => s + w.mwst, 0));
  const gesamtWareneinkaufBrutto = rund2(gesamtWareneinkaufNetto + gesamtVorsteuer);

  // Runde 45: Wareneinsatz der in DIESEM MONAT verkauften Ware abziehen
  // (analog zu auswertungJeKasse), nicht mehr der komplette Wareneinkauf
  // des Monats (Runde 44) - sonst waere jeder Monat mit einer groesseren
  // Lieferung faelschlich ein Verlustmonat.
  // Runde 46: je Kasse UND Warengruppe (Getraenke/Speisen) in einem Schritt,
  // siehe auswertungNachKategorie().
  const preiseMonat = await einkaufspreiseJeProdukt();
  const { jeKasse, jeKasseKategorie, gesamtJeKategorie } = auswertungNachKategorie(
    positionenAlle,
    preiseMonat
  );
  const gesamtWareneinsatz = rund2(
    VERANSTALTUNGEN.reduce((s, v) => s + jeKasse[v].wareneinsatz, 0)
  );

  // Runde 61: Die allgemeinen Ausgaben des Monats mindern jetzt den Gewinn je
  // Kasse, nach Umsatzanteil verteilt (Runde 62). Bewusst nur auf Kassen-Ebene, nicht in den
  // Warengruppen-Zeilen: ob Reinigungsmittel den Getraenken oder den Speisen
  // zuzurechnen sind, laesst sich nicht sinnvoll beantworten. Der Bericht
  // weist den Abzug als eigene Zeile je Kasse aus, damit die Rechnung
  // "Getraenke + Speisen - allgemeine Ausgaben = Kasse" sichtbar aufgeht.
  // Runde 62: nach Umsatzanteil seit Jahresbeginn statt 50/50.
  const ausgabenAnteile = await allgemeineAusgabenAnteileMonat(jahr, monat);
  for (const v of VERANSTALTUNGEN) {
    const anteil = ausgabenAnteile[v] || 0;
    jeKasse[v].sonstige_ausgaben_anteil = anteil;
    // Runde 63: nur informativ - Bons werden in der Handkasse abgerechnet.
  }

  const gesamtErloes = rund2(VERANSTALTUNGEN.reduce((s, v) => s + jeKasse[v].erloes, 0));
  const gesamtGewinn = rund2(VERANSTALTUNGEN.reduce((s, v) => s + jeKasse[v].gewinn, 0));
  const gesamtPfand = rund2(VERANSTALTUNGEN.reduce((s, v) => s + jeKasse[v].pfand, 0));
  const gesamtUmsatzsteuer = rund2(
    VERANSTALTUNGEN.reduce((s, v) => s + jeKasse[v].mwst_7 + jeKasse[v].mwst_19, 0)
  );
  const gesamtSchiedsrichter = rund2(VERANSTALTUNGEN.reduce((s, v) => s + (schiedsrichterJeKasse[v] || 0), 0));
  const gesamtSonstigeAusgaben = rund2(
    VERANSTALTUNGEN.reduce((s, v) => s + (sonstigeAusgabenJeKasseM[v] || 0), 0)
  );
  const lieferantenPfand = await lieferantenPfandMonat(jahr, monat);
  const abschreibungen = await abschreibungenBericht(jahr, monat);
  const gesamtAbschreibungenWert = rund2(abschreibungen.reduce((s, a) => s + a.wert, 0));

  return {
    jahr,
    monat,
    je_kasse: jeKasse,
    // Runde 46: dieselben Kennzahlen nach Warengruppe -
    // {"Jugend": {"Getraenk": {...}, "Speise": {...}}, ...}. Die Werte je
    // Kasse oben sind exakt die Summe dieser beiden Zeilen.
    je_kasse_kategorie: jeKasseKategorie,
    // Ueber beide Kassen summiert - {"Getraenk": {...}, "Speise": {...}}.
    gesamt_je_kategorie: gesamtJeKategorie,
    schiedsrichter_je_kasse: schiedsrichterJeKasse,
    kassensturz_historie: kassensturzHistorie,
    entnahme_je_kasse: entnahmeJeKasse,
    einzahlung_je_kasse: einzahlungJeKasse,
    sonstige_ausgaben_je_kasse: sonstigeAusgabenJeKasseM,
    bargeld_entnahmen_gebucht: bargeldEntnahmenGebucht,
    verkaeufe_je_produkt: verkaeufe,
    gesamt_menge_verkauft: gesamtMengeVerkauft,
    wareneinkauf,
    gesamt_menge_eingekauft: gesamtMengeEingekauft,
    wareneinkauf_teilweise_geschaetzt: wareneinkaufGeschaetzt,
    gesamt_wareneinkauf_netto: gesamtWareneinkaufNetto,
    // Runde 45: Wareneinsatz der verkauften Ware (Grundlage des Gewinns),
    // bewusst getrennt vom bezahlten Wareneinkauf oben.
    gesamt_wareneinsatz: gesamtWareneinsatz,
    gesamt_vorsteuer: gesamtVorsteuer,
    gesamt_wareneinkauf_brutto: gesamtWareneinkaufBrutto,
    gesamt_erloes: gesamtErloes,
    gesamt_gewinn: gesamtGewinn,
    gesamt_pfand: gesamtPfand,
    lieferanten_pfand: lieferantenPfand,
    gesamt_schiedsrichter: gesamtSchiedsrichter,
    gesamt_ergebnis_nach_schiedsrichter: rund2(gesamtGewinn - gesamtSchiedsrichter),
    gesamt_sonstige_ausgaben: gesamtSonstigeAusgaben,
    // Runde 61: NICHT mehr "- gesamtSonstigeAusgaben" - die stecken seit dieser
    // Runde schon im Gewinn. Ein zweiter Abzug hier waere eine Doppelzaehlung.
    gesamt_ergebnis_nach_ausgaben: rund2(gesamtGewinn - gesamtSchiedsrichter),
    gesamt_umsatzsteuer: gesamtUmsatzsteuer,
    mwst_zahllast: rund2(gesamtUmsatzsteuer - gesamtVorsteuer),
    abschreibungen,
    gesamt_abschreibungen_wert: gesamtAbschreibungenWert,
  };
}

async function summeMonat(zeilen, monatStr) {
  const ergebnis = {};
  for (const v of VERANSTALTUNGEN) ergebnis[v] = 0;
  for (const z of zeilen) {
    if (lokalerMonat(z.datum) !== monatStr) continue;
    if (!(z.veranstaltung in ergebnis)) continue;
    ergebnis[z.veranstaltung] = rund2(ergebnis[z.veranstaltung] + z.betrag);
  }
  return ergebnis;
}

// ---------------------------------------------------------------------
// Bierdeckel (Runde 59): anschreiben lassen, spaeter bezahlen - Pendant zum
// Abschnitt "Bierdeckel (Runde 59)" in kiosk/repository.py.
//
// Getraenke werden als normaler Kassiervorgang mit deckel_id gebucht
// (kassiervorgangAbschliessen(..., deckelId)): Erloes, MwSt., Lager und
// Pfand zaehlen sofort, das Kassensturz-Soll aber nicht. Erst eine
// BAR-Zahlung (deckelZahlungErfassen, art='bar') erhoeht das Soll - fuer die
// eine physische Kasse, ohne Aufteilung auf Jugend/Senioren
// (veranstaltung = null). Ueberweisung und Ausbuchung senken nur den
// offenen Betrag des Deckels, nicht das Soll.
// ---------------------------------------------------------------------

export const DECKEL_ZAHLUNGSARTEN = ["bar", "ueberweisung", "ausbuchung"];
const DECKEL_NAMENSRAUM = "b7e1c2a4-5d3f-4e8a-9c61-2f0d4a7b8e19";
const DECKEL_ART_TEXT = {
  bar: "Bar bezahlt",
  ueberweisung: "Überweisung",
  ausbuchung: "Ausgebucht",
};

function deckelNameNormal(name) {
  return String(name ?? "").trim().split(/\s+/).filter(Boolean).join(" ");
}

// UUIDv5 (RFC 4122, SHA-1) - identisch zu Python uuid.uuid5.
async function uuidV5(namensraum, name) {
  const nsBytes = Uint8Array.from(
    namensraum.replace(/-/g, "").match(/../g).map((h) => parseInt(h, 16))
  );
  const nameBytes = new TextEncoder().encode(name);
  const eingabe = new Uint8Array(nsBytes.length + nameBytes.length);
  eingabe.set(nsBytes, 0);
  eingabe.set(nameBytes, nsBytes.length);
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-1", eingabe));
  const b = hash.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return (
    `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-` +
    `${hex.slice(16, 20)}-${hex.slice(20, 32)}`
  );
}

// Deterministische Deckel-ID aus dem Namen (Gross-/Kleinschreibung und
// Leerzeichen egal). Python nutzt casefold(); toLowerCase() ist dazu fuer
// deutsche Namen identisch - ausser bei "ß" (casefold -> "ss"), das hier
// ausdruecklich gleich behandelt wird.
export async function deckelIdFuerName(name) {
  const norm = deckelNameNormal(name).toLowerCase().replace(/ß/g, "ss");
  return uuidV5(DECKEL_NAMENSRAUM, norm);
}

export async function deckelAnlegen(name, benutzerName = null) {
  const anzeige = deckelNameNormal(name);
  if (!anzeige) throw new Error("Bitte einen Namen für den Deckel eingeben.");
  const id = await deckelIdFuerName(anzeige);
  if (await get("deckel", id)) return id;
  await put("deckel", {
    id,
    datum: jetzt(),
    name: anzeige,
    rechner: GERAET_NAME,
    geraet_id: await geraetId(),
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return id;
}

function deckelOffenBerechnen(vorgaenge, zahlungen) {
  const gebucht = vorgaenge.reduce((s, v) => s + v.gesamtbetrag, 0);
  const bezahlt = zahlungen.reduce((s, z) => s + z.betrag, 0);
  const offen = rund2(gebucht - bezahlt);
  return Math.abs(offen) < 0.005 ? 0 : offen;
}

export async function deckelOffen(deckelId) {
  const vorgaenge = (await getAll("kassiervorgaenge")).filter((v) => v.deckel_id === deckelId);
  const zahlungen = (await getAll("deckel_zahlungen")).filter((z) => z.deckel_id === deckelId);
  return deckelOffenBerechnen(vorgaenge, zahlungen);
}

// Alle Deckel mit offenem Betrag, offene zuerst, dann nach Name. Eintrag:
// {id, name, datum, offen, gebucht, bezahlt, letzteBuchung}.
export async function deckelUebersicht({ nurOffene = false } = {}) {
  const alleDeckel = await getAll("deckel");
  const alleVorgaenge = (await getAll("kassiervorgaenge")).filter((v) => v.deckel_id);
  const alleZahlungen = await getAll("deckel_zahlungen");
  const ergebnis = [];
  for (const d of alleDeckel) {
    const vorgaenge = alleVorgaenge.filter((v) => v.deckel_id === d.id);
    const zahlungen = alleZahlungen.filter((z) => z.deckel_id === d.id);
    const offen = deckelOffenBerechnen(vorgaenge, zahlungen);
    if (nurOffene && offen === 0) continue;
    const zeiten = [d.datum, ...vorgaenge.map((v) => v.datum), ...zahlungen.map((z) => z.datum)];
    ergebnis.push({
      id: d.id,
      name: d.name,
      datum: d.datum,
      offen,
      gebucht: rund2(vorgaenge.reduce((s, v) => s + v.gesamtbetrag, 0)),
      bezahlt: rund2(zahlungen.reduce((s, z) => s + z.betrag, 0)),
      letzteBuchung: zeiten.filter(Boolean).reduce((m, t) => (t > m ? t : m), ""),
    });
  }
  ergebnis.sort((a, b) => {
    const ga = a.offen === 0 ? 1 : 0;
    const gb = b.offen === 0 ? 1 : 0;
    if (ga !== gb) return ga - gb;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase(), "de");
  });
  return ergebnis;
}

export async function offeneDeckelGesamt() {
  const uebersicht = await deckelUebersicht();
  return rund2(uebersicht.reduce((s, e) => s + e.offen, 0));
}

function formatBetragDe(x) {
  return x.toFixed(2).replace(".", ",");
}

export async function deckelZahlungErfassen(
  deckelId,
  betrag,
  art = "bar",
  kommentar = null,
  benutzerName = null
) {
  if (!DECKEL_ZAHLUNGSARTEN.includes(art)) throw new Error("Ungültige Zahlungsart.");
  const b = rund2(Number(betrag));
  if (!Number.isFinite(b) || b <= 0) throw new Error("Der Betrag muss größer als 0 sein.");
  if (!(await get("deckel", deckelId))) throw new Error("Deckel nicht gefunden.");
  const offen = await deckelOffen(deckelId);
  if (b > offen + 0.005) {
    throw new Error(`Auf dem Deckel sind nur ${formatBetragDe(Math.max(offen, 0))} € offen.`);
  }
  const id = neueId();
  await put("deckel_zahlungen", {
    id,
    datum: jetzt(),
    deckel_id: deckelId,
    veranstaltung: null,
    betrag: b,
    art,
    kommentar: kommentar || null,
    storno_von: null,
    rechner: GERAET_NAME,
    geraet_id: await geraetId(),
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return id;
}

export async function deckelZahlungIstStorniert(zahlungId) {
  const alle = await getAll("deckel_zahlungen");
  return alle.some((z) => z.storno_von === zahlungId);
}

// Gegenbuchung (negativer Betrag, gleiche art, storno_von). Storno vom
// Storno und doppeltes Storno sind verboten.
export async function deckelZahlungStornieren(zahlungId, benutzerName = null, kommentar = null) {
  const z = await get("deckel_zahlungen", zahlungId);
  if (!z) throw new Error("Zahlung nicht gefunden.");
  if (z.storno_von) throw new Error("Ein Storno kann nicht erneut storniert werden.");
  if (await deckelZahlungIstStorniert(zahlungId)) {
    throw new Error("Diese Zahlung wurde bereits storniert.");
  }
  const id = neueId();
  await put("deckel_zahlungen", {
    id,
    datum: jetzt(),
    deckel_id: z.deckel_id,
    veranstaltung: null,
    betrag: rund2(-z.betrag),
    art: z.art,
    kommentar: kommentar || "Storno",
    storno_von: zahlungId,
    rechner: GERAET_NAME,
    geraet_id: await geraetId(),
    synced: false,
    synced_at: null,
    benutzer: benutzerName,
  });
  return id;
}

// Buchungen und Zahlungen eines Deckels, neueste zuerst. Eintrag: {typ
// ('Buchung'|'Zahlung'), art, id, datum, veranstaltung, betrag, text,
// storno_von, storniert, benutzer}.
export async function deckelVerlauf(deckelId) {
  const vorgaenge = (await getAll("kassiervorgaenge")).filter((v) => v.deckel_id === deckelId);
  const positionen = await getAll("positionen");
  const produkte = new Map((await getAll("produkte")).map((p) => [p.id, p.name]));
  const stornierteVorgaenge = new Set(vorgaenge.filter((v) => v.storno_von).map((v) => v.storno_von));
  const eintraege = [];
  for (const v of vorgaenge) {
    const text = positionen
      .filter((p) => p.vorgang_id === v.id)
      .map((p) => `${Math.abs(p.menge)}× ${produkte.get(p.produkt_id) ?? "?"}`)
      .join(", ");
    eintraege.push({
      typ: "Buchung",
      art: null,
      id: v.id,
      datum: v.datum,
      veranstaltung: v.veranstaltung,
      betrag: v.gesamtbetrag,
      text: (v.storno_von ? "Storno: " : "") + text,
      storno_von: v.storno_von ?? null,
      storniert: stornierteVorgaenge.has(v.id),
      benutzer: v.benutzer ?? null,
    });
  }
  const zahlungen = (await getAll("deckel_zahlungen")).filter((z) => z.deckel_id === deckelId);
  const stornierteZahlungen = new Set(zahlungen.filter((z) => z.storno_von).map((z) => z.storno_von));
  for (const z of zahlungen) {
    const basis = DECKEL_ART_TEXT[z.art] ?? "Zahlung";
    let text = z.storno_von ? `Storno ${basis}` : basis;
    if (z.kommentar && !z.storno_von) text += ` - ${z.kommentar}`;
    eintraege.push({
      typ: "Zahlung",
      art: z.art,
      id: z.id,
      datum: z.datum,
      veranstaltung: z.veranstaltung ?? null,
      betrag: z.betrag,
      text,
      storno_von: z.storno_von ?? null,
      storniert: stornierteZahlungen.has(z.id),
      benutzer: z.benutzer ?? null,
    });
  }
  eintraege.sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0));
  return eintraege;
}

// Bar-Zahlungen auf Deckel (inkl. Stornos) seit dem Zeitpunkt - nur diese
// landen im Kassensturz-Soll.
async function deckelZahlungenBarSumme(seit) {
  const alle = await getAll("deckel_zahlungen");
  return rund2(
    alle.filter((z) => z.art === "bar" && z.datum > seit).reduce((s, z) => s + z.betrag, 0)
  );
}

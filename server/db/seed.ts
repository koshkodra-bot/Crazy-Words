import type { Difficulty } from '../../shared/types';

// Startbegriffe. Werden beim allerersten Start in die Datenbank geschrieben.
// Danach verwaltest du alles im Adminbereich.
const SEED: Record<string, { d: Difficulty; terms: string }> = {
  'Kuriose Kombis': {
    d: 2,
    terms:
      'unangenehmes Kind,müder Pirat,nervöser Zahnarzt,romantischer Roboter,beleidigter Kaktus,sportliche Oma,peinlicher Onkel,hungriger Vampir,schüchterner Drache,geheimer Agent,stolzer Hahn,gestresster Weihnachtsmann,eitler Pfau,verliebter Pinguin,frecher Papagei,langsamer Rennwagen,lauter Bibliothekar,verwirrter Tourist,glücklicher Montag,kalter Kaffee,teures Hobby,heimlicher Snack,falscher Alarm,verlorener Socken,kaputtes Velo,fauler Sonntag,wilde Party,strenge Lehrerin,neugierige Nachbarin,schlechter Witz',
  },
  Alltag: {
    d: 1,
    terms:
      'Zahnbürste,Regenschirm,Wecker,Staubsauger,Kühlschrank,Schlüsselbund,Waschmaschine,Briefkasten,Fernbedienung,Sofa,Badewanne,Einkaufswagen,Bügeleisen,Treppe,Abfallsack,Spiegel,Kopfkissen,Handtuch',
  },
  Essen: {
    d: 1,
    terms:
      'Fondue,Raclette,Pizza,Spaghetti,Gipfeli,Schokolade,Popcorn,Zwiebel,Glace,Rösti,Banane,Kaffee,Sushi,Brezel,Honig,Knoblauch,Zopf,Bratwurst',
  },
  Tiere: {
    d: 1,
    terms:
      'Giraffe,Pinguin,Murmeltier,Krokodil,Kuh,Faultier,Qualle,Elefant,Eichhörnchen,Hamster,Papagei,Igel,Tintenfisch,Steinbock,Schnecke,Fledermaus',
  },
  Berufe: {
    d: 1,
    terms:
      'Zahnärztin,Pilot,Bäcker,Lehrerin,Feuerwehrmann,Bergführer,Coiffeuse,Polizist,Gärtner,Astronautin,Pöstler,Kellnerin,Tierärztin,Schreiner,Zauberer',
  },
  Freizeit: {
    d: 1,
    terms:
      'Skifahren,Karaoke,Zelten,Bowling,Sauna,Wandern,Flohmarkt,Kino,Trampolin,Schlittschuhlaufen,Grillieren,Jassen,Puzzle,Fitnessstudio,Achterbahn,Brettspiel',
  },
  Schweiz: {
    d: 2,
    terms:
      'Matterhorn,Sackmesser,Kuhglocke,Alphorn,Postauto,Fasnacht,Seilbahn,Bundeshaus,Schwingfest,Zmorge,Rheinfall,Halbtax,Kuckucksuhr,Landsgemeinde,Chilbi',
  },
  Gefühle: {
    d: 2,
    terms:
      'Heimweh,Lampenfieber,Langeweile,Eifersucht,Glück,Ohrwurm,Muskelkater,Fernweh,Vorfreude,Schadenfreude,Liebeskummer,Fremdschämen,Torschlusspanik',
  },
  Technik: {
    d: 1,
    terms:
      'Smartphone,WLAN,Drucker,Passwort,Selfie,Navi,Akku,Drohne,Roboter,Spielkonsole,Kopfhörer,Mikrowelle,Elektroauto,Podcast',
  },
  Redewendungen: {
    d: 3,
    terms:
      'Schwein haben,Tomaten auf den Augen,ins Fettnäpfchen treten,die Katze im Sack kaufen,auf Wolke sieben,den Faden verlieren,Hals über Kopf,ein Brett vor dem Kopf,die Nadel im Heuhaufen,Eulen nach Athen tragen',
  },
};

export function seedTerms() {
  return Object.entries(SEED).flatMap(([category, { d, terms }]) =>
    terms.split(',').map((text) => ({ text: text.trim(), category, difficulty: d })),
  );
}

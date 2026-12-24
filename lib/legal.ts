// Facts the terms (/podmienky) and privacy page (/sukromie) name. Peter fills what is still open.

/** Date shown on both pages; change it with every real change of either text. */
export const LEGAL_UPDATED = "2026-12-23";

export const LEGAL_FACTS: Record<string, string> = {
  OPERATORS: "Peter Nemčok a Radoslav Nemec, dvaja plnoletí študenti",
  OPERATORS_SHORT: "Peter Nemčok a Radoslav Nemec",
  OPERATORS_SHORT_EN: "Peter Nemčok and Radoslav Nemec",
  OPERATORS_EN: "Peter Nemčok and Radoslav Nemec, two adult students",
  // Peter, 2026-11-03.
  ADDRESS: "Turnianska 3, 851 07 Bratislava-Petržalka",
  CONTROLLERS:
    "Túruj robia Peter Nemčok a Radoslav Nemec. O vašich údajoch rozhodujeme spoločne, preto sme spoloční prevádzkovatelia (čl. 26 nariadenia (EÚ) 2016/679, ďalej GDPR). Medzi sebou sme sa dohodli, že žiadosti o údaje vybavuje Peter Nemčok a Radoslav Nemec ho zastúpi, keď nemôže. Napísať však môžete ktorémukoľvek z nás a svoje práva môžete uplatniť voči obom.",
  DB_ACCESS:
    "Prístup k databáze má len Peter Nemčok a jeho účty sú chránené dvojfázovým overením (2FA). Kód Túruja môže okrem neho meniť aj náš spolupracovník z firmy Webikon s.r.o., ktorý pomáha s aplikáciou pre iPhone. Priamy prístup k databáze nemá.",
  // English of the two sentences above, for content/legal/sukromie.en.ts.
  CONTROLLERS_EN:
    "Túruj is made by Peter Nemčok and Radoslav Nemec. We decide about your data together, so we are joint controllers (art. 26 of Regulation (EU) 2016/679, the GDPR). Between us we agreed that Peter Nemčok handles data requests and Radoslav Nemec stands in for him when he cannot. You can still write to either of us and use your rights against both.",
  DB_ACCESS_EN:
    "Only Peter Nemčok can reach the database, and his accounts are protected by two-factor authentication (2FA). Besides him, a colleague from Webikon s.r.o. who helps with the iPhone app can change Túruj's code. This colleague has no direct access to the database.",
};

/** Placeholders left open: a test keeps them off the live site. */
export function openFacts(): string[] {
  return Object.entries(LEGAL_FACTS).filter(([, v]) => v.includes("[doplníme]")).map(([k]) => k);
}

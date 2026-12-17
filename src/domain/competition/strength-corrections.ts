/**
 * Pisos de força para clubes cujo histórico importado é insuficiente e, por isso,
 * reduz artificialmente o rating calculado. O piso nunca enfraquece um clube.
 */
export const CLUB_STRENGTH_FLOORS: Readonly<Record<string, number>> = {
  "mt-mixto": 80,
  "mt-operario-ms": 80,
  "mt-cuiaba": 82,
  "mt-luverdense": 70,
  "mt-naviraiense": 72,
  "mt-aguia-negra": 70,

  "sc-chapecoense": 78,
  "sc-criciuma": 78,
  "sc-avai": 77,
  "sc-figueirense": 74,
  "sc-joinville": 71,
  "sc-brusque": 73,

  "pa-paysandu": 80,
  "pa-aguia-de-maraba": 70,
  "pa-tuna": 68,
  "al-csa": 74,
  "al-asa": 69,
  "ma-moto-club": 72,
  "ma-maranhao": 72,
  "df-gama": 74,
  "am-manaus": 74,
  "am-nacional": 70,
  "se-sergipe": 72,
  "pi-river": 72,
  "ac-rio-branco": 72,
  "ap-macapa": 65,
  "ap-ypiranga": 65,
  "pb-campinense": 72,
};

export function applyClubStrengthFloors(strengths: ReadonlyMap<string, number>): Map<string, number> {
  const corrected = new Map(strengths);
  for (const [clubId, floor] of Object.entries(CLUB_STRENGTH_FLOORS)) {
    corrected.set(clubId, Math.max(corrected.get(clubId) ?? 0, floor));
  }
  return corrected;
}

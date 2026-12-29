'use strict';
// Ashtakoota Guna Milan (36 points). Pure functions, no dependencies.
// Input: the Moon sign (rashi) and birth star (nakshatra) of each person.
// Tables follow the commonly published Ashtakoota method. Sources differ on a few cells
// (mainly Gana and Vashya); the tables below are plain data so they are easy to change.

const RASHI = ['Mesha', 'Vrishabha', 'Mithuna', 'Karka', 'Simha', 'Kanya', 'Tula', 'Vrishchika', 'Dhanu', 'Makara', 'Kumbha', 'Meena'];
const RASHI_EN = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
const NAK = ['Ashwini', 'Bharani', 'Krittika', 'Rohini', 'Mrigashira', 'Ardra', 'Punarvasu', 'Pushya', 'Ashlesha', 'Magha', 'Purva Phalguni', 'Uttara Phalguni', 'Hasta', 'Chitra', 'Swati', 'Vishakha', 'Anuradha', 'Jyeshtha', 'Mula', 'Purva Ashadha', 'Uttara Ashadha', 'Shravana', 'Dhanishta', 'Shatabhisha', 'Purva Bhadrapada', 'Uttara Bhadrapada', 'Revati'];

// Which rashis each nakshatra can fall in (index into RASHI). Some stars straddle two signs.
const NAK_RASHI = [[0], [0], [0, 1], [1], [1, 2], [2], [2, 3], [3], [3], [4], [4], [4, 5], [5], [5, 6], [6], [6, 7], [7], [7], [8], [8], [8, 9], [9], [9, 10], [10], [10, 11], [11], [11]];

const LORD = ['Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Saturn', 'Jupiter'];
const VARNA = [3, 2, 1, 4, 3, 2, 1, 4, 3, 2, 1, 4];   // 4 Brahmin, 3 Kshatriya, 2 Vaishya, 1 Shudra, by rashi
const VARNA_NAME = { 1: 'Shudra', 2: 'Vaishya', 3: 'Kshatriya', 4: 'Brahmin' };

// Vashya group by rashi: C chatushpada, D dwipad (human), J jalachara, V vanachara, K keeta.
// Dhanu and Makara are split by degree in theory; we only know the star, so it decides the half.
const VASHYA = ['C', 'C', 'D', 'J', 'V', 'D', 'D', 'K', 'D', 'C', 'D', 'J'];
function vashyaOf(r, n) {
  if (r === 8) return n === 18 ? 'D' : 'C';           // Dhanu: Mula = first half (human), Purva/Uttara Ashadha = second half
  if (r === 9) return n === 20 ? 'C' : 'J';           // Makara: Uttara Ashadha = first half, Shravana/Dhanishta = second half
  return VASHYA[r];
}
const VG = ['C', 'D', 'J', 'V', 'K'];
const VASHYA_PTS = [   // rows: bride group, columns: groom group, order C D J V K
  [2, 1, 1, 0.5, 1],
  [1, 2, 0.5, 0, 1],
  [1, 0.5, 2, 1, 1],
  [0, 0, 0, 2, 0],
  [1, 1, 1, 0, 2]];

const YONI_NAMES = ['Horse', 'Elephant', 'Sheep', 'Serpent', 'Dog', 'Cat', 'Rat', 'Cow', 'Buffalo', 'Tiger', 'Deer', 'Monkey', 'Mongoose', 'Lion'];
const YONI = [0, 1, 2, 3, 3, 4, 5, 2, 5, 6, 6, 7, 8, 9, 8, 9, 10, 10, 4, 11, 12, 11, 13, 0, 13, 7, 1];
const YONI_PTS = [
  [4, 2, 2, 3, 2, 2, 2, 1, 0, 1, 3, 3, 2, 1],
  [2, 4, 3, 3, 2, 2, 2, 2, 3, 1, 2, 3, 2, 0],
  [2, 3, 4, 2, 1, 2, 1, 3, 3, 1, 2, 0, 3, 1],
  [3, 3, 2, 4, 2, 1, 1, 1, 1, 2, 2, 2, 0, 2],
  [2, 2, 1, 2, 4, 2, 1, 2, 2, 1, 0, 2, 1, 1],
  [2, 2, 2, 1, 2, 4, 0, 2, 2, 1, 3, 3, 2, 1],
  [2, 2, 1, 1, 1, 0, 4, 2, 2, 2, 2, 2, 1, 2],
  [1, 2, 3, 1, 2, 2, 2, 4, 3, 0, 3, 2, 2, 1],
  [0, 3, 3, 1, 2, 2, 2, 3, 4, 1, 2, 2, 2, 1],
  [1, 1, 1, 2, 1, 1, 2, 0, 1, 4, 1, 1, 2, 1],
  [3, 2, 2, 2, 0, 3, 2, 3, 2, 1, 4, 2, 2, 1],
  [3, 3, 0, 2, 2, 3, 2, 2, 2, 1, 2, 4, 3, 2],
  [2, 2, 3, 0, 1, 2, 1, 2, 2, 2, 2, 3, 4, 2],
  [1, 0, 1, 2, 1, 1, 2, 1, 1, 1, 1, 2, 2, 4]];

const GANA = [0, 1, 2, 1, 0, 1, 0, 0, 2, 2, 1, 1, 0, 2, 0, 2, 0, 2, 2, 1, 1, 0, 2, 2, 1, 1, 0];   // 0 Deva, 1 Manushya, 2 Rakshasa
const GANA_NAMES = ['Deva', 'Manushya', 'Rakshasa'];
const GANA_PTS = [[6, 5, 1], [5, 6, 0], [1, 0, 6]];   // symmetric table, so bride/groom order does not matter here

const NADI = [0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2];   // 0 Adi, 1 Madhya, 2 Antya
const NADI_NAMES = ['Adi', 'Madhya', 'Antya'];

// Natural planetary friendship: 2 friend, 1 neutral, 0 enemy (row looks at column).
const PL = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
const FRIEND = [
  [1, 2, 2, 1, 2, 0, 0],
  [2, 1, 1, 2, 1, 1, 1],
  [2, 2, 1, 0, 2, 1, 1],
  [2, 0, 1, 1, 1, 2, 1],
  [2, 2, 2, 0, 1, 0, 1],
  [0, 0, 1, 2, 1, 1, 2],
  [0, 0, 0, 2, 1, 2, 1]];

const rashiIndex = v => { const s = String(v || '').trim().toLowerCase(); return RASHI.findIndex(x => x.toLowerCase() === s); };
const nakIndex = v => { const s = String(v || '').trim().toLowerCase(); return NAK.findIndex(x => x.toLowerCase() === s); };
const nakFitsRashi = (n, r) => NAK_RASHI[n].includes(r);

function maitri(l1, l2) {
  if (l1 === l2) return 5;
  const a = FRIEND[PL.indexOf(l1)][PL.indexOf(l2)], b = FRIEND[PL.indexOf(l2)][PL.indexOf(l1)], s = [a, b].sort().join('');
  if (s === '22') return 5; if (s === '12') return 4; if (s === '11') return 3; if (s === '02') return 1; if (s === '01') return 0.5; return 0;
}
const friendly = (l1, l2) => l1 === l2 || (FRIEND[PL.indexOf(l1)][PL.indexOf(l2)] === 2 && FRIEND[PL.indexOf(l2)][PL.indexOf(l1)] === 2);

// bride and groom: { rashi: 'Karka', nakshatra: 'Pushya' } (names as in RASHI and NAK)
function gunaMilan(bride, groom) {
  const br = rashiIndex(bride.rashi), gr = rashiIndex(groom.rashi), bn = nakIndex(bride.nakshatra), gn = nakIndex(groom.nakshatra);
  if ([br, gr, bn, gn].some(x => x < 0)) throw new Error('Rashi and nakshatra are needed for both people.');
  if (!nakFitsRashi(bn, br) || !nakFitsRashi(gn, gr)) throw new Error('That nakshatra does not fall in that rashi.');
  const k = [];
  const add = (key, name, max, got, note) => k.push({ key, name, max, got, note });

  add('varna', 'Varna', 1, VARNA[gr] >= VARNA[br] ? 1 : 0, `${VARNA_NAME[VARNA[br]]} / ${VARNA_NAME[VARNA[gr]]}`);
  const bv = vashyaOf(br, bn), gv = vashyaOf(gr, gn);
  add('vashya', 'Vashya', 2, VASHYA_PTS[VG.indexOf(bv)][VG.indexOf(gv)], '');
  const t1 = ((gn - bn + 27) % 27 + 1) % 9, t2 = ((bn - gn + 27) % 27 + 1) % 9, bad = x => x === 3 || x === 5 || x === 7;
  add('tara', 'Tara', 3, (bad(t1) ? 0 : 1.5) + (bad(t2) ? 0 : 1.5), '');
  add('yoni', 'Yoni', 4, YONI_PTS[YONI[bn]][YONI[gn]], `${YONI_NAMES[YONI[bn]]} / ${YONI_NAMES[YONI[gn]]}`);
  const l1 = LORD[br], l2 = LORD[gr];
  add('maitri', 'Graha Maitri', 5, maitri(l1, l2), `${l1} / ${l2}`);
  add('gana', 'Gana', 6, GANA_PTS[GANA[bn]][GANA[gn]], `${GANA_NAMES[GANA[bn]]} / ${GANA_NAMES[GANA[gn]]}`);
  const d = (gr - br + 12) % 12 + 1, bhBad = [2, 12, 5, 9, 6, 8].includes(d);
  add('bhakoot', 'Bhakoot', 7, bhBad ? 0 : 7, bhBad ? `Signs are ${d} apart` : '');
  add('nadi', 'Nadi', 8, NADI[bn] === NADI[gn] ? 0 : 8, `${NADI_NAMES[NADI[bn]]} / ${NADI_NAMES[NADI[gn]]}`);

  const total = k.reduce((t, x) => t + x.got, 0), fr = friendly(l1, l2), find = key => k.find(x => x.key === key);
  const doshas = [];
  if (find('nadi').got === 0) doshas.push({ name: 'Nadi dosha', note: 'Both have the same Nadi.' + (br === gr && bn !== gn ? ' Often set aside when the Moon sign is the same.' : bn === gn && br !== gr ? ' Often set aside when the star is the same but the signs differ.' : '') });
  if (find('bhakoot').got === 0) doshas.push({ name: 'Bhakoot dosha', note: fr ? 'Usually set aside because the two Moon sign lords are friends.' : 'The Moon signs are in a 2/12, 5/9 or 6/8 position.', softened: fr });
  if (find('gana').got <= 1) doshas.push({ name: 'Gana dosha', note: 'Temperaments differ: ' + find('gana').note + '.' + (fr ? ' Often set aside because the sign lords are friends.' : ''), softened: fr });
  const verdict = total >= 32 ? 'Excellent' : total >= 25 ? 'Very good' : total >= 18 ? 'Acceptable' : 'Low';
  return { total, max: 36, verdict, kootas: k, doshas };
}

// Who is the bride? Man + Woman is clear. Otherwise the first person is treated as the groom.
function roles(aGender, bGender, a, b) {
  if (aGender === 'Woman' && bGender === 'Man') return { bride: a, groom: b, assumed: false };
  if (aGender === 'Man' && bGender === 'Woman') return { bride: b, groom: a, assumed: false };
  return { bride: b, groom: a, assumed: true };
}

function manglikNote(a, b) {
  const yes = x => x === 'Yes' || x === 'Anshik', no = x => x === 'No';
  if (yes(a) && yes(b)) return 'Both are Manglik: traditionally considered balanced.';
  if ((yes(a) && no(b)) || (no(a) && yes(b))) return 'One is Manglik and the other is not: many families ask an astrologer about this.';
  return '';
}




module.exports={gunaMilan,roles,manglikNote,RASHI,NAK};

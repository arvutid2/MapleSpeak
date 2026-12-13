// The 423 labels are the MeowDB map list documented by the inspected
// maple-classic-exp-tracker project. They are used only as a local validation
// dictionary; no native capture or overlay code was copied.
const MAP_NAMES = ["1st Accompaniment <1st Stage>","1st Accompaniment <2nd Stage>","1st Accompaniment <3rd Stage>","1st Accompaniment <4th stage>","1st Accompaniment <Bonus>","1st Accompaniment <Exit>","1st Accompaniment <Last Stage>","3-Way Road-Split","A Hill West of Henesys","A Look-Out Shed Around the Beach","A Split Road","Amherst","Amherst Department Store","Amherst Townstreet","Amherst Weapon Store","An Empty House","Another Entrance","Another Path","Another Sanctuary","Ant Tunnel For Bowman","Ant Tunnel I","Ant Tunnel II","Ant Tunnel III","Ant Tunnel IV","Ant Tunnel Park","B1 <Area 1>","B1 <Area 2>","B1 <Subway Depot>","B2 <Area 1>","B2 <Area 2>","B2 <Subway Depot>","B3 <Area 1>","B3 <Area 2>","B3 <Area 3>","B3 <Subway Depot>","Backalley Semi-Basement","Beach Hunting Ground","Before Takeoff <To Ellinia>","Before Takeoff <To Orbis>","Bowman Instructional School","Bygone Days","Cabin <To Ellinia>","Cabin <To Orbis>","Cabin of the Forsaken","Caution Falling Down","Cave Fairy Department Store","Cave Fairy Sanctuary","Cave Within the Cave","Chief's Residence","Clang and Lorang","Cloud Park I","Cloud Park II","Cloud Park III","Cloud Park IV","Cloud Park V","Cloud Park VI","Coconut Harvest","Cold Field I","Cold Field II","Collision of Ice and Fire","Construction Site North of Kerning City","Damp Forest","Damp Tree-Forest","Dangerous Cliff","Dangerous Croko I","Dangerous Croko II","Dangerous Forest","Dangerous Steam","Dangerous Valley","Dangerous Valley II","Dark Cave","Dead Mine I","Dead Mine II","Dead Mine III","Dead Mine IV","Decayed Tunnel I","Decayed Tunnel II","Decayed Tunnel III","Deep Ant Tunnel I","Deep Ant Tunnel II","Deep Forest","Deep Valley I","Deep Valley II","Deep Valley III","Dilapidated Tomb","Disposed Flower Garden","Downstairs at the Forest","Drake Hunting Ground","Drake's Meal Table","Dungeon, Southern Forest I","Dungeon, Southern Forest II","Dungeon, Southern Forest III","Dungeon, Southern Forest IV","East Domain of Perion","East Entrance to Mushroom Town","East Rocky Mountain I","East Rocky Mountain II","East Rocky Mountain III","East Rocky Mountain IV","East Rocky Mountain V","East Rocky Mountain VI","East Rocky Mountain VII","El Nath","El Nath Department Store","El Nath Market","El Nath Weapon Store","Ellinia","Ellinia Department Store","Ellinia Station","Ellinia Weapon Store","Entrance to Orbis Tower","Florina Beach","Forbidden Entrance","Forest West of Henesys","Forest of Dead Trees I","Forest of Dead Trees II","Forest of Dead Trees III","Forest of Dead Trees IV","Forgotten Dungeon Tunnel","Forgotten Entrance I","Forgotten Entrance II","Forgotten Entrance III","Forgotten Hollow","Forgotten Hollow Instance 080003000","Forgotten Hollow Instance 080003100","Forgotten Hollow Instance 080003200","Forgotten Hollow Instance 080003300","Forgotten Hollow Instance 080003500","Free Market <10>","Free Market <11>","Free Market <1>","Free Market <2>","Free Market <3>","Free Market <4>","Free Market <5>","Free Market <6>","Free Market <7>","Free Market <8>","Free Market <9>","Free Market Entrance","G* Coconut Season","Garden of Darkness I","Garden of Darkness II","Garden of Green I","Garden of Green II","Garden of Red I","Garden of Red II","Garden of Yellow I","Garden of Yellow II","Golem's Temple I","Golem's Temple II","Golem's Temple III","Golem's Temple IV","Guild Head Quarters<Hall of Fame>","Henesys","Henesys Department Store","Henesys Dungeon Entrance","Henesys Hair Salon","Henesys Hunting Ground I","Henesys Hunting Ground II","Henesys Hunting Ground III","Henesys Market","Henesys Park","Henesys Plastic Surgery","Henesys Skin-Care","Henesys Town Hall","Henesys Townstreet","Henesys Weapon Store","Holy Ground at the Snowfield","Hot Sand","Hunting Ground Middle of the Forest I","Hunting Ground Middle of the Forest II","Hunting Ground in the Deep Forest I","Hunting Ground in the Deep Forest II","Ice Valley I","Ice Valley II","Icy Cold Field","In a Small Forest","Kerning City","Kerning City Civic Center","Kerning City Construction Site","Kerning City Hair Salon","Kerning City Middle Forest I","Kerning City Middle Forest II","Kerning City Middle Forest III","Kerning City Pharmacy","Kerning City Repair Shop","Kerning City Self-Defence Item Store","L Forest I","L Forest II","L Forest III","Land of Wild Boar","Leaving the Event","Line 1 <Area 1>","Line 1 <Area 2>","Line 1 <Area 3>","Line 1 <Area 4>","Line 2 <Area 1>","Line 2 <Area 2>","Line 2 <Area 3>","Lingering Regret","Lith Harbor","Lith Harbor Armor Shop","Lith Harbor Department Store","Lith Harbor Weapon Shop","Lorang Lorang","Lorang Lorang Lorang","Lorang and Clang","Magic Library","Magician's Tree Dungeon","Maple Hill","Marr's Forest","Monkey Forest I","Monkey Forest II","Monkey Swamp I","Monkey Swamp II","Monkey Swamp III","Mushroom Garden","Mushroom Town","Mushroom Town - West Entrance","Mushroom Town Townstreet","Niora Hospital","Northern Top of Construction Site","Old Man's House","Orbis","Orbis Department Store","Orbis Hair Salon","Orbis Park","Orbis Plastic Surgery","Orbis Skin-Care","Orbis Ticketing Booth","Orbis Tower <10th Floor>","Orbis Tower <11th Floor>","Orbis Tower <12th Floor>","Orbis Tower <13th Floor>","Orbis Tower <14th Floor>","Orbis Tower <15th Floor>","Orbis Tower <1st Floor>","Orbis Tower <2nd Floor>","Orbis Tower <3rd Floor>","Orbis Tower <4th Floor>","Orbis Tower <5th Floor>","Orbis Tower <6th Floor>","Orbis Tower <7th Floor>","Orbis Tower <8th Floor>","Orbis Tower <9th Floor>","Orbis Tower <Hidden Room>","Orbis Weapon Store","Over the Wall","Perilous Descent I","Perilous Descent II","Perilous Descent III","Perion","Perion Department Store","Perion Dungeon Entrance","Perion Street Corner","Perion Weapon Store","Pet-Walking Road","Physical Fitness Test <Easy Level 1>","Physical Fitness Test <Easy Level 2>","Physical Fitness Test <Easy Level 3>","Physical Fitness Test <Easy Waiting Room>","Physical Fitness Test <Level 1>","Physical Fitness Test <Level 2>","Physical Fitness Test <Level 3>","Physical Fitness Test <Level 4>","Physical Fitness Test <Normal Level 1>","Physical Fitness Test <Normal Level 2>","Physical Fitness Test <Normal Level 3>","Physical Fitness Test <Normal Waiting Room>","Physical Fitness Test <Waiting Room>","Pig Park","Pig Park II","Precipice of Darkness","Primeval Forest I","Primeval Forest II","Primeval Forest III","Receiving the Reward For the Event","Regular Sauna","Right Around Lith Harbor","Rocky Road I","Rocky Road II","Rocky Road III","Sanctuary Entrance I","Sanctuary Entrance II","Sanctuary Entrance III","Sanctuary Entrance IV","Sharp Cliff I","Sharp Cliff II","Sleepy Dungeon I","Sleepy Dungeon II","Sleepy Dungeon III","Sleepy Dungeon IV","Sleepy Dungeon V","Sleepywood","Sleepywood Hotel","Snail Field of Flowers","Snail Garden","Snail Hunting Ground I","Snail Hunting Ground II","Snail Hunting Ground III","Snowy Hill","Someone Else's Grave","Someone Else's House","Southperry","Southperry Armor Store","Stairway to the Sky I","Stairway to the Sky II","Station Tunnel <To Ellinia>","Station<To Ellinia>","Strolling Path","Strolling Path II","Subway Ticketing Booth","Sunset Sky","Swampy Land in a Deep Forest","The Blue Mushroom Forest","The Breathing Rock","The Burnt Land I","The Burnt Land II","The Burnt Land III","The Burnt Land IV","The Burnt Land V","The Cave of Evil Eye I","The Cave of Evil Eye II","The Cave of Evil Eye III","The Cave of Evil Eye IV","The Cave of Trial I","The Cave of Trial II","The Cave of Trial III","The Circulation Desk","The Crown-Flyer","The Cursed Sanctuary","The Deep Forest of Patience <Step 1>","The Deep Forest of Patience <Step 2>","The Deep Forest of Patience <Step 3>","The Deep Forest of Patience <Step 4>","The Deep Forest of Patience <Step 5>","The Deep Forest of Patience <Step 6>","The Deep Forest of Patience <Step 7>","The Door to Zakum","The End of Fleeting Light","The Entrance of Golem's Temple","The Faded Canopy","The Field East of Amherst","The Field South of Ellinia","The Field Up North of Ellinia","The Field West of Amherst","The Forest East of Henesys","The Forest North of Ellinia","The Forest South of Ellinia","The Forest of Evil I","The Forest of Evil II","The Forest of Patience <Step 1>","The Forest of Patience <Step 2>","The Forest of Patience <Step 3>","The Forest of Patience <Step 4>","The Forest of Patience <Step 5>","The Forest of Wisdom","The Grave of Mushmom","The Hermit's Cabin","The Hill East of Henesys","The Land of Wild Boar II","The Murky Swamp","The Passage","The Pig Beach","The Rain-Forest East of Henesys","The Resting Spot, Pig Park","The Road to Garden of 3 Colors","The Road to the Dungeon","The Swamp of Despair I","The Swamp of Despair II","The Swamp of Despair III","The Tree That Grew I","The Tree That Grew II","The Tree That Grew III","The Tree Tunnel At the Forest Up North","The Tunnel That Lost Light I","The Tunnel That Lost Light II","The Valley of Death","Thicket Around the Beach I","Thicket Around the Beach II","Thicket Around the Beach III","Thief's Construction Site","Thieves' Hideout","To Ellinia","To Orbis","Tomato Field","Top of the Hill","Transfer Area","Tree Dungeon, Forest Up North I","Tree Dungeon, Forest Up North II","Tree Dungeon, Forest Up North III","Tree Dungeon, Forest Up North IV","Tree Dungeon, Forest Up North IX","Tree Dungeon, Forest Up North V","Tree Dungeon, Forest Up North VI","Tree Dungeon, Forest Up North VII","Tree Dungeon, Forest Up North VIII","Tree Dungeon, Monkey Forest I","Tree Dungeon, Monkey Forest II","Truth Booth","Up and Up <Level 1>","Up and Up <Level 2>","Up and Up <Level 3>","Utah's Pig Farm","VIP Sauna","Warrior's Rocky Mountain","Warriors' Sanctuary","Watch Out for Icy Path I","Watch Out for Icy Path II","West Domain of Perion","West Rocky Mountain I","West Rocky Mountain II","West Rocky Mountain III","West Rocky Mountain IV","West Street Corner of Perion","Wild Kargo's Area","Wolf Territory I","Wolf Territory II","Wolf Territory III","Wolf Territory IV","Wolf Territory V","Yellow Mushroom House"] as const;

// The inspected 423-label list predates a few Classic map labels visible in
// the native helper. Keep these measured additions separate so the source
// dictionary remains auditable instead of silently accepting arbitrary text.
// Keep the Roman-numeral variants as separate exact entries: fuzzy matching
// must never turn a real `II` transition into the neighboring `III` map.
const VERIFIED_NATIVE_MAP_NAMES = ['Excavation Site I', 'Excavation Site II', 'Excavation Site III', 'Excavation Site <Camp>'] as const;
// Some Classic maps are not part of the original 423-label pack. Keep each
// measured from a real MapleStory capture, rather than accepting arbitrary
// event-looking OCR text.
const VERIFIED_CAPTURED_MAP_NAMES = [
  'Happyville',
  'Guild Headquarters <Harbor Registry Offices>',
] as const;
// Classic Free Market has numbered rooms beyond the original 423-label pack.
// Keep these explicit rather than allowing arbitrary numeric suffixes, so an
// OCR result such as `Free Market <17>` can be accepted while unrelated text
// cannot become a map merely because it ends in digits.
const VERIFIED_FREE_MARKET_ROOMS = [
  'Free Market <12>', 'Free Market <13>', 'Free Market <14>', 'Free Market <15>',
  'Free Market <16>', 'Free Market <17>', 'Free Market <18>', 'Free Market <19>',
  'Free Market <20>',
] as const;
const ALL_MAP_NAMES = [
  ...MAP_NAMES,
  ...VERIFIED_FREE_MARKET_ROOMS,
  ...VERIFIED_NATIVE_MAP_NAMES,
  ...VERIFIED_CAPTURED_MAP_NAMES,
] as const;

function key(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[’']/g, '')
    .replace(/[|]/g, 'I')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

function normalize(value: string) {
  // In compact minimap captures WinOCR can append header/control glyphs such
  // as `CIC` or `DE` after a real Roman room suffix (`Rocky Road II CIC`,
  // `Rockf Road III DE`). Strip only that structurally constrained artifact;
  // a bare title ending in either token remains untouched.
  const compactArtifactRemoved = value.replace(/\s+[IVXL1]{1,4}\s+(?:CIC|DE)$/i, (match) => match.replace(/\s+(?:CIC|DE)$/i, ''));
  const cleaned = compactArtifactRemoved
    .replace(/[|{}[\]<>]/g, ' ')
    .replace(/[!]/g, 'I')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|\s)[IiLl]st(?=\s|$)/g, '$11st')
    .replace(/(^|\s)[Zz]nd(?=\s|$)/g, '$12nd')
    .replace(/(^|\s)[SsBb5]rd(?=\s|$)/g, '$13rd');
  return cleaned.replace(/\s+([iIlL1]{1,4}|[iIlL1][vV])$/, (_, token: string) => {
    // Preserve real numeric room suffixes such as `Free Market <11>`.
    // Only letter-shaped OCR confusions (Ill/lII) are converted to Roman
    // numerals; a multi-digit token is not a Roman numeral.
    if (/^\d+$/.test(token)) return ` ${token}`;
    if (/^[iIlL1]+$/.test(token)) return ` ${'I'.repeat(token.length)}`;
    return ' IV';
  });
}

function hasRomanSuffix(value: string) {
  return /\s+[IVX]+$/i.test(value.trim());
}

function explicitNumericVariantMatch(cleaned: string, candidate: string) {
  const candidateMatch = candidate.match(/^(.*)\s+<([0-9]+)>$/);
  // The title font's opening angle bracket is variously returned as `e-`,
  // `e -`, or omitted. Allow only that short marker immediately before the
  // digits; the candidate still has to be an explicit numbered map.
  const rawMatch = cleaned.match(/^(.*?)\s+(?:[A-Za-z](?:\s*[-–—])?\s*)?([0-9]+)$/);
  if (!candidateMatch || !rawMatch) return false;
  return key(candidateMatch[1]) === key(rawMatch[1]) && candidateMatch[2] === rawMatch[2];
}

function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

export interface MapMatch {
  name: string | null;
  similarity: number;
  reason: string;
}

/**
 * Some Maple headers omit an instance suffix when the glyph is clipped or
 * rendered in the compact one-line layout (for example `Free Market` while
 * the dictionary contains `Free Market <1>` through `<11>`).  That is not a
 * fuzzy match between unrelated maps: all equally-good candidates belong to
 * one explicit angle-bracket variant family.  Callers that have a structured
 * native reading (region + name) may accept the unsuffixed family name after
 * the normal distinct-frame stabilizer.  We deliberately do not infer a
 * particular room number.
 */
function variantFamilyBase(rawKey: string) {
  const bases = new Set(
    ALL_MAP_NAMES
      .filter((name) => /\s+<[^<>]+>\s*$/.test(name))
      .map((name) => name.replace(/\s+<[^<>]+>\s*$/, '').trim())
      .filter((base) => key(base) === rawKey),
  );
  if (bases.size !== 1) return null;
  return [...bases][0];
}

export function matchMapName(raw: string, options: { allowVariantBase?: boolean } = {}): MapMatch {
  const cleaned = normalize(raw);
  if (cleaned.length < 3) return { name: null, similarity: 0, reason: 'map text is too short' };
  const rawKey = key(cleaned);
  const exact = ALL_MAP_NAMES.find((name) => key(name) === rawKey);
  if (exact) return { name: exact, similarity: 1, reason: 'exact dictionary match' };
  // Windows OCR commonly reads the small opening angle bracket in a Free
  // Market room title as `e-` (for example `Free Market e-1>`). Resolve that
  // measured numeric suffix before Levenshtein matching, otherwise `<1>` can
  // tie with `<10>`/`<11>` and be rejected as ambiguous. The base and number
  // must both match an explicit dictionary entry; this is not a generic digit
  // acceptance rule.
  const explicit = ALL_MAP_NAMES.find((name) => explicitNumericVariantMatch(cleaned, name));
  if (explicit) return { name: explicit, similarity: 1, reason: `dictionary accepted explicit numeric variant suffix ${explicit}` };
  let best: { name: string; distance: number } | null = null;
  let second = Number.POSITIVE_INFINITY;
  for (const name of ALL_MAP_NAMES) {
    const candidateKey = key(name);
    if (Math.abs(candidateKey.length - rawKey.length) > 4) continue;
    const distance = editDistance(rawKey, candidateKey);
    if (!best || distance < best.distance) {
      second = best?.distance ?? second;
      best = { name, distance };
    } else if (distance < second) {
      second = distance;
    }
  }
  if (!best) return { name: null, similarity: 0, reason: 'no dictionary candidate' };
  const similarity = 1 - best.distance / Math.max(rawKey.length, key(best.name).length, 1);
  const margin = second - best.distance;
  if (similarity < 0.75) return { name: null, similarity, reason: `dictionary similarity ${similarity.toFixed(2)} is below 0.75` };
  if (explicitNumericVariantMatch(cleaned, best.name)) {
    return { name: best.name, similarity: 1, reason: `dictionary accepted explicit numeric variant suffix ${best.name}` };
  }
  if (hasRomanSuffix(best.name) && !hasRomanSuffix(cleaned)) return { name: null, similarity, reason: 'dictionary candidate adds a missing Roman suffix' };
  if (!hasRomanSuffix(best.name) && hasRomanSuffix(cleaned) && similarity < 1) {
    return { name: null, similarity, reason: 'dictionary candidate drops an OCR Roman suffix' };
  }
  if (margin < 1) {
    if (options.allowVariantBase) {
      const familyBase = variantFamilyBase(rawKey);
      if (familyBase) {
        return {
          name: familyBase,
          similarity: 0.99,
          reason: `dictionary accepted unsuffixed variant family ${familyBase}; room suffix was not visible`,
        };
      }
    }
    return { name: null, similarity, reason: 'dictionary match is ambiguous' };
  }
  return { name: best.name, similarity, reason: `snapped with Levenshtein similarity ${similarity.toFixed(2)}` };
}

export { MAP_NAMES };




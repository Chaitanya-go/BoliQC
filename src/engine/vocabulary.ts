// Shop-floor vocabulary: Hinglish / Hindi / English words the engine understands.
// Everything here is plain data so new words can be added without touching parser logic.

/** Hindi number words (romanized), 0–100, with common spelling variants. */
const HINDI_NUMBERS: Array<[number, string[]]> = [
  [0, ['shunya', 'shoonya', 'sunya']],
  [1, ['ek']], [2, ['do']], [3, ['teen', 'tin']], [4, ['char', 'chaar']],
  [5, ['paanch', 'panch', 'paach']], [6, ['chhe', 'chhah', 'che', 'chhai']], [7, ['saat', 'sat']],
  [8, ['aath', 'aat']], [9, ['nau', 'nao']], [10, ['das', 'dus']],
  // the "-ees" / doubled-vowel spellings are how Sarvam's translit mode writes them
  [11, ['gyarah', 'gyara', 'gyaarah']], [12, ['barah', 'bara', 'baarah', 'baara']], [13, ['terah', 'tera']], [14, ['chaudah', 'chauda']],
  [15, ['pandrah', 'pandra']], [16, ['solah', 'sola']], [17, ['satrah', 'satra']], [18, ['atharah', 'athara']],
  [19, ['unnis', 'unees', 'unnees', 'unis']], [20, ['bees', 'bis', 'vees']], [21, ['ikkis', 'ikkees']], [22, ['bais', 'baees']], [23, ['teis', 'teees']],
  [24, ['chaubis', 'chobis', 'chaubees']], [25, ['pachchis', 'pachis', 'pachees', 'pachchees']], [26, ['chhabbis', 'chhabbees']], [27, ['sattais', 'sataees', 'sattaees']],
  [28, ['athais', 'athaees', 'atthaees']], [29, ['untis', 'untees', 'unatis', 'unatees']], [30, ['tees']], [31, ['ikattis', 'ikatees', 'ikattees']], [32, ['battis', 'batees', 'battees']],
  [33, ['taintis', 'tetis', 'taintees']], [34, ['chauntis', 'chontis', 'chauntees']], [35, ['paintis', 'pentis', 'paintees']], [36, ['chhattis', 'chatees', 'chhatees', 'chhattees']],
  [37, ['saintis', 'sentis', 'saintees']], [38, ['adtis', 'artis', 'adtees', 'artees']], [39, ['untalis', 'untaalis']], [40, ['chalis', 'chaalis']],
  [41, ['iktalis', 'iktaalis']], [42, ['bayalis', 'byalis', 'bayaalis']], [43, ['taintalis', 'tetalis', 'taintaalis']], [44, ['chavalis', 'chawalis', 'chavaalis']],
  [45, ['paintalis', 'pentalis', 'paintaalis']], [46, ['chhiyalis']], [47, ['saintalis']], [48, ['artalis', 'adtalis']],
  [49, ['unchas']], [50, ['pachas', 'pachaas']], [51, ['ikyavan', 'ikyawan']], [52, ['bavan', 'bawan']],
  [53, ['tirpan']], [54, ['chauvan', 'chauwan']], [55, ['pachpan']], [56, ['chhappan', 'chappan', 'chappann', 'chhappann']],
  [57, ['sattavan']], [58, ['athavan', 'athawan']], [59, ['unsath']], [60, ['saath']], [61, ['iksath']],
  [62, ['basath']], [63, ['tirsath']], [64, ['chausath', 'chaunsath']], [65, ['painsath']], [66, ['chhiyasath']],
  [67, ['sadsath']], [68, ['adsath']], [69, ['unhattar']], [70, ['sattar']], [71, ['ikhattar']],
  [72, ['bahattar']], [73, ['tihattar']], [74, ['chauhattar']], [75, ['pachhattar']], [76, ['chhihattar']],
  [77, ['satattar']], [78, ['athhattar']], [79, ['unasi']], [80, ['assi']], [81, ['ikyasi']],
  [82, ['bayasi']], [83, ['tirasi']], [84, ['chaurasi']], [85, ['pachasi']], [86, ['chhiyasi']],
  [87, ['sattasi']], [88, ['athasi']], [89, ['nauasi', 'navasi']], [90, ['nabbe']], [91, ['ikyanve']],
  [92, ['banve']], [93, ['tiranve']], [94, ['chauranve']], [95, ['pachanve']], [96, ['chhiyanve']],
  [97, ['sattanve']], [98, ['atthanve']], [99, ['ninyanve']],
];

const ENGLISH_NUMBERS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

export const NUMBER_WORDS: Record<string, number> = { ...ENGLISH_NUMBERS };
export const ENGLISH_NUMBER_WORDS = new Set(Object.keys(ENGLISH_NUMBERS));
for (const [n, words] of HINDI_NUMBERS) for (const w of words) NUMBER_WORDS[w] = n;

export const HUNDRED_WORDS = new Set(['hundred', 'sau']);
export const THOUSAND_WORDS = new Set(['thousand', 'hazaar', 'hazar', 'hajar']);
/** Words that mean "zero" only inside a decimal, e.g. "point oh three". */
export const FRACTION_ZERO_WORDS = new Set(['oh', 'o']);
export const DECIMAL_WORDS = new Set(['point', 'dot', 'poin', 'pt', 'dashamlav', 'dashmalav']);

/** Devanagari words mapped to the romanized form the parser uses. */
export const DEVANAGARI_WORDS: Record<string, string> = {
  'शून्य': 'shunya', 'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'char', 'पांच': 'paanch', 'पाँच': 'paanch',
  'छह': 'chhe', 'छः': 'chhe', 'सात': 'saat', 'आठ': 'aath', 'नौ': 'nau', 'दस': 'das', 'सौ': 'sau', 'हज़ार': 'hazaar', 'हजार': 'hazaar',
  'बयालीस': 'bayalis', 'छप्पन': 'chhappan', 'बीस': 'bees', 'चालीस': 'chalis', 'पचास': 'pachas',
  'पॉइंट': 'point', 'प्वाइंट': 'point', 'दशमलव': 'point',
  'मशीन': 'machine', 'बैच': 'batch', 'लॉट': 'lot', 'पार्ट': 'part', 'नंबर': 'number',
  'बोर': 'bore', 'लंबाई': 'lambai', 'गहराई': 'gehrai', 'व्यास': 'vyas', 'बाहरी': 'bahari', 'अंदर': 'andar',
  'पास': 'pass', 'ठीक': 'theek', 'सही': 'sahi', 'रिवर्क': 'rework', 'रिजेक्ट': 'reject', 'खराब': 'kharab',
  'नहीं': 'nahi', 'रुको': 'ruko', 'गलत': 'galat', 'सॉरी': 'sorry', 'हाँ': 'haan', 'हां': 'haan',
  'है': 'hai', 'का': 'ka', 'की': 'ki',
  // hi-IN often writes English words in Devanagari
  'ज़ीरो': 'zero', 'जीरो': 'zero', 'वन': 'one', 'टू': 'two', 'थ्री': 'three', 'फोर': 'four', 'फ़ोर': 'four', 'फाइव': 'five', 'फ़ाइव': 'five',
  'सिक्स': 'six', 'सेवन': 'seven', 'एट': 'eight', 'नाइन': 'nine', 'टेन': 'ten',
  'पॉइंट्स': 'point', 'पाइंट': 'point', 'डॉट': 'point',
  'सीएनसी': 'cnc', 'बेच': 'batch', 'लोट': 'lot', 'पीस': 'piece',
  'डायमीटर': 'diameter', 'डायामीटर': 'diameter', 'आउटर': 'outer', 'इनर': 'inner', 'ओडी': 'od', 'आईडी': 'id', 'लेंथ': 'length', 'लेन्थ': 'length', 'डेप्थ': 'depth',
  // results and words hi-IN writes in Devanagari
  'फेल': 'fail', 'फ़ेल': 'fail', 'फैल': 'fail', 'फेल्ड': 'failed', 'पास्ड': 'passed', 'पासड': 'passed',
  'रीवर्क': 'rework', 'रिवर्क्ड': 'rework', 'री': 're', 'वर्क': 'work', 'रीजेक्ट': 'reject', 'रिजेक्टेड': 'rejected', 'स्क्रैप': 'scrap', 'नॉट': 'not',
  'बोअर': 'bore', 'बोरे': 'bore', 'बोरी': 'bore', 'बोर्ड': 'bore', 'बोरिंग': 'bore', 'लेंग्थ': 'length', 'लैंथ': 'length', 'डेप्त': 'depth', 'विड्थ': 'width', 'हार्डनेस': 'hardness',
  'एमएम': 'mm', 'मिमी': 'mm', 'मिलीमीटर': 'mm', 'मशीन्स': 'machine', 'मसीन': 'machine', 'बैच्': 'batch', 'बेंच': 'batch', 'लॉट्स': 'lot',
  'टॉलरेंस': 'tolerance', 'प्लस': 'plus', 'माइनस': 'minus', 'ओके': 'ok', 'रिजेक्शन': 'reject', 'स्क्रैच': 'scratch',
};

/** Mid-sentence self-correction triggers. "no" is deliberately excluded: it is used in "part no 5". */
export const RETRACTION_WORDS = new Set([
  'nahi', 'nahin', 'nai', 'ruko', 'rukho', 'wait', 'galat', 'sorry', 'matlab', 'correction', 'actually', 'cancel',
]);

export const YES_WORDS = new Set(['haan', 'han', 'ha', 'haa', 'haanji', 'yes', 'yeah', 'sahi', 'correct', 'theek', 'thik', 'ok', 'okay', 'confirm']);

export type SlotKeyword = 'machine' | 'lot' | 'part' | 'tolerance' | 'checked';

/** Phrases that announce which slot the next number belongs to. Longest phrases are matched first. */
export const SLOT_KEYWORDS: Array<[string, SlotKeyword]> = [
  ['machine', 'machine'], ['mc', 'machine'], ['cnc', 'machine'], ['vmc', 'machine'], ['mashin', 'machine'],
  ['masheen', 'machine'], ['machin', 'machine'], ['mashine', 'machine'], ['machines', 'machine'], ['m c', 'machine'], ['c n c', 'machine'],
  ['lot number', 'lot'], ['batch number', 'lot'], ['batches', 'lot'], ['patch', 'lot'],
  // common recogniser mishearings of "lot" in Indian English
  ['laut', 'lot'], ['lout', 'lot'], ['lote', 'lot'], ['lott', 'lot'], ['loat', 'lot'], ['lord', 'lot'], ['lat', 'lot'], ['bach', 'lot'], ['bech', 'lot'],
  ['batch', 'lot'], ['lot', 'lot'], ['bach', 'lot'],
  ['part', 'part'], ['piece', 'part'], ['component', 'part'],
  ['checked', 'checked'], ['check kiye', 'checked'], ['total checked', 'checked'], ['inspected', 'checked'],
  ['tolerance', 'tolerance'], ['plus minus', 'tolerance'], ['plusminus', 'tolerance'], ['plus or minus', 'tolerance'],
];

export interface DimensionWord { key: string; label: string; phrases: string[] }

/** Measured dimensions. Keys are referenced by template specs. */
export const DIMENSIONS: DimensionWord[] = [
  { key: 'bore', label: 'Bore Ø', phrases: ['bore diameter', 'bore dia', 'bore', 'bori', 'boar', 'bor', 'bohr', 'boring', 'inner diameter', 'inside diameter', 'inner dia', 'inner', 'inside', 'id', 'i d', 'andar ka vyas', 'andar ka bore', 'andar ka', 'andar'] },
  { key: 'od', label: 'OD', phrases: ['outer diameter', 'outside diameter', 'outer dia', 'outer', 'outside', 'diameter', 'dia', 'od', 'o d', 'odi', 'oddy', 'ode', 'bahari vyas', 'bahar ka vyas', 'bahar ka', 'bahari', 'bahar', 'vyas'] },
  { key: 'length', label: 'Length', phrases: ['overall length', 'total length', 'length', 'lenth', 'lengths', 'long', 'lambai', 'lambaai'] },
  { key: 'depth', label: 'Depth', phrases: ['depth', 'deep', 'gehrai', 'gahrai'] },
  { key: 'width', label: 'Width', phrases: ['width', 'chaudai', 'slot width'] },
  { key: 'hardness', label: 'Hardness', phrases: ['hardness', 'kathorta', 'hardness value'] },
  // logged without a drawing spec unless a template defines one
  { key: 'thickness', label: 'Thickness', phrases: ['thickness', 'thick', 'motai', 'wall thickness'] },
  { key: 'height', label: 'Height', phrases: ['height', 'unchai', 'oonchai'] },
  { key: 'chamfer', label: 'Chamfer', phrases: ['chamfer', 'chamfur'] },
  { key: 'radius', label: 'Radius', phrases: ['radius', 'corner radius'] },
  { key: 'runout', label: 'Runout', phrases: ['runout', 'run out'] },
  { key: 'flatness', label: 'Flatness', phrases: ['flatness'] },
  { key: 'thread', label: 'Thread', phrases: ['thread', 'threading', 'chudi'] },
  { key: 'step', label: 'Step', phrases: ['step', 'step length', 'shoulder'] },
];

export const DISPOSITION_WORDS: Array<[string, 'PASS' | 'REWORK' | 'FAIL']> = [
  ['not ok', 'FAIL'], ['not okay', 'FAIL'], ['out of spec', 'REWORK'], ['out of tolerance', 'REWORK'],
  ['re work', 'REWORK'], ['rework', 'REWORK'], ['rewark', 'REWORK'], ['revoke', 'REWORK'], ['re-work', 'REWORK'], ['dobara', 'REWORK'],
  ['reject', 'FAIL'], ['rejected', 'FAIL'], ['fail', 'FAIL'], ['failed', 'FAIL'], ['feel', 'FAIL'], ['scrap', 'FAIL'], ['kharab', 'FAIL'], ['nok', 'FAIL'],
  ['pass', 'PASS'], ['passed', 'PASS'], ['ok', 'PASS'], ['okay', 'PASS'], ['theek', 'PASS'], ['thik', 'PASS'], ['sahi', 'PASS'], ['accept', 'PASS'], ['accepted', 'PASS'], ['good', 'PASS'],
];

export const DEFECT_WORDS: Array<[string, string]> = [
  ['chatter mark', 'Chatter mark'], ['tool mark', 'Tool mark'],
  ['scratch', 'Scratch'], ['kharoch', 'Scratch'], ['kharonch', 'Scratch'],
  // how recognisers write "kharoch": "kharch", "kharo che"
  ['kharch', 'Scratch'], ['kharach', 'Scratch'], ['kharo', 'Scratch'],
  ['dent', 'Dent'], ['pichka', 'Dent'],
  ['burr', 'Burr'], ['bur', 'Burr'],
  ['rust', 'Rust'], ['jang', 'Rust'], ['zang', 'Rust'],
  ['crack', 'Crack'], ['daraar', 'Crack'], ['darar', 'Crack'],
  ['blow hole', 'Blow hole'], ['porosity', 'Porosity'],
];

/**
 * Words that really name a machined feature. A word right before a reading that is not a known
 * dimension is logged under its own name only if it is one of these ("keyway 8.02", "PCD 80.1");
 * any other word ("Japan 0.10", "action 120") is more likely a mishearing, so the app asks first.
 */
export const FEATURE_WORDS = new Set([
  'keyway', 'key', 'way', 'keyslot', 'pcd', 'cd', 'pd', 'tir', 'surface', 'finish', 'roughness', 'ra', 'slot', 'groove', 'taper', 'angle',
  'pitch', 'spline', 'gear', 'teeth', 'hole', 'holes', 'pin', 'face', 'roundness', 'ovality', 'concentricity', 'perpendicularity',
  'parallelism', 'straightness', 'profile', 'position', 'center', 'centre', 'distance', 'gap', 'offset', 'counterbore', 'countersink',
  'collar', 'neck', 'undercut', 'land', 'flange', 'web', 'rib', 'boss', 'journal', 'seat', 'pocket', 'spigot', 'recess', 'relief',
  'shank', 'head', 'stem', 'tip', 'end', 'total', 'overall', 'inner', 'outer', 'pcd2', 'major', 'minor', 'effective', 'root', 'crest',
  'chabi', 'kona', 'dant', 'chhed', 'ched', 'ghera',
]);

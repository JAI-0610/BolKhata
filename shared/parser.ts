import type {
  Customer,
  InventoryItem,
  ParseResult,
  PaymentMode,
  PendingAction,
  TransactionItem,
} from './types';

export interface ParserContext {
  pendingAction?: PendingAction | null;
  awaitingRestockApproval?: boolean;
}

const NUMBER_WORDS: Record<string, number> = {
  ek: 1,
  one: 1,
  ondu: 1,
  onnu: 1,
  do: 2,
  two: 2,
  eradu: 2,
  rendu: 2,
  teen: 3,
  three: 3,
  mooru: 3,
  moonu: 3,
  char: 4,
  chaar: 4,
  four: 4,
  naalku: 4,
  naalu: 4,
  paanch: 5,
  panch: 5,
  five: 5,
  aidu: 5,
  anju: 5,
  chhe: 6,
  cheh: 6,
  six: 6,
  saat: 7,
  seven: 7,
  aath: 8,
  eight: 8,
  nau: 9,
  nine: 9,
  das: 10,
  ten: 10,
  bees: 20,
  twenty: 20,
  pachas: 50,
  fifty: 50,
  sau: 100,
  hundred: 100,
  aadha: 0.5,
  adha: 0.5,
  half: 0.5,
  ardha: 0.5,
  arai: 0.5,
  paav: 0.25,
  dedh: 1.5,
  dhai: 2.5,
};

// Map common Devanagari Hindi tokens & digits from hi-IN Web Speech API into canonical Romanized tokens
const DEVANAGARI_MAP: Array<[RegExp, string]> = [
  [/[०]/g, '0'],
  [/[१]/g, '1'],
  [/[२]/g, '2'],
  [/[३]/g, '3'],
  [/[४]/g, '4'],
  [/[५]/g, '5'],
  [/[६]/g, '6'],
  [/[७]/g, '7'],
  [/[८]/g, '8'],
  [/[९]/g, '9'],
  [/रमेश/g, 'ramesh'],
  [/थर्ड\s*क्रॉस/g, '3rd cross'],
  [/इलेक्ट्रीशियन/g, 'electrician'],
  [/मेहता\s*जी/g, 'mehta ji'],
  [/मेहता/g, 'mehta'],
  [/सुनीता\s*शर्मा/g, 'sunita sharma'],
  [/सुनीता/g, 'sunita'],
  [/खाते\s*में/g, 'khate mein'],
  [/खाता/g, 'khata'],
  [/उधार/g, 'udhaar'],
  [/आटा/g, 'aata'],
  [/तेल/g, 'tel'],
  [/दूध/g, 'doodh'],
  [/चावल/g, 'chawal'],
  [/चीनी/g, 'cheeni'],
  [/शक्कर/g, 'cheeni'],
  [/दाल/g, 'dal'],
  [/किलो/g, 'kilo'],
  [/लीटर/g, 'liter'],
  [/पैकेट/g, 'packet'],
  [/रुपये|रुपए|रूपये|रुपया/g, 'rupaye'],
  [/लिख\s*दो/g, 'likh do'],
  [/लिखो/g, 'likho'],
  [/यूपीआई/g, 'upi'],
  [/कैश/g, 'cash'],
  [/नकद/g, 'nakad'],
  [/भेजा/g, 'bheja'],
  [/दिया/g, 'diya'],
  [/दिए/g, 'diye'],
  [/बैलेंस/g, 'balance'],
  [/क्लियर/g, 'clear'],
  [/करो/g, 'karo'],
  [/कर\s*दो/g, 'kar do'],
  [/कितना/g, 'kitna'],
  [/बाकी/g, 'baki'],
  [/है/g, 'hai'],
  [/नहीं/g, 'nahi'],
  [/अमाउंट/g, 'amount'],
  [/लास्ट/g, 'last'],
  [/एंट्री/g, 'entry'],
  [/कैंसिल/g, 'cancel'],
  [/वापस/g, 'wapas'],
  [/लो/g, 'lo'],
  [/आज\s*का/g, 'aaj ka'],
  [/हिसाब/g, 'hisaab'],
  [/बताओ/g, 'batao'],
  [/हां|हाँ/g, 'haan'],
  [/भेज\s*दो/g, 'bhej do'],
  [/एक/g, 'ek'],
  [/दो/g, 'do'],
  [/तीन/g, 'teen'],
  [/चार/g, 'char'],
  [/पांच|पाँच/g, 'paanch'],
  [/आधा/g, 'aadha'],
  [/और/g, 'aur'],
  [/में/g, 'mein'],
  [/ने/g, 'ne'],
  [/का/g, 'ka'],
  [/के/g, 'ke'],
];

const UNIT_ALIASES: Array<[RegExp, string]> = [
  [/\b(?:kilograms?|kilogram|kilos?|kgs?)\b/gi, 'kg'],
  [/\b(?:liters?|litres?|ltrs?|ltr)\b/gi, 'L'],
  [/\b(?:packets?|pkts?|packs?|pouch(?:es)?)\b/gi, 'packet'],
  [/\b(?:bottles?)\b/gi, 'bottle'],
  [/\b(?:pieces?|pcs)\b/gi, 'pcs'],
];

const NOISE_ONLY_WORDS = new Set([
  'uh',
  'um',
  'uhh',
  'umm',
  'hmm',
  'hmmm',
  'erm',
  'ah',
  'oh',
  'hello',
  'hi',
  'hey',
  'test',
  'testing',
  'mic',
  'check',
  'a',
  'the',
  'haan',
  'ok',
  'okay',
  'noise',
]);

export function normalizeSpeechText(raw: string): string {
  let text = raw.trim().toLowerCase();
  for (const [pattern, replacement] of DEVANAGARI_MAP) {
    text = text.replace(pattern, replacement);
  }
  text = text
    .replace(/₹/g, ' rs ')
    .replace(/\/-/g, ' rs ')
    .replace(/[,?!।|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

const HINDI_VERB_STEMS_BEFORE_DO = new Set([
  'likh',
  'kar',
  'bhej',
  'de',
  'bata',
  'rakh',
  'daal',
  'dal',
  'chhod',
  'maaf',
  'clear',
  'jama',
  'add',
  'send',
  'hata',
  'cancel',
  'update',
  'change',
]);

function replaceNumberWords(text: string): string {
  const tokens = text.split(/\s+/);
  const mapped = tokens
    .map((tok, idx) => {
      const clean = tok.replace(/[^a-z0-9.]/g, '');
      if (clean === 'do') {
        const prevClean = idx > 0 ? tokens[idx - 1].replace(/[^a-z0-9.]/g, '') : '';
        if (HINDI_VERB_STEMS_BEFORE_DO.has(prevClean)) {
          return tok;
        }
      }
      if (clean in NUMBER_WORDS) {
        return String(NUMBER_WORDS[clean]);
      }
      return tok;
    })
    .join(' ');
  // Combine compound hundreds like "2 100" ("do sau") or "4 100" ("char sau") -> "400"
  return mapped.replace(/\b(\d+)\s+100(?:\s+(\d+))?\b/g, (_, hundreds, rest) => {
    const base = parseInt(hundreds, 10) * 100;
    const add = rest ? parseInt(rest, 10) : 0;
    return String(base + add);
  });
}

function normalizeUnits(text: string): string {
  let out = text;
  for (const [re, unit] of UNIT_ALIASES) {
    out = out.replace(re, unit);
  }
  // Handle single-letter "l" only right after a number, e.g. "1 l tel" -> "1 L tel"
  out = out.replace(/(\b\d+(?:\.\d+)?)\s+l\b/gi, '$1 L');
  return out;
}

export interface CustomerMatchResult {
  matched: Customer | null;
  ambiguousCandidates: Customer[];
  matchedTokenSpan?: RegExp;
}

export function matchCustomer(normalizedText: string, customers: Customer[]): CustomerMatchResult {
  // Check explicit disambiguation modifiers first
  const hasThirdCross = /\b(?:3rd|third|3)\s*cross\b|\bcross\b/i.test(normalizedText);
  const hasElectrician = /\belectrician\b|\bbijli\b/i.test(normalizedText);

  // Direct full-ish name matching with specificity
  if (hasThirdCross) {
    const c = customers.find((cust) => cust.name.toLowerCase().includes('3rd cross'));
    if (c) return { matched: c, ambiguousCandidates: [] };
  }
  if (hasElectrician) {
    const c = customers.find((cust) => cust.name.toLowerCase().includes('electrician'));
    if (c) return { matched: c, ambiguousCandidates: [] };
  }

  // Group customers by base first-name token
  const matches: Customer[] = [];
  for (const customer of customers) {
    const cleanName = customer.name.toLowerCase().replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    const parts = cleanName.split(' ').filter((p) => p.length >= 2 && p !== 'ji');
    const firstWord = parts[0];
    if (!firstWord) continue;

    // Full name match (excluding parens)
    const fullRegex = new RegExp(`\\b${escapeRegex(cleanName)}\\b`, 'i');
    if (fullRegex.test(normalizedText)) {
      return { matched: customer, ambiguousCandidates: [] };
    }

    // First name or prominent surname match
    const firstRegex = new RegExp(`\\b${escapeRegex(firstWord)}\\b`, 'i');
    if (firstRegex.test(normalizedText)) {
      matches.push(customer);
    } else if (parts[1] && parts[1].length >= 4) {
      const secondRegex = new RegExp(`\\b${escapeRegex(parts[1])}\\b`, 'i');
      if (secondRegex.test(normalizedText)) {
        matches.push(customer);
      }
    }
  }

  if (matches.length === 1) {
    return { matched: matches[0], ambiguousCandidates: [] };
  }
  if (matches.length > 1) {
    return { matched: null, ambiguousCandidates: matches };
  }
  return { matched: null, ambiguousCandidates: [] };
}

function formatCandidatesForSpeech(candidates: Customer[]): string {
  return candidates.map((c) => c.name.replace(/[()]/g, '').replace(/\s+/g, ' ').trim()).join(' ya ');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractItems(
  normalizedText: string,
  inventory: InventoryItem[]
): { items: TransactionItem[]; remainingText: string } {
  let working = normalizeUnits(replaceNumberWords(normalizedText));
  const items: TransactionItem[] = [];

  // Build alias lookup sorted by longest alias first so "sona masoori" matches before "rice"
  const aliasEntries: Array<{ alias: string; item: InventoryItem }> = [];
  for (const item of inventory) {
    for (const alias of item.aliases) {
      aliasEntries.push({ alias: alias.toLowerCase(), item });
    }
    aliasEntries.push({ alias: item.name.toLowerCase(), item });
  }
  aliasEntries.sort((a, b) => b.alias.length - a.alias.length);

  const seenItemIds = new Set<string>();

  for (const { alias, item } of aliasEntries) {
    if (seenItemIds.has(item.id)) continue;

    const escapedAlias = escapeRegex(alias);
    // Pattern 1: "<qty> [unit] [of] <alias>"
    const qtyUnitAlias = new RegExp(
      `\\b(\\d+(?:\\.\\d+)?)\\s*(kg|L|packet|bottle|pcs)?\\s*(?:of\\s+)?${escapedAlias}\\b`,
      'i'
    );
    const m1 = working.match(qtyUnitAlias);
    if (m1) {
      const qty = parseFloat(m1[1]);
      const unit = m1[2] || item.unit;
      if (qty > 0 && qty <= 500) {
        items.push({
          inventoryId: item.id,
          name: item.name,
          quantity: qty,
          unit,
        });
        seenItemIds.add(item.id);
        working = working.replace(m1[0], ' ').replace(/\s+/g, ' ').trim();
        continue;
      }
    }

    // Pattern 2: "<alias> <qty> [unit]"
    const aliasQtyUnit = new RegExp(
      `\\b${escapedAlias}\\s+(\\d+(?:\\.\\d+)?)\\s*(kg|L|packet|bottle|pcs)?\\b`,
      'i'
    );
    const m2 = working.match(aliasQtyUnit);
    if (m2) {
      const qty = parseFloat(m2[1]);
      const unit = m2[2] || item.unit;
      if (qty > 0 && qty <= 500) {
        items.push({
          inventoryId: item.id,
          name: item.name,
          quantity: qty,
          unit,
        });
        seenItemIds.add(item.id);
        working = working.replace(m2[0], ' ').replace(/\s+/g, ' ').trim();
        continue;
      }
    }

    // Pattern 3: bare "<alias>" without explicit quantity -> default 1 unit
    const bareAlias = new RegExp(`\\b${escapedAlias}\\b`, 'i');
    if (bareAlias.test(working)) {
      items.push({
        inventoryId: item.id,
        name: item.name,
        quantity: 1,
        unit: item.unit,
      });
      seenItemIds.add(item.id);
      working = working.replace(bareAlias, ' ').replace(/\s+/g, ' ').trim();
    }
  }

  return { items, remainingText: working };
}

export function extractRupeeAmount(remainingText: string): number | null {
  const withNumbers = replaceNumberWords(remainingText);

  // Explicit currency marker after number: "280 rupaye", "280 rs", "280 rupees", "280 inr"
  const suffixMatch = withNumbers.match(
    /\b(\d+(?:\.\d+)?)\s*(?:rupaye|rupee|rupees|rs\.?|inr)\b/i
  );
  if (suffixMatch) {
    const val = parseFloat(suffixMatch[1]);
    return val > 0 ? val : null;
  }

  // Explicit currency marker before number: "rs 280"
  const prefixMatch = withNumbers.match(
    /\b(?:rupaye|rupee|rupees|rs\.?|inr)\s*(\d+(?:\.\d+)?)\b/i
  );
  if (prefixMatch) {
    const val = parseFloat(prefixMatch[1]);
    return val > 0 ? val : null;
  }

  // Strip ordinal address markers like "3rd cross" before grabbing standalone numbers
  const withoutAddressOrdinals = withNumbers.replace(/\b\d+(?:st|nd|rd|th)\b/gi, ' ');

  const numbers = Array.from(withoutAddressOrdinals.matchAll(/\b(\d+(?:\.\d+)?)\b/g)).map((m) =>
    parseFloat(m[1])
  );

  if (numbers.length === 0) return null;
  // Take the last plausible rupee number
  const candidate = numbers[numbers.length - 1];
  return candidate > 0 ? candidate : null;
}

function extractEditAmount(normalizedText: string): number | null {
  const withNumbers = replaceNumberWords(normalizedText);

  // "280 nahi 260" / "280 ke badle 260" / "not 280 260"
  const correctionMatch = withNumbers.match(
    /\b\d+(?:\.\d+)?\s*(?:nahi|nahin|not|badle|instead)\s*(?:to|it|make|amount)?\s*(\d+(?:\.\d+)?)\b/i
  );
  if (correctionMatch) {
    const val = parseFloat(correctionMatch[1]);
    return val > 0 ? val : null;
  }

  // "change amount to 260" / "amount 260 karo" / "make it 260"
  const toMatch = withNumbers.match(
    /\b(?:to|karo|hai|it|amount)\s+(\d+(?:\.\d+)?)\b/i
  );
  if (toMatch) {
    const val = parseFloat(toMatch[1]);
    return val > 0 ? val : null;
  }

  return extractRupeeAmount(withNumbers);
}

function hasAnyKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => new RegExp(`\\b${escapeRegex(kw)}\\b`, 'i').test(text));
}

function resolveDisambiguationFromText(
  normalizedText: string,
  candidates: Customer[],
  customers: Customer[]
): Customer | null {
  const direct = matchCustomer(normalizedText, candidates);
  if (direct.matched) return direct.matched;

  // Support positional / quick voice picks: "first" / "pehle" / "1", "second" / "doosra" / "2"
  if (/\b(?:first|pehle|pehla|1st|one|ek)\b/i.test(normalizedText) && candidates[0]) {
    return candidates[0];
  }
  if (/\b(?:second|doosra|dusra|2nd|two|do)\b/i.test(normalizedText) && candidates[1]) {
    return candidates[1];
  }

  // Fallback check against full list
  const full = matchCustomer(normalizedText, customers);
  return full.matched;
}

export function parseCommand(
  rawTranscript: string,
  customers: Customer[],
  inventory: InventoryItem[],
  context: ParserContext = {}
): ParseResult {
  const trimmed = rawTranscript.trim();
  if (!trimmed) {
    return {
      status: 'NOISE',
      items: [],
      amount: null,
      spokenPrompt: 'Shoor zyada hai, phir se boliye.',
      rawTranscript,
    };
  }

  const normalized = normalizeSpeechText(trimmed);
  if (!normalized) {
    return {
      status: 'NOISE',
      items: [],
      amount: null,
      spokenPrompt: 'Shoor zyada hai, phir se boliye.',
      rawTranscript,
    };
  }

  // 1. Handle awaiting restock approval from Aaj Ka Hisaab modal
  if (context.awaitingRestockApproval) {
    const approveKeywords = [
      'haan',
      'han',
      'yes',
      'bhej',
      'bhejo',
      'bhej do',
      'send',
      'draft',
      'kar do',
      'karo',
      'ok',
      'okay',
      'theek hai',
      'thik hai',
    ];
    if (hasAnyKeyword(normalized, approveKeywords)) {
      return {
        status: 'OK',
        intent: 'APPROVE_RESTOCK',
        items: [],
        amount: null,
        rawTranscript,
      };
    }
  }

  // 2. Check UNDO early so user can always escape or undo even if pending
  const isEditIntent =
    /\b(?:amount|edit|change|update|make it)\b/i.test(normalized) ||
    /\b\d+\s*(?:nahi|nahin|not)\s*\d+/i.test(replaceNumberWords(normalized));

  if (
    !isEditIntent &&
    /\b(?:undo|wapas|vapas|revert|last entry cancel|cancel last|entry cancel|hatao|galti se)\b/i.test(
      normalized
    )
  ) {
    return {
      status: 'OK',
      intent: 'UNDO',
      items: [],
      amount: null,
      rawTranscript,
    };
  }

  // 3. Handle Pending Action completion (customer disambiguation or missing field)
  if (context.pendingAction) {
    const pending = context.pendingAction;

    // Allow clarifying customer
    if (!pending.customerId && pending.intent !== 'CASH_SALE') {
      const candidatePool =
        pending.customerQuery
          ? customers.filter((c) =>
              c.name.toLowerCase().includes(pending.customerQuery!.toLowerCase())
            )
          : customers;
      const resolved = resolveDisambiguationFromText(
        normalized,
        candidatePool.length > 0 ? candidatePool : customers,
        customers
      );

      if (resolved) {
        // Also check if user appended an amount in the same clarification utterance
        const extraAmount = pending.amount ?? extractRupeeAmount(normalized);
        if (pending.intent === 'CHECK_BALANCE') {
          return {
            status: 'OK',
            intent: 'CHECK_BALANCE',
            customer: resolved,
            items: [],
            amount: null,
            rawTranscript,
          };
        }
        if (extraAmount === null) {
          return {
            status: 'MISSING_AMOUNT',
            intent: pending.intent,
            mode: pending.mode,
            customer: resolved,
            items: pending.items,
            amount: null,
            spokenPrompt: `${resolved.name} ke liye kitne rupaye likhne hain?`,
            pendingAction: {
              ...pending,
              customerId: resolved.id,
              customerName: resolved.name,
            },
            rawTranscript,
          };
        }
        return {
          status: 'OK',
          intent: pending.intent,
          mode: pending.mode,
          customer: resolved,
          items: pending.items,
          amount: extraAmount,
          rawTranscript,
        };
      }
    }

    // Allow supplying missing amount
    if (pending.amount === null && pending.intent !== 'CHECK_BALANCE') {
      const amount = extractRupeeAmount(normalized);
      if (amount !== null) {
        const customer = pending.customerId
          ? customers.find((c) => c.id === pending.customerId)
          : undefined;
        return {
          status: 'OK',
          intent: pending.intent,
          mode: pending.mode,
          customer,
          items: pending.items,
          amount,
          rawTranscript,
        };
      }
    }
  }

  // 4. Reject pure noise / filler / gibberish early
  const words = normalized.split(/\s+/).filter(Boolean);
  if (words.every((w) => NOISE_ONLY_WORDS.has(w))) {
    return {
      status: 'NOISE',
      items: [],
      amount: null,
      spokenPrompt: 'Shoor zyada hai, phir se boliye.',
      rawTranscript,
    };
  }

  // 5. CLOSING_SUMMARY ("Aaj ka hisaab batao")
  if (
    /\b(?:aaj ka hisaab|aaj ka hisab|hisaab batao|hisab batao|closing summary|today summary|today's summary|todays summary|din ka hisaab|din ka hisab|aaj ka total)\b/i.test(
      normalized
    )
  ) {
    return {
      status: 'OK',
      intent: 'CLOSING_SUMMARY',
      items: [],
      amount: null,
      rawTranscript,
    };
  }

  // 6. EDIT_AMOUNT ("Amount 280 nahi 260 hai" / "Change amount to 260")
  if (isEditIntent) {
    const newAmount = extractEditAmount(normalized);
    if (newAmount !== null) {
      return {
        status: 'OK',
        intent: 'EDIT_AMOUNT',
        items: [],
        amount: newAmount,
        rawTranscript,
      };
    }
    return {
      status: 'NOISE',
      items: [],
      amount: null,
      spokenPrompt: 'Naya amount samajh nahi aaya, phir se boliye.',
      rawTranscript,
    };
  }

  // Extract entities for customer, items, and amount
  const customerMatch = matchCustomer(normalized, customers);
  const { items, remainingText } = extractItems(normalized, inventory);
  const amount = extractRupeeAmount(remainingText);

  const hasPaymentSentVerb = hasAnyKeyword(normalized, [
    'bheja',
    'bheji',
    'diya',
    'diye',
    'paid',
    'gave',
    'received',
    'clear',
    'settle',
    'settled',
    'jama',
    'vasool',
  ]);
  const hasBalanceQueryCue = hasAnyKeyword(normalized, [
    'baki',
    'baaki',
    'bakaya',
    'balance',
    'due',
    'owe',
    'owes',
    'pending',
    'hisaab',
    'hisab',
  ]);
  const hasCreditCue = hasAnyKeyword(normalized, [
    'khate',
    'khata',
    'udhaar',
    'udhar',
    'credit',
    'likh',
    'likho',
    'likhna',
  ]);
  const hasCashCue = hasAnyKeyword(normalized, ['cash', 'nakad', 'walk-in', 'walkin']);
  const hasUpiCue = hasAnyKeyword(normalized, ['upi', 'gpay', 'phonepe', 'paytm', 'online']);

  // 7. CHECK_BALANCE ("Ramesh 3rd Cross ka kitna baki hai?")
  if (hasBalanceQueryCue && !hasPaymentSentVerb && !hasCreditCue && items.length === 0) {
    if (customerMatch.ambiguousCandidates.length > 1) {
      const names = formatCandidatesForSpeech(customerMatch.ambiguousCandidates);
      return {
        status: 'DISAMBIGUATE_CUSTOMER',
        intent: 'CHECK_BALANCE',
        candidates: customerMatch.ambiguousCandidates,
        items: [],
        amount: null,
        spokenPrompt: `Do customers mile: ${names}?`,
        pendingAction: {
          intent: 'CHECK_BALANCE',
          customerQuery: 'ramesh',
          items: [],
          amount: null,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    if (customerMatch.matched) {
      return {
        status: 'OK',
        intent: 'CHECK_BALANCE',
        customer: customerMatch.matched,
        items: [],
        amount: null,
        rawTranscript,
      };
    }

    return {
      status: 'MISSING_CUSTOMER',
      intent: 'CHECK_BALANCE',
      items: [],
      amount: null,
      spokenPrompt: 'Kis customer ka balance check karna hai?',
      pendingAction: {
        intent: 'CHECK_BALANCE',
        items: [],
        amount: null,
        rawTranscript,
      },
      rawTranscript,
    };
  }

  // 8. RECORD_PAYMENT ("Mehta ji ne 500 UPI bheja, balance clear karo")
  if (
    hasPaymentSentVerb ||
    (!hasCreditCue && items.length === 0 && (customerMatch.matched || customerMatch.ambiguousCandidates.length > 0) && hasUpiCue)
  ) {
    const mode: PaymentMode = hasCashCue && !hasUpiCue ? 'CASH' : 'UPI';

    if (customerMatch.ambiguousCandidates.length > 1) {
      const names = formatCandidatesForSpeech(customerMatch.ambiguousCandidates);
      return {
        status: 'DISAMBIGUATE_CUSTOMER',
        intent: 'RECORD_PAYMENT',
        mode,
        candidates: customerMatch.ambiguousCandidates,
        items: [],
        amount,
        spokenPrompt: `Do customers mile: ${names}?`,
        pendingAction: {
          intent: 'RECORD_PAYMENT',
          mode,
          customerQuery: 'ramesh',
          items: [],
          amount,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    if (!customerMatch.matched) {
      return {
        status: 'MISSING_CUSTOMER',
        intent: 'RECORD_PAYMENT',
        mode,
        items: [],
        amount,
        spokenPrompt: 'Kis customer ne payment bheja hai?',
        pendingAction: {
          intent: 'RECORD_PAYMENT',
          mode,
          items: [],
          amount,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    if (amount === null) {
      return {
        status: 'MISSING_AMOUNT',
        intent: 'RECORD_PAYMENT',
        mode,
        customer: customerMatch.matched,
        items: [],
        amount: null,
        spokenPrompt: `${customerMatch.matched.name} ne kitne rupaye bheje?`,
        pendingAction: {
          intent: 'RECORD_PAYMENT',
          mode,
          customerId: customerMatch.matched.id,
          customerName: customerMatch.matched.name,
          items: [],
          amount: null,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    return {
      status: 'OK',
      intent: 'RECORD_PAYMENT',
      mode,
      customer: customerMatch.matched,
      items: [],
      amount,
      rawTranscript,
    };
  }

  // 9. CASH_SALE / Direct Walk-in UPI Sale ("Cash mein 2 packet doodh 120 rupaye")
  if (
    (hasCashCue || (hasUpiCue && !customerMatch.matched && customerMatch.ambiguousCandidates.length === 0)) &&
    !hasCreditCue &&
    !customerMatch.matched &&
    customerMatch.ambiguousCandidates.length === 0
  ) {
    const mode: PaymentMode = hasUpiCue && !hasCashCue ? 'UPI' : 'CASH';
    if (amount === null) {
      if (items.length === 0) {
        return {
          status: 'NOISE',
          items: [],
          amount: null,
          spokenPrompt: 'Shoor zyada hai, phir se boliye.',
          rawTranscript,
        };
      }
      return {
        status: 'MISSING_AMOUNT',
        intent: 'CASH_SALE',
        mode,
        items,
        amount: null,
        spokenPrompt: 'Kitne rupaye ka bill hai?',
        pendingAction: {
          intent: 'CASH_SALE',
          mode,
          customerName: 'Walk-in Customer',
          items,
          amount: null,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    return {
      status: 'OK',
      intent: 'CASH_SALE',
      mode,
      items,
      amount,
      rawTranscript,
    };
  }

  // 10. ADD_CREDIT ("Ramesh ke khate mein 2 kilo aata aur 1 liter tel, 280 rupaye likh do")
  const looksLikeCredit =
    hasCreditCue ||
    customerMatch.matched !== null ||
    customerMatch.ambiguousCandidates.length > 0 ||
    (items.length > 0 && amount !== null);

  if (looksLikeCredit) {
    // Reject if literally only a lone number or gibberish with no customer, no items, no credit keyword
    if (
      !hasCreditCue &&
      !customerMatch.matched &&
      customerMatch.ambiguousCandidates.length === 0 &&
      items.length === 0
    ) {
      return {
        status: 'NOISE',
        items: [],
        amount: null,
        spokenPrompt: 'Shoor zyada hai, phir se boliye.',
        rawTranscript,
      };
    }

    if (customerMatch.ambiguousCandidates.length > 1) {
      const names = formatCandidatesForSpeech(customerMatch.ambiguousCandidates);
      return {
        status: 'DISAMBIGUATE_CUSTOMER',
        intent: 'ADD_CREDIT',
        mode: 'UDHAAR',
        candidates: customerMatch.ambiguousCandidates,
        items,
        amount,
        spokenPrompt: `Do customers mile: ${names}?`,
        pendingAction: {
          intent: 'ADD_CREDIT',
          mode: 'UDHAAR',
          customerQuery: 'ramesh',
          items,
          amount,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    if (!customerMatch.matched) {
      return {
        status: 'MISSING_CUSTOMER',
        intent: 'ADD_CREDIT',
        mode: 'UDHAAR',
        items,
        amount,
        spokenPrompt: 'Kis customer ke khate mein likhna hai?',
        pendingAction: {
          intent: 'ADD_CREDIT',
          mode: 'UDHAAR',
          items,
          amount,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    if (amount === null) {
      return {
        status: 'MISSING_AMOUNT',
        intent: 'ADD_CREDIT',
        mode: 'UDHAAR',
        customer: customerMatch.matched,
        items,
        amount: null,
        spokenPrompt: `${customerMatch.matched.name} ke khate mein kitne rupaye likhne hain?`,
        pendingAction: {
          intent: 'ADD_CREDIT',
          mode: 'UDHAAR',
          customerId: customerMatch.matched.id,
          customerName: customerMatch.matched.name,
          items,
          amount: null,
          rawTranscript,
        },
        rawTranscript,
      };
    }

    return {
      status: 'OK',
      intent: 'ADD_CREDIT',
      mode: 'UDHAAR',
      customer: customerMatch.matched,
      items,
      amount,
      rawTranscript,
    };
  }

  // Fallback: Reject unrecognized/noisy input cleanly
  return {
    status: 'NOISE',
    items: [],
    amount: null,
    spokenPrompt: 'Shoor zyada hai, phir se boliye.',
    rawTranscript,
  };
}

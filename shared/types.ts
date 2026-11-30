export type SupportedLanguage = 'en-IN' | 'hi-IN' | 'kn-IN' | 'ta-IN';

export type PaymentMode = 'UDHAAR' | 'CASH' | 'UPI';

export type TransactionType = 'CREDIT' | 'PAYMENT' | 'SALE';

export interface UserAccount {
  id: string;
  ownerName: string;
  identifier: string;
  isGuest: boolean;
  createdAt: string;
}

export interface ShopProfile {
  id: string;
  userId: string;
  shopName: string;
  category: string;
  defaultLanguage: SupportedLanguage;
  upiId: string;
  supplierPhone: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  shopId?: string;
  name: string;
  tag?: string;
  phone: string;
  balance: number;
  lastEntryLabel: string;
  lastEntryAt: string;
}

export interface InventoryItem {
  id: string;
  shopId?: string;
  name: string;
  unit: string;
  stock: number;
  lowStockThreshold: number;
  aliases: string[];
  pricePerUnit?: number;
  defaultPricePerUnit?: number;
}

export interface TransactionItem {
  inventoryId?: string;
  name: string;
  quantity: number;
  unit: string;
}

export interface Transaction {
  id: string;
  shopId?: string;
  type: TransactionType;
  mode: PaymentMode;
  customerId: string | null;
  customerName: string;
  items: TransactionItem[];
  amount: number;
  rawTranscript: string;
  timestamp: string;
  displayTime: string;
  offlineQueued?: boolean;
}

export interface VoiceLogEntry {
  id: string;
  shopId?: string;
  transcript: string;
  language: string;
  confidence: number;
  latencyMs: number;
  parsedIntent: string;
  rawEntities: Record<string, unknown>;
  status: string;
  createdAt: string;
}

export interface ShopKpis {
  cashToday: number;
  upiToday: number;
  newUdhaarToday: number;
  totalUdhaarDue: number;
  lowStockCount: number;
}

export interface ShopState {
  shopId?: string;
  shopName: string;
  category?: string;
  defaultLanguage?: SupportedLanguage;
  upiId: string;
  supplierPhone: string;
  customers: Customer[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  voiceLogs?: VoiceLogEntry[];
  kpis: ShopKpis;
  updatedAt: string;
}

export type VoiceIntent =
  | 'ADD_CREDIT'
  | 'RECORD_PAYMENT'
  | 'CASH_SALE'
  | 'CHECK_BALANCE'
  | 'CHECK_STOCK'
  | 'ADD_STOCK'
  | 'ADD_CUSTOMER'
  | 'EDIT_AMOUNT'
  | 'UNDO'
  | 'CLOSING_SUMMARY'
  | 'APPROVE_RESTOCK';

export type ParseStatus =
  | 'OK'
  | 'DISAMBIGUATE_CUSTOMER'
  | 'MISSING_AMOUNT'
  | 'MISSING_CUSTOMER'
  | 'NOISE';

export interface FuzzyMatchInfo {
  kind: 'customer' | 'item';
  query: string;
  matched: string;
  score: number;
}

export interface PendingAction {
  status?: ParseStatus;
  intent:
    | 'ADD_CREDIT'
    | 'RECORD_PAYMENT'
    | 'CASH_SALE'
    | 'CHECK_BALANCE'
    | 'ADD_CUSTOMER';
  mode?: PaymentMode;
  customerId?: string;
  customerName?: string;
  newCustomerName?: string;
  customerQuery?: string;
  items: TransactionItem[];
  amount: number | null;
  rawTranscript: string;
}

export interface ParseResult {
  status: ParseStatus;
  intent?: VoiceIntent;
  mode?: PaymentMode;
  customer?: Customer;
  newCustomerName?: string;
  autoCreateCustomer?: boolean;
  candidates?: Customer[];
  items: TransactionItem[];
  checkAllLow?: boolean;
  amount: number | null;
  fuzzy_matches?: FuzzyMatchInfo[];
  spokenPrompt?: string;
  pendingAction?: PendingAction;
  rawTranscript: string;
}

export interface AsrTelemetry {
  transcript: string;
  language: string;
  language_probability?: number;
  avg_logprob?: number;
  no_speech_prob?: number;
  confidence: number;
  latency_ms: number;
  is_noise?: boolean;
  initial_prompt?: string;
  source?: string;
}

export interface VoicePipelineResponse {
  asr: AsrTelemetry;
  nlu: ParseResult;
  state: ShopState;
  spoken_reply: string;
  transaction: Transaction | null;
  toast_kind?: 'success' | 'error' | 'info';
  toast_title?: string;
  toast_detail?: string;
  openClosingModal?: boolean;
  triggerRestockWhatsApp?: boolean;
}

export interface AuthSessionResponse {
  user: UserAccount;
  shop: ShopProfile;
  state: ShopState;
}

export interface CreateTransactionPayload {
  type: TransactionType;
  mode: PaymentMode;
  customerId: string | null;
  customerName: string;
  items: TransactionItem[];
  amount: number;
  rawTranscript: string;
  id?: string;
  timestamp?: string;
  displayTime?: string;
  offlineQueued?: boolean;
}

/* ============================================================================
   Hisaab — offline-first personal finance & investment tracker
   ----------------------------------------------------------------------------
   One file, no backend. State lives in a useReducer store that is persisted to
   localStorage on every change (debounced) and synced across open tabs.

   Schema (see normalize()):
     accounts     [{ id, name, institution, type, balance }]
                  type: bank | savings | wallet | investment | credit | loan
                  Liability accounts (credit, loan) hold a NEGATIVE balance.
     transactions [{ id, accountId, toAccountId, type, amount, category, date, note,
                    investmentId?, recurringId?, createdAt }]
                  type: income | expense | transfer (amount is always positive)
                  A transfer with one side null moves money into / out of the
                  portfolio (category "Investment") or is a balance adjustment.
     investments  [{ id, ticker, name, assetClass, sharesOwned, averageCost,
                    currentPrice, lastUpdated, realizedPnl, priceHistory[] }]
     budgets      { [expenseCategory]: monthlyLimit }
     recurring    [{ id, name, type, amount, category, accountId, toAccountId,
                    dayOfMonth, lastPosted: 'YYYY-MM' }]
     snapshots    [{ month: 'YYYY-MM', netWorth, cash, investments, liabilities }]
                  The current month's snapshot is re-stamped after every action.
   ============================================================================ */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Bitcoin,
  Briefcase,
  Building2,
  CalendarClock,
  Car,
  CandlestickChart,
  ChartPie,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Coins,
  Copy,
  CreditCard,
  Database,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  Gem,
  Gift,
  GraduationCap,
  HandCoins,
  HeartHandshake,
  HeartPulse,
  House,
  Landmark,
  Laptop,
  LayoutDashboard,
  Minus,
  Monitor,
  Moon,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
  RefreshCw,
  Repeat,
  Scale,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Sun,
  Tag,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Undo2,
  Upload,
  Users,
  Utensils,
  Wallet,
  X,
  Zap,
} from 'lucide-react';

/* ============================================================================
   1. Constants
   ============================================================================ */

const STORAGE_KEY = 'hisaab.db.v1';
const SCHEMA_VERSION = 1;
const STALE_PRICE_DAYS = 30;

const DEFAULT_SETTINGS = {
  currency: 'PKR',
  numberFormat: 'intl', // intl = 1,234,567 · lakh = 12,34,567
  theme: 'system', // system | light | dark
  hideAmounts: false,
  name: '',
};

const CURRENCIES = {
  PKR: { symbol: 'Rs', space: true, label: 'Pakistani rupee' },
  USD: { symbol: '$', space: false, label: 'US dollar' },
  EUR: { symbol: '€', space: false, label: 'Euro' },
  GBP: { symbol: '£', space: false, label: 'British pound' },
  AED: { symbol: 'AED', space: true, label: 'UAE dirham' },
  SAR: { symbol: 'SAR', space: true, label: 'Saudi riyal' },
  INR: { symbol: '₹', space: false, label: 'Indian rupee' },
  CAD: { symbol: 'C$', space: false, label: 'Canadian dollar' },
  AUD: { symbol: 'A$', space: false, label: 'Australian dollar' },
};

const ACCOUNT_TYPES = {
  bank: { label: 'Bank account', icon: Landmark, liability: false },
  savings: { label: 'Savings', icon: PiggyBank, liability: false },
  wallet: { label: 'Wallet / cash', icon: Wallet, liability: false },
  investment: { label: 'Brokerage cash', icon: Briefcase, liability: false },
  credit: { label: 'Credit card', icon: CreditCard, liability: true },
  loan: { label: 'Loan', icon: HandCoins, liability: true },
};

// Categorical colours follow a fixed, colour-blind-checked order and are bound to
// the asset class (never to rank). Green and red are skipped: they mean gain / loss.
const ASSET_CLASSES = [
  { id: 'stocks', label: 'Stocks / PSX', icon: CandlestickChart, unit: 'shares', light: '#2a78d6', dark: '#3987e5' },
  { id: 'funds', label: 'Mutual funds', icon: ChartPie, unit: 'units', light: '#eb6834', dark: '#d95926' },
  { id: 'realestate', label: 'Real estate', icon: Building2, unit: 'property', light: '#1baf7a', dark: '#199e70' },
  { id: 'crypto', label: 'Crypto', icon: Bitcoin, unit: 'coins', light: '#eda100', dark: '#c98500' },
  { id: 'gold', label: 'Gold', icon: Gem, unit: 'tola', light: '#e87ba4', dark: '#d55181' },
  { id: 'cash', label: 'Cash & FX', icon: Banknote, unit: 'units', light: '#4a3aa7', dark: '#9085e9' },
  { id: 'other', label: 'Other', icon: Coins, unit: 'units', light: '#94a3b8', dark: '#64748b' },
];
const assetClass = (id) => ASSET_CLASSES.find((c) => c.id === id) || ASSET_CLASSES[ASSET_CLASSES.length - 1];

const EXPENSE_CATEGORIES = [
  'Food',
  'Groceries',
  'Transport',
  'Utilities',
  'Rent',
  'Shopping',
  'Health',
  'Education',
  'Subscriptions',
  'Family',
  'Charity',
  'Discretionary',
  'Other',
];
const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Business', 'Investment Income', 'Gifts', 'Other Income'];

const CATEGORY_ICONS = {
  Rent: House,
  Groceries: ShoppingCart,
  Food: Utensils,
  Utilities: Zap,
  Transport: Car,
  Health: HeartPulse,
  Education: GraduationCap,
  Shopping: ShoppingBag,
  Subscriptions: Repeat,
  Family: Users,
  Charity: HeartHandshake,
  Discretionary: Sparkles,
  Other: Tag,
  Salary: Briefcase,
  Freelance: Laptop,
  Business: Building2,
  'Investment Income': TrendingUp,
  Gifts: Gift,
  'Other Income': Coins,
  Transfer: ArrowLeftRight,
  Investment: CandlestickChart,
  Adjustment: Scale,
};
const categoryIcon = (c) => CATEGORY_ICONS[c] || Tag;

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', icon: ReceiptText },
  { id: 'investments', label: 'Investments', icon: CandlestickChart },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'plan', label: 'Budgets & bills', icon: Target },
  { id: 'settings', label: 'Settings', icon: Settings },
];

/* ============================================================================
   2. Small utilities
   ============================================================================ */

const cx = (...c) => c.filter(Boolean).join(' ');
const uid = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const pad = (n) => String(n).padStart(2, '0');
const round2 = (n) => Math.round(n * 100) / 100;
const round6 = (n) => Math.round(n * 1e6) / 1e6;
const roundPrice = (p) => (p >= 10000 ? Math.round(p) : round2(p));
const sum = (arr, fn = (x) => x) => arr.reduce((s, x) => s + fn(x), 0);
const parseNum = (s) => {
  const n = parseFloat(String(s ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : NaN;
};

const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => toISODate(new Date());
const currentMonth = () => todayISO().slice(0, 7);
const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const daysInMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
const monthName = (ym, month = 'short') =>
  new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1).toLocaleDateString('en-US', { month });
const monthLong = (ym) =>
  new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const monthTick = (ym) => `${monthName(ym)} ’${ym.slice(2, 4)}`;
const formatDate = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', opts) : '—';
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
const relativeDay = (iso) => {
  const d = daysBetween(iso, todayISO());
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d > 1 && d < 7) return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long' });
  return formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
};

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeFormatter(settings) {
  const cur = CURRENCIES[settings.currency] || CURRENCIES.PKR;
  const locale = settings.numberFormat === 'lakh' ? 'en-IN' : 'en-US';
  const nf0 = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const nf2 = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nfq = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const prefix = cur.symbol + (cur.space ? ' ' : '');
  const hidden = settings.hideAmounts;
  const trim = (x) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

  const money = (v, { sign = false, decimals } = {}) => {
    if (hidden) return `${prefix}•••••`;
    const n = Number(v) || 0;
    const abs = Math.abs(n);
    const useDec = decimals ?? (abs < 1000 && Math.round(abs * 100) % 100 !== 0);
    const pre = n < 0 ? '−' : sign && n > 0 ? '+' : '';
    return `${pre}${prefix}${(useDec ? nf2 : nf0).format(abs)}`;
  };
  const compactNum = (v) => {
    const a = Math.abs(v);
    const s = v < 0 ? '−' : '';
    if (settings.numberFormat === 'lakh') {
      if (a >= 1e7) return s + trim(a / 1e7) + ' Cr';
      if (a >= 1e5) return s + trim(a / 1e5) + ' L';
    } else {
      if (a >= 1e9) return s + trim(a / 1e9) + 'B';
      if (a >= 1e6) return s + trim(a / 1e6) + 'M';
    }
    if (a >= 1e3) return s + trim(a / 1e3) + 'K';
    return s + Math.round(a);
  };
  const compact = (v) => (hidden ? '•••' : (v < 0 ? '−' : '') + prefix + compactNum(Math.abs(v)));
  // Axis ticks: the chart title names the currency, so ticks carry the number only
  const axis = (v) => (hidden ? '•••' : compactNum(v));
  const pct = (v, sign = true) => {
    if (!Number.isFinite(v)) return '—';
    const pre = v < 0 ? '−' : sign && v > 0 ? '+' : '';
    return `${pre}${Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1)}%`;
  };
  const qty = (v) => (hidden ? '•••' : nfq.format(v));
  const plain = (v) => nfq.format(v);
  return { money, compact, axis, pct, qty, plain, symbol: cur.symbol, hidden };
}

/* ============================================================================
   3. Domain logic (pure functions)
   ============================================================================ */

// Apply (sign = 1) or revert (sign = -1) a transaction's effect on account balances.
function applyToAccounts(accounts, tx, sign) {
  return accounts.map((a) => {
    let d = 0;
    if (tx.type === 'income' && a.id === tx.accountId) d += tx.amount;
    if (tx.type === 'expense' && a.id === tx.accountId) d -= tx.amount;
    if (tx.type === 'transfer') {
      if (tx.accountId && a.id === tx.accountId) d -= tx.amount;
      if (tx.toAccountId && a.id === tx.toAccountId) d += tx.amount;
    }
    return d ? { ...a, balance: round2(a.balance + sign * d) } : a;
  });
}

function accountTotals(accounts) {
  let cash = 0;
  let liabilities = 0;
  for (const a of accounts) {
    if (ACCOUNT_TYPES[a.type]?.liability) liabilities += -a.balance;
    else cash += a.balance;
  }
  return { cash, liabilities };
}

function holdingStats(i) {
  const value = i.sharesOwned * i.currentPrice;
  const cost = i.sharesOwned * i.averageCost;
  const pnl = value - cost;
  return { value, cost, pnl, pct: cost > 0 ? (pnl / cost) * 100 : 0 };
}

function computeTotals(state) {
  const { cash, liabilities } = accountTotals(state.accounts);
  let investments = 0;
  let invested = 0;
  let realized = 0;
  for (const i of state.investments) {
    investments += i.sharesOwned * i.currentPrice;
    invested += i.sharesOwned * i.averageCost;
    realized += i.realizedPnl || 0;
  }
  return { cash, liabilities, investments, invested, realized, netWorth: cash + investments - liabilities };
}

function stampSnapshot(state) {
  const t = computeTotals(state);
  const month = currentMonth();
  const snap = {
    month,
    netWorth: Math.round(t.netWorth),
    cash: Math.round(t.cash),
    investments: Math.round(t.investments),
    liabilities: Math.round(t.liabilities),
  };
  const others = state.snapshots.filter((s) => s.month !== month);
  return { ...state, snapshots: [...others, snap].sort((a, b) => a.month.localeCompare(b.month)) };
}

// Record a market price on a holding. Back-dated prices go into history without
// overwriting a newer current price.
function withPrice(inv, price, date) {
  const history = [...(inv.priceHistory || []).filter((p) => p.date !== date), { date, price }].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const isLatest = !inv.lastUpdated || date >= inv.lastUpdated;
  return {
    ...inv,
    priceHistory: history.slice(-120),
    currentPrice: isLatest ? price : inv.currentPrice,
    lastUpdated: isLatest ? date : inv.lastUpdated,
  };
}

function monthlyFlows(transactions) {
  const out = {};
  for (const t of transactions) {
    if (t.type === 'transfer') continue;
    const m = t.date.slice(0, 7);
    const f = (out[m] ||= { income: 0, expense: 0, byCat: {} });
    if (t.type === 'income') f.income += t.amount;
    else {
      f.expense += t.amount;
      f.byCat[t.category] = (f.byCat[t.category] || 0) + t.amount;
    }
  }
  return out;
}
const EMPTY_FLOW = { income: 0, expense: 0, byCat: {} };

function recurringStatus(r) {
  const cm = currentMonth();
  const today = todayISO();
  const postedThisMonth = r.lastPosted && r.lastPosted >= cm;
  const month = postedThisMonth ? addMonths(cm, 1) : cm;
  const due = `${month}-${pad(Math.min(r.dayOfMonth, daysInMonth(month)))}`;
  const days = daysBetween(today, due);
  let state = 'upcoming';
  if (postedThisMonth) state = 'posted';
  else if (days < 0) state = 'overdue';
  else if (days === 0) state = 'today';
  else if (days <= 7) state = 'soon';
  return { due, days, state };
}

/* ============================================================================
   4. Seed data — six months of realistic history
   ============================================================================ */

function buildSeed(settings = DEFAULT_SETTINGS, categories) {
  const rnd = mulberry32(20260927);
  const between = (a, b, step = 50) => Math.round((a + rnd() * (b - a)) / step) * step;
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const now = new Date();
  const today = todayISO();
  const cm = currentMonth();
  const months = Array.from({ length: 7 }, (_, i) => addMonths(cm, i - 6));

  const A = { salary: uid(), hbl: uid(), savings: uid(), jazz: uid(), cash: uid(), card: uid(), car: uid() };
  const openingAccounts = [
    { id: A.salary, name: 'Meezan Bank', institution: 'Salary account', type: 'bank', balance: 385000 },
    { id: A.hbl, name: 'HBL Current', institution: 'Freelance income', type: 'bank', balance: 165000 },
    { id: A.savings, name: 'UBL Savings', institution: 'Profit paid monthly', type: 'savings', balance: 900000 },
    { id: A.jazz, name: 'JazzCash', institution: 'Mobile wallet', type: 'wallet', balance: 18000 },
    { id: A.cash, name: 'Cash in wallet', institution: 'Physical cash', type: 'wallet', balance: 22000 },
    { id: A.card, name: 'HBL Credit Card', institution: 'Statement on 22nd', type: 'credit', balance: -38000 },
    { id: A.car, name: 'Car financing', institution: 'Toyota Yaris · 5 yr', type: 'loan', balance: -1450000 },
  ];

  // [ticker, name, class, qty, avgCost, currentPrice, price 6 months ago as a factor of today, days since last price update]
  const fundId = uid();
  const holdingSpecs = [
    ['ENGRO', 'Engro Corporation', 'stocks', 250, 286.4, 331.75, 0.88, 1],
    ['MEBL', 'Meezan Bank Ltd', 'stocks', 400, 214.1, 262.3, 0.82, 1],
    ['SYS', 'Systems Ltd', 'stocks', 180, 512.0, 468.2, 1.09, 1],
    ['LUCK', 'Lucky Cement', 'stocks', 60, 1012.0, 1138.5, 0.93, 1],
    ['HUBC', 'Hub Power Company', 'stocks', 500, 128.6, 151.9, 0.9, 1],
    ['MIF', 'Meezan Islamic Fund', 'funds', 3450, 64.2, 72.85, 0.9, 3],
    ['ABL-CF', 'ABL Cash Fund', 'funds', 12000, 10.45, 10.98, 0.97, 3],
    ['PLOT-5M', 'Bahria Town 5 Marla plot', 'realestate', 1, 6800000, 7650000, 0.96, 47],
    ['BTC', 'Bitcoin', 'crypto', 0.042, 24600000, 29350000, 0.84, 0],
    ['ETH', 'Ethereum', 'crypto', 0.9, 1020000, 905000, 1.12, 0],
    ['GOLD-24K', '24K gold (tola)', 'gold', 4, 298000, 368500, 0.9, 5],
    ['USD', 'US dollar cash', 'cash', 1200, 279.4, 281.1, 0.995, 9],
  ];
  const investments = holdingSpecs.map(([ticker, name, cls, qty, avg, price, drift, stale], idx) => {
    const lastUpdated = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - stale));
    const start = price * drift;
    const priceHistory = [];
    months.forEach((m, i) => {
      const last = i === months.length - 1;
      const date = last ? lastUpdated : `${m}-28`;
      if (date > lastUpdated) return;
      const t = i / (months.length - 1);
      const noise = last ? 0 : (rnd() - 0.5) * 0.06;
      priceHistory.push({ date, price: roundPrice(last ? price : (start + (price - start) * t) * (1 + noise)) });
    });
    return {
      id: ticker === 'MIF' ? fundId : uid(),
      ticker,
      name,
      assetClass: cls,
      sharesOwned: qty,
      averageCost: avg,
      currentPrice: price,
      lastUpdated,
      realizedPnl: idx === 0 ? 8400 : 0,
      priceHistory,
      createdAt: idx,
    };
  });

  const recurring = [
    { name: 'Monthly salary', type: 'income', amount: 385000, category: 'Salary', accountId: A.salary, dayOfMonth: 1 },
    { name: 'Sent to parents', type: 'expense', amount: 30000, category: 'Family', accountId: A.salary, dayOfMonth: 2 },
    { name: 'Move to savings', type: 'transfer', amount: 40000, category: 'Transfer', accountId: A.salary, toAccountId: A.savings, dayOfMonth: 3 },
    { name: 'House rent', type: 'expense', amount: 95000, category: 'Rent', accountId: A.salary, dayOfMonth: 5 },
    { name: 'Car installment', type: 'transfer', amount: 48000, category: 'Transfer', accountId: A.salary, toAccountId: A.car, dayOfMonth: 6 },
    { name: 'PTCL Flash Fiber', type: 'expense', amount: 6500, category: 'Utilities', accountId: A.salary, dayOfMonth: 8 },
    { name: 'K-Electric bill', type: 'expense', amount: 22000, category: 'Utilities', accountId: A.salary, dayOfMonth: 12 },
    { name: 'SSGC gas bill', type: 'expense', amount: 4000, category: 'Utilities', accountId: A.salary, dayOfMonth: 14 },
    { name: 'Netflix', type: 'expense', amount: 1100, category: 'Subscriptions', accountId: A.card, dayOfMonth: 15 },
    { name: 'Gym membership', type: 'expense', amount: 7000, category: 'Discretionary', accountId: A.cash, dayOfMonth: 28 },
    { name: 'Internet backup (Zong 4G)', type: 'expense', amount: 1800, category: 'Utilities', accountId: A.jazz, dayOfMonth: 30 },
  ].map((r) => ({ id: uid(), toAccountId: null, ...r }));

  const txs = [];
  let seq = 0;
  months.forEach((m, mi) => {
    const mo = +m.slice(5, 7);
    const dim = daysInMonth(m);
    const summer = mo >= 5 && mo <= 9;
    const push = (day, type, amount, category, accountId, note, extra = {}) => {
      const date = `${m}-${pad(Math.min(Math.max(1, day), dim))}`;
      if (date > today) return;
      txs.push({ id: uid(), type, amount: Math.round(amount), category, accountId, toAccountId: null, date, note, createdAt: seq++, ...extra });
    };

    recurring.forEach((r) => {
      let amt = r.amount;
      if (r.category === 'Salary') amt = mi < 3 ? 360000 : 385000;
      if (r.name === 'K-Electric bill') amt = summer ? between(24000, 34000, 10) : between(9000, 15000, 10);
      if (r.name === 'SSGC gas bill') amt = summer ? between(1800, 3200, 10) : between(4500, 9000, 10);
      push(r.dayOfMonth, r.type, amt, r.category, r.accountId, r.name, { toAccountId: r.toAccountId, recurringId: r.id });
    });
    push(1, 'transfer', 15000, 'Transfer', A.salary, 'JazzCash top-up', { toAccountId: A.jazz });
    push(2, 'transfer', 40000, 'Transfer', A.salary, 'ATM withdrawal', { toAccountId: A.cash });
    push(4, 'transfer', 30000, 'Investment', A.salary, 'SIP · Meezan Islamic Fund', { investmentId: fundId });
    if (mi % 2 === 0)
      push(between(12, 18, 1), 'income', between(45000, 95000, 500), 'Freelance', A.hbl,
        pick(['Upwork · dashboard build', 'Client retainer · web app', 'Upwork · API integration']));
    push(dim, 'income', between(6800, 8200, 10), 'Investment Income', A.savings, 'Monthly profit');
    [3, 10, 17, 24].forEach((d) =>
      push(d, 'expense', between(7000, 16000, 10), 'Groceries', pick([A.card, A.cash, A.card]),
        pick(['Imtiaz Super Market', 'Carrefour', 'Chase Up', 'Al-Fatah', 'Sabzi & fruit, weekly']))
    );
    for (let k = 0; k < 6; k++)
      push(between(1, 28, 1), 'expense', between(900, 6500, 10), 'Food', pick([A.jazz, A.cash, A.card]),
        pick(['Foodpanda order', 'Dinner · Kolachi', 'Savour Foods', 'Chai & paratha', 'Lunch with team', 'Cafe Aylanto']));
    [7, 16, 25].forEach((d) => push(d, 'expense', between(5500, 8500, 10), 'Transport', A.card, 'Fuel · PSO'));
    for (let k = 0; k < 2; k++) push(between(1, 28, 1), 'expense', between(700, 2400, 10), 'Transport', A.jazz, 'Careem ride');
    if (rnd() < 0.6)
      push(between(1, 28, 1), 'expense', between(1500, 6000, 10), 'Health', A.cash,
        pick(['Pharmacy · Dvago', 'Doctor visit', 'Lab tests · Chughtai']));
    if (rnd() < 0.75)
      push(between(1, 28, 1), 'expense', between(4000, 18000, 10), 'Shopping', A.card,
        pick(['Khaadi', 'Daraz order', 'Outfitters', 'Hush Puppies']));
    push(between(1, 28, 1), 'expense', between(1500, 5000, 10), 'Charity', A.cash, pick(['Sadqa', 'Donation · Edhi', 'Masjid fund']));
    push(between(1, 28, 1), 'expense', between(2500, 9000, 10), 'Discretionary', pick([A.card, A.jazz]),
      pick(['Cinema · Nueplex', 'Weekend outing', 'Books · Liberty', 'Gaming top-up']));
    if (mi === 2) push(19, 'expense', 38000, 'Education', A.hbl, 'Certification exam fee');
    if (mi === 4) push(21, 'expense', 26000, 'Health', A.hbl, 'Dental treatment');
  });
  // Credit card statement paid in full on the 22nd
  months.forEach((m) => {
    const date = `${m}-22`;
    if (date > today) return;
    const spent = sum(txs.filter((t) => t.accountId === A.card && t.type === 'expense' && t.date.startsWith(m) && t.date < date), (t) => t.amount);
    if (spent > 0)
      txs.push({ id: uid(), type: 'transfer', amount: spent, category: 'Transfer', accountId: A.salary, toAccountId: A.card, date, note: 'Credit card payment', createdAt: seq++ });
  });

  txs.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

  // Walk history forward to get today's balances and a true month-end snapshot per month
  const priceAt = (h, iso) => {
    let p = h.priceHistory[0]?.price ?? h.currentPrice;
    for (const pt of h.priceHistory) if (pt.date <= iso) p = pt.price;
    return p;
  };
  let accounts = openingAccounts;
  const snapshots = [];
  let ti = 0;
  months.slice(0, -1).forEach((m) => {
    const end = `${m}-31`;
    while (ti < txs.length && txs[ti].date <= end) accounts = applyToAccounts(accounts, txs[ti++], 1);
    const inv = sum(investments, (h) => h.sharesOwned * priceAt(h, end));
    const { cash, liabilities } = accountTotals(accounts);
    snapshots.push({
      month: m,
      cash: Math.round(cash),
      investments: Math.round(inv),
      liabilities: Math.round(liabilities),
      netWorth: Math.round(cash + inv - liabilities),
    });
  });
  while (ti < txs.length) accounts = applyToAccounts(accounts, txs[ti++], 1);

  const todayDay = now.getDate();
  return {
    version: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    accounts,
    transactions: txs.reverse(),
    investments,
    budgets: {
      Rent: 95000,
      Groceries: 45000,
      Food: 18000,
      Utilities: 40000,
      Transport: 25000,
      Shopping: 12000,
      Discretionary: 12000,
      Subscriptions: 2000,
      Health: 6000,
      Family: 30000,
      Charity: 5000,
    },
    recurring: recurring.map((r) => ({
      ...r,
      lastPosted: Math.min(r.dayOfMonth, daysInMonth(cm)) <= todayDay ? cm : addMonths(cm, -1),
    })),
    categories: categories || { income: [...INCOME_CATEGORIES], expense: [...EXPENSE_CATEGORIES] },
    snapshots,
    meta: { sample: true, bannerDismissed: false, createdAt: Date.now() },
  };
}

function emptyState(settings = DEFAULT_SETTINGS, categories) {
  return {
    version: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    accounts: [],
    transactions: [],
    investments: [],
    budgets: {},
    recurring: [],
    categories: categories || { income: [...INCOME_CATEGORIES], expense: [...EXPENSE_CATEGORIES] },
    snapshots: [],
    meta: { sample: false, bannerDismissed: true, createdAt: Date.now() },
  };
}

// Validate & fill defaults for anything loaded from storage or a backup file.
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.accounts) || !Array.isArray(raw.transactions)) {
    throw new Error('This file is not a Hisaab backup (accounts or transactions are missing).');
  }
  const arr = (x) => (Array.isArray(x) ? x : []);
  const cats = raw.categories || {};
  return {
    version: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
    accounts: raw.accounts
      .filter((a) => a && a.id)
      .map((a) => ({
        institution: '',
        ...a,
        name: String(a.name || 'Account'),
        type: ACCOUNT_TYPES[a.type] ? a.type : 'bank',
        balance: Number(a.balance) || 0,
      })),
    transactions: raw.transactions
      .filter((t) => t && t.id && typeof t.date === 'string')
      .map((t) => ({
        toAccountId: null,
        note: '',
        createdAt: 0,
        ...t,
        type: ['income', 'expense', 'transfer'].includes(t.type) ? t.type : 'expense',
        amount: Math.abs(Number(t.amount) || 0),
        category: t.category || 'Other',
      })),
    investments: arr(raw.investments)
      .filter((i) => i && i.id)
      .map((i) => ({
        name: '',
        realizedPnl: 0,
        priceHistory: [],
        lastUpdated: todayISO(),
        ...i,
        ticker: String(i.ticker || '—'),
        assetClass: ASSET_CLASSES.some((c) => c.id === i.assetClass) ? i.assetClass : 'other',
        sharesOwned: Number(i.sharesOwned) || 0,
        averageCost: Number(i.averageCost) || 0,
        currentPrice: Number(i.currentPrice) || 0,
      })),
    budgets: raw.budgets && typeof raw.budgets === 'object' ? raw.budgets : {},
    recurring: arr(raw.recurring).filter((r) => r && r.id),
    categories: {
      income: arr(cats.income).length ? cats.income : [...INCOME_CATEGORIES],
      expense: arr(cats.expense).length ? cats.expense : [...EXPENSE_CATEGORIES],
    },
    snapshots: arr(raw.snapshots).filter((s) => s && /^\d{4}-\d{2}$/.test(s.month)),
    meta: { sample: false, bannerDismissed: true, ...(raw.meta || {}) },
  };
}

/* ============================================================================
   5. Reducer
   ============================================================================ */

function newTx(fields) {
  return { id: uid(), createdAt: Date.now(), toAccountId: null, note: '', ...fields, amount: round2(Math.abs(fields.amount)) };
}

function addTx(state, tx) {
  let recurring = state.recurring;
  if (tx.recurringId) {
    const m = tx.date.slice(0, 7);
    recurring = recurring.map((r) => (r.id === tx.recurringId && (!r.lastPosted || m > r.lastPosted) ? { ...r, lastPosted: m } : r));
  }
  return { ...state, recurring, transactions: [tx, ...state.transactions], accounts: applyToAccounts(state.accounts, tx, 1) };
}

function baseReducer(state, action) {
  switch (action.type) {
    case 'LOAD':
    case 'RESTORE':
    case 'IMPORT':
      return action.state;

    /* ---- transactions ---- */
    case 'ADD_TX':
      return addTx(state, newTx(action.tx));
    case 'UPDATE_TX': {
      const old = state.transactions.find((t) => t.id === action.tx.id);
      if (!old) return state;
      const updated = { ...old, ...action.tx, amount: round2(Math.abs(action.tx.amount ?? old.amount)) };
      const accounts = applyToAccounts(applyToAccounts(state.accounts, old, -1), updated, 1);
      return { ...state, accounts, transactions: state.transactions.map((t) => (t.id === old.id ? updated : t)) };
    }
    case 'DELETE_TX': {
      const old = state.transactions.find((t) => t.id === action.id);
      if (!old) return state;
      return {
        ...state,
        accounts: applyToAccounts(state.accounts, old, -1),
        transactions: state.transactions.filter((t) => t.id !== action.id),
      };
    }

    /* ---- accounts ---- */
    case 'ADD_ACCOUNT':
      return {
        ...state,
        accounts: [...state.accounts, { id: uid(), createdAt: Date.now(), ...action.account, balance: round2(action.account.balance || 0) }],
      };
    case 'UPDATE_ACCOUNT':
      return {
        ...state,
        accounts: state.accounts.map((a) =>
          a.id === action.account.id ? { ...a, name: action.account.name, type: action.account.type, institution: action.account.institution } : a
        ),
      };
    case 'ADJUST_BALANCE': {
      const acc = state.accounts.find((a) => a.id === action.accountId);
      if (!acc) return state;
      const diff = round2(action.newBalance - acc.balance);
      if (!diff) return state;
      return addTx(
        state,
        newTx({
          type: 'transfer',
          category: 'Adjustment',
          amount: diff,
          accountId: diff < 0 ? acc.id : null,
          toAccountId: diff > 0 ? acc.id : null,
          date: action.date,
          note: action.note || 'Balance reconciled',
        })
      );
    }
    case 'DELETE_ACCOUNT': {
      const linked = state.transactions.filter((t) => t.accountId === action.id || t.toAccountId === action.id);
      let accounts = state.accounts;
      for (const t of linked) accounts = applyToAccounts(accounts, t, -1);
      const ids = new Set(linked.map((t) => t.id));
      return {
        ...state,
        accounts: accounts.filter((a) => a.id !== action.id),
        transactions: state.transactions.filter((t) => !ids.has(t.id)),
        recurring: state.recurring.filter((r) => r.accountId !== action.id && r.toAccountId !== action.id),
      };
    }

    /* ---- investments ---- */
    case 'ADD_INVESTMENT': {
      const { inv, fundingAccountId, date } = action;
      const holding = withPrice(
        { id: uid(), createdAt: Date.now(), realizedPnl: 0, priceHistory: [], lastUpdated: null, ...inv },
        inv.currentPrice,
        date
      );
      let next = { ...state, investments: [...state.investments, holding] };
      const cost = round2(inv.sharesOwned * inv.averageCost);
      if (fundingAccountId && cost > 0) {
        next = addTx(
          next,
          newTx({
            type: 'transfer',
            category: 'Investment',
            amount: cost,
            accountId: fundingAccountId,
            date,
            investmentId: holding.id,
            note: `Bought ${inv.sharesOwned} ${inv.ticker}`,
          })
        );
      }
      return next;
    }
    case 'UPDATE_INVESTMENT':
      return {
        ...state,
        investments: state.investments.map((i) => {
          if (i.id !== action.inv.id) return i;
          const merged = { ...i, ...action.inv };
          return action.inv.currentPrice !== i.currentPrice ? withPrice(merged, action.inv.currentPrice, action.date || todayISO()) : merged;
        }),
      };
    case 'UPDATE_PRICES': {
      const map = new Map(action.updates.map((u) => [u.id, u.price]));
      return {
        ...state,
        investments: state.investments.map((i) => (map.has(i.id) ? withPrice(i, map.get(i.id), action.date) : i)),
      };
    }
    case 'TRADE': {
      const { id, side, qty, price, date, accountId } = action;
      const inv = state.investments.find((i) => i.id === id);
      if (!inv || !(qty > 0) || !(price >= 0)) return state;
      let next = { ...inv };
      let q = qty;
      if (side === 'buy') {
        const shares = inv.sharesOwned + qty;
        next.averageCost = shares > 0 ? round6((inv.sharesOwned * inv.averageCost + qty * price) / shares) : 0;
        next.sharesOwned = round6(shares);
      } else {
        q = Math.min(qty, inv.sharesOwned);
        next.sharesOwned = round6(inv.sharesOwned - q);
        next.realizedPnl = round2((inv.realizedPnl || 0) + (price - inv.averageCost) * q);
      }
      next = withPrice(next, price, date);
      let s = { ...state, investments: state.investments.map((i) => (i.id === id ? next : i)) };
      const total = round2(q * price);
      if (accountId && total > 0) {
        s = addTx(
          s,
          newTx({
            type: 'transfer',
            category: 'Investment',
            amount: total,
            accountId: side === 'buy' ? accountId : null,
            toAccountId: side === 'sell' ? accountId : null,
            date,
            investmentId: id,
            note: `${side === 'buy' ? 'Bought' : 'Sold'} ${round6(q)} ${inv.ticker} @ ${price}`,
          })
        );
      }
      return s;
    }
    case 'DELETE_INVESTMENT':
      return { ...state, investments: state.investments.filter((i) => i.id !== action.id) };

    /* ---- budgets, recurring, categories ---- */
    case 'SET_BUDGET': {
      const budgets = { ...state.budgets };
      if (action.amount > 0) budgets[action.category] = round2(action.amount);
      else delete budgets[action.category];
      return { ...state, budgets };
    }
    case 'SAVE_RECURRING': {
      const exists = state.recurring.some((r) => r.id === action.rule.id);
      return {
        ...state,
        recurring: exists
          ? state.recurring.map((r) => (r.id === action.rule.id ? { ...r, ...action.rule } : r))
          : [...state.recurring, { id: uid(), lastPosted: null, ...action.rule }],
      };
    }
    case 'SKIP_RECURRING':
      return { ...state, recurring: state.recurring.map((r) => (r.id === action.id ? { ...r, lastPosted: currentMonth() } : r)) };
    case 'DELETE_RECURRING':
      return { ...state, recurring: state.recurring.filter((r) => r.id !== action.id) };
    case 'ADD_CATEGORY': {
      const list = state.categories[action.kind];
      if (!action.name || list.some((c) => c.toLowerCase() === action.name.toLowerCase())) return state;
      return { ...state, categories: { ...state.categories, [action.kind]: [...list, action.name] } };
    }
    case 'REMOVE_CATEGORY':
      return {
        ...state,
        categories: { ...state.categories, [action.kind]: state.categories[action.kind].filter((c) => c !== action.name) },
      };

    /* ---- settings & data ---- */
    case 'UPDATE_SETTINGS':
      return { ...state, settings: { ...state.settings, ...action.settings } };
    case 'DISMISS_BANNER':
      return { ...state, meta: { ...state.meta, bannerDismissed: true } };
    case 'LOAD_SAMPLE':
      return buildSeed(state.settings, state.categories);
    case 'CLEAR_ALL':
      return emptyState(state.settings, state.categories);
    default:
      return state;
  }
}

function reducer(state, action) {
  const next = baseReducer(state, action);
  return next === state ? state : stampSnapshot(next);
}

function initState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return stampSnapshot(normalize(JSON.parse(raw)));
  } catch {
    /* corrupted or blocked storage: fall through to sample data */
  }
  return stampSnapshot(buildSeed());
}

function useStore() {
  const [state, dispatch] = useReducer(reducer, null, initState);
  const [saveInfo, setSaveInfo] = useState({ ok: true, at: null, bytes: 0 });
  const latest = useRef(state);
  latest.current = state;

  const save = useCallback((s) => {
    try {
      const json = JSON.stringify(s);
      localStorage.setItem(STORAGE_KEY, json);
      setSaveInfo({ ok: true, at: new Date(), bytes: json.length });
    } catch (e) {
      setSaveInfo({
        ok: false,
        at: null,
        bytes: 0,
        error: e && e.name === 'QuotaExceededError' ? 'Browser storage is full.' : 'This browser is blocking storage.',
      });
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => save(state), 150);
    return () => clearTimeout(t);
  }, [state, save]);

  useEffect(() => {
    const flush = () => save(latest.current);
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        dispatch({ type: 'LOAD', state: normalize(JSON.parse(e.newValue)) });
      } catch {
        /* ignore malformed writes from other tabs */
      }
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('storage', onStorage);
    };
  }, [save]);

  return [state, dispatch, saveInfo];
}

/* ============================================================================
   6. Theme
   ============================================================================ */

function useDarkMode(pref) {
  const resolve = useCallback(() => {
    if (pref === 'dark') return true;
    if (pref === 'light') return false;
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark') return true;
    if (attr === 'light') return false;
    return !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  }, [pref]);
  const [dark, setDark] = useState(resolve);
  useEffect(() => {
    setDark(resolve());
    if (pref !== 'system') return undefined;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const h = () => setDark(resolve());
    mq?.addEventListener?.('change', h);
    const mo = new MutationObserver(h);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      mq?.removeEventListener?.('change', h);
      mo.disconnect();
    };
  }, [pref, resolve]);
  return dark;
}

const chartColors = (dark) => ({
  grid: dark ? '#1e293b' : '#e2e8f0',
  axis: dark ? '#94a3b8' : '#64748b',
  surface: dark ? '#0f172a' : '#ffffff',
  accent: dark ? '#fbbf24' : '#d97706',
  income: dark ? '#34d399' : '#059669',
  expense: dark ? '#fb7185' : '#e11d48',
  cursor: dark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)',
});

/* ============================================================================
   7. App context
   ============================================================================ */

const AppCtx = createContext(null);
const useApp = () => useContext(AppCtx);

/* ============================================================================
   8. UI primitives
   ============================================================================ */

const inputCls =
  'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 ' +
  'focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 ' +
  'dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500';

function Button({ variant = 'secondary', size = 'md', icon: Icon, children, className, ...props }) {
  const variants = {
    primary: 'bg-amber-500 text-slate-950 hover:bg-amber-400 shadow-sm shadow-amber-900/10',
    secondary:
      'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
    ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white',
    danger: 'bg-rose-600 text-white hover:bg-rose-500',
    dangerGhost: 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10',
  };
  const sizes = { sm: 'h-8 px-3 text-xs gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-5 text-sm gap-2' };
  return (
    <button
      type="button"
      className={cx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-xl font-semibold transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-950',
        'disabled:pointer-events-none disabled:opacity-50',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {Icon && <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden="true" />}
      {children}
    </button>
  );
}

function IconButton({ icon: Icon, label, className, active, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors',
        'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
        active && 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white',
        className
      )}
      {...props}
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </button>
  );
}

function Card({ title, subtitle, action, children, className, bodyClass }) {
  return (
    <section
      className={cx(
        'min-w-0 rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 dark:shadow-none',
        className
      )}
    >
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-slate-50">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={cx('p-5', title && 'pt-3', bodyClass)}>{children}</div>
    </section>
  );
}

function Field({ label, htmlFor, hint, error, children, className }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {label}
        </label>
      )}
      {children}
      {hint && !error && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {error && <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}

function Segmented({ value, onChange, options, className, size = 'md' }) {
  return (
    <div
      role="radiogroup"
      className={cx('inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80', className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            value === o.value
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          )}
        >
          {o.icon && <o.icon className="h-3.5 w-3.5" aria-hidden="true" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Delta({ value, pct, fmt, className }) {
  const up = value >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold num',
        up ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400',
        className
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {fmt.money(value, { sign: true })}
      {pct !== undefined && pct !== null && <span className="font-semibold opacity-80">({fmt.pct(pct)})</span>}
    </span>
  );
}

function PnL({ value, pct, fmt, className }) {
  const cls = value > 0 ? 'text-emerald-600 dark:text-emerald-400' : value < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500';
  return (
    <span className={cx('num font-semibold', cls, className)}>
      {fmt.money(value, { sign: true })}
      {pct !== undefined && <span className="ml-1 text-xs font-medium opacity-90">{fmt.pct(pct)}</span>}
    </span>
  );
}

function CategoryBadge({ category, type, size = 'md' }) {
  const Icon = categoryIcon(category);
  const tone =
    type === 'income'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
      : type === 'transfer'
        ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400'
        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-xl', tone, size === 'sm' ? 'h-8 w-8' : 'h-10 w-10')}>
      <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-[18px] w-[18px]'} aria-hidden="true" />
    </span>
  );
}

function Meter({ ratio, className }) {
  const pct = Math.min(100, Math.max(0, ratio * 100));
  const tone = ratio > 1 ? 'bg-rose-500' : ratio >= 0.85 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800', className)}>
      <div className={cx('h-full rounded-full transition-[width] duration-500', tone)} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Sparkline({ points, width = 84, height = 28 }) {
  if (!points || points.length < 2) return <span className="text-xs text-slate-400">—</span>;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const x = (i) => 3 + (i * (width - 6)) / (points.length - 1);
  const y = (v) => height - 4 - ((v - min) / span) * (height - 8);
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const up = points[points.length - 1] >= points[0];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="overflow-visible">
      <path d={d} fill="none" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={up ? 'stroke-emerald-500' : 'stroke-rose-500'} />
      <circle cx={x(points.length - 1)} cy={y(points[points.length - 1])} r="2.75" className={up ? 'fill-emerald-500' : 'fill-rose-500'} />
    </svg>
  );
}

function EmptyState({ icon: Icon, title, body, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">{title}</p>
      {body && <p className="max-w-sm text-sm text-slate-500 dark:text-slate-400">{body}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

function Pill({ tone = 'slate', children, icon: Icon }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    amber: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
    rose: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300',
    emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
    sky: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
  };
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold', tones[tone])}>
      {Icon && <Icon className="h-3 w-3" aria-hidden="true" />}
      {children}
    </span>
  );
}

function AssetSwatch({ cls, dark }) {
  const c = assetClass(cls);
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: dark ? c.dark : c.light }} aria-hidden="true" />;
}

/* ---- modal shell ---- */

function Sheet({ title, subtitle, children, footer, wide }) {
  const { closeModal } = useApp();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="anim-fade absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]" onClick={closeModal} />
      <div
        className={cx(
          'anim-sheet relative flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900',
          'sm:rounded-2xl sm:border sm:border-slate-200 dark:border-slate-800',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        )}
        style={{ maxHeight: 'min(92vh, 92dvh)' }}
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" aria-hidden="true" />
        <header className="flex items-start justify-between gap-4 px-5 pb-3 pt-3 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">{title}</h3>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <IconButton icon={X} label="Close" onClick={closeModal} className="-mr-2" />
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-6">
          {children}
        </div>
        {footer && (
          <footer
            className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 pt-3 dark:border-slate-800 sm:px-6"
            style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
          >
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   9. Shared rows
   ============================================================================ */

function useAccountName() {
  const { state } = useApp();
  return useCallback(
    (id, fallback = 'Portfolio') => (id ? state.accounts.find((a) => a.id === id)?.name ?? 'Deleted account' : fallback),
    [state.accounts]
  );
}

function txDescription(tx, accName) {
  if (tx.type === 'transfer') {
    if (tx.category === 'Adjustment') return `Balance adjustment · ${accName(tx.accountId || tx.toAccountId)}`;
    return `${accName(tx.accountId)} → ${accName(tx.toAccountId)}`;
  }
  return accName(tx.accountId);
}

function TxAmount({ tx }) {
  const { fmt } = useApp();
  if (tx.type === 'income') return <span className="num font-bold text-emerald-600 dark:text-emerald-400">{fmt.money(tx.amount, { sign: true })}</span>;
  if (tx.type === 'expense') return <span className="num font-bold text-slate-900 dark:text-slate-100">{fmt.money(-tx.amount)}</span>;
  if (tx.category === 'Adjustment')
    return <span className="num font-semibold text-slate-500 dark:text-slate-400">{fmt.money(tx.toAccountId ? tx.amount : -tx.amount, { sign: true })}</span>;
  return <span className="num font-semibold text-slate-500 dark:text-slate-400">{fmt.money(tx.amount)}</span>;
}

function TxRow({ tx, showDate }) {
  const { openModal, deleteTx } = useApp();
  const accName = useAccountName();
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => openModal('tx', { initial: tx })}
        className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:hover:bg-slate-800/60 sm:px-3"
      >
        <CategoryBadge category={tx.category} type={tx.type} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{tx.note || tx.category}</span>
          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
            {showDate && <>{formatDate(tx.date, { day: 'numeric', month: 'short' })} · </>}
            <span className="md:hidden">{tx.note ? `${tx.category} · ` : ''}</span>
            {txDescription(tx, accName)}
          </span>
        </span>
        <span className="hidden w-32 shrink-0 md:block">
          <Pill tone={tx.type === 'income' ? 'emerald' : tx.type === 'transfer' ? 'sky' : 'slate'}>{tx.category}</Pill>
        </span>
        <span className="shrink-0 text-right text-sm sm:pr-9">
          <TxAmount tx={tx} />
        </span>
      </button>
      <button
        type="button"
        onClick={() => deleteTx(tx)}
        aria-label={`Delete ${tx.note || tx.category}`}
        title="Delete"
        className="absolute right-2 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-rose-500/10 sm:flex"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  );
}

/* ============================================================================
   10. Charts
   ============================================================================ */

function ChartTip({ title, rows }) {
  return (
    <div className="min-w-[180px] rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1.5 font-bold text-slate-900 dark:text-white">{title}</p>
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              {r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />}
              {r.label}
            </span>
            <span className={cx('num font-semibold text-slate-900 dark:text-slate-100', r.strong && 'font-extrabold')}>{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function NetWorthChart({ data, height = 240 }) {
  const { fmt, colors } = useApp();
  const values = data.map((d) => d.netWorth);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad_ = (max - min) * 0.15 || Math.abs(max) * 0.05 || 1;
  return (
    <div style={{ height }} className="-ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="nwFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colors.accent} stopOpacity={0.22} />
              <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={colors.grid} />
          <XAxis dataKey="month" tickFormatter={monthTick} tick={{ fill: colors.axis, fontSize: 11 }} axisLine={false} tickLine={false} dy={6} minTickGap={12} />
          <YAxis
            domain={[Math.floor(min - pad_), Math.ceil(max + pad_)]}
            tickFormatter={(v) => fmt.axis(v)}
            tick={{ fill: colors.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={52}
            tickCount={5}
          />
          <Tooltip
            cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '0' }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <ChartTip
                  title={monthLong(payload[0].payload.month) + (payload[0].payload.month === currentMonth() ? ' (today)' : '')}
                  rows={[
                    { label: 'Net worth', value: fmt.money(payload[0].payload.netWorth), strong: true, color: colors.accent },
                    { label: 'Cash & bank', value: fmt.money(payload[0].payload.cash) },
                    { label: 'Investments', value: fmt.money(payload[0].payload.investments) },
                    { label: 'Liabilities', value: fmt.money(-payload[0].payload.liabilities) },
                  ]}
                />
              ) : null
            }
          />
          <Area
            type="monotone"
            dataKey="netWorth"
            stroke={colors.accent}
            strokeWidth={2.25}
            fill="url(#nwFill)"
            dot={{ r: 3.5, fill: colors.accent, stroke: colors.surface, strokeWidth: 2 }}
            activeDot={{ r: 5.5, fill: colors.accent, stroke: colors.surface, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function CashFlowChart({ data, height = 230 }) {
  const { fmt, colors } = useApp();
  return (
    <div style={{ height }} className="-ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: 0 }} barGap={3} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={colors.grid} />
          <XAxis dataKey="month" tickFormatter={monthTick} tick={{ fill: colors.axis, fontSize: 11 }} axisLine={false} tickLine={false} dy={6} />
          <YAxis tickFormatter={(v) => fmt.axis(v)} tick={{ fill: colors.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={52} tickCount={5} />
          <Tooltip
            cursor={{ fill: colors.cursor }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <ChartTip
                  title={monthLong(payload[0].payload.month)}
                  rows={[
                    { label: 'Income', value: fmt.money(payload[0].payload.income), color: colors.income },
                    { label: 'Expenses', value: fmt.money(payload[0].payload.expense), color: colors.expense },
                    { label: 'Net saved', value: fmt.money(payload[0].payload.income - payload[0].payload.expense, { sign: true }), strong: true },
                  ]}
                />
              ) : null
            }
          />
          <Bar dataKey="income" name="Income" fill={colors.income} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
          <Bar dataKey="expense" name="Expenses" fill={colors.expense} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function PriceChart({ history, height = 180 }) {
  const { fmt, colors } = useApp();
  const vals = history.map((h) => h.price);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const p = (max - min) * 0.15 || max * 0.05 || 1;
  return (
    <div style={{ height }} className="-ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={history} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="pxFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={colors.accent} stopOpacity={0.2} />
              <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={colors.grid} />
          <XAxis dataKey="date" tickFormatter={(d) => formatDate(d, { day: 'numeric', month: 'short' })} tick={{ fill: colors.axis, fontSize: 11 }} axisLine={false} tickLine={false} dy={6} minTickGap={18} />
          <YAxis domain={[min - p, max + p]} tickFormatter={(v) => fmt.axis(v)} tick={{ fill: colors.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={52} tickCount={4} />
          <Tooltip
            cursor={{ stroke: colors.axis, strokeWidth: 1 }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <ChartTip title={formatDate(payload[0].payload.date)} rows={[{ label: 'Price', value: fmt.money(payload[0].payload.price), strong: true, color: colors.accent }]} />
              ) : null
            }
          />
          <Area type="monotone" dataKey="price" stroke={colors.accent} strokeWidth={2} fill="url(#pxFill)" dot={{ r: 3, fill: colors.accent, stroke: colors.surface, strokeWidth: 2 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function AllocationBar({ rows, total }) {
  const { dark } = useApp();
  if (!total) return null;
  return (
    <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label="Allocation by asset class">
      {rows.map((r) => (
        <div
          key={r.id}
          title={`${r.label}: ${((r.value / total) * 100).toFixed(1)}%`}
          style={{ width: `${(r.value / total) * 100}%`, background: dark ? r.dark : r.light }}
          className="h-full min-w-[3px] first:rounded-l-full last:rounded-r-full"
        />
      ))}
    </div>
  );
}

function useAllocation() {
  const { state } = useApp();
  return useMemo(() => {
    const by = {};
    for (const i of state.investments) {
      const v = i.sharesOwned * i.currentPrice;
      if (v <= 0) continue;
      by[i.assetClass] = (by[i.assetClass] || 0) + v;
    }
    const rows = ASSET_CLASSES.filter((c) => by[c.id]).map((c) => ({ ...c, value: by[c.id] }));
    return { rows, total: sum(rows, (r) => r.value) };
  }, [state.investments]);
}

/* ============================================================================
   11. Dashboard
   ============================================================================ */

function Dashboard() {
  const { state, totals, fmt, openModal, navigate, dispatch, confirm } = useApp();
  const [range, setRange] = useState('6M');
  const cm = currentMonth();
  const pm = addMonths(cm, -1);
  const flows = useMemo(() => monthlyFlows(state.transactions), [state.transactions]);
  const cur = flows[cm] || EMPTY_FLOW;
  const prev = flows[pm] || EMPTY_FLOW;

  const snaps = state.snapshots;
  const shown = range === '6M' ? snaps.slice(-7) : range === '1Y' ? snaps.slice(-13) : snaps;
  const prevSnap = snaps.find((s) => s.month === pm);
  const firstSnap = shown[0];
  const mom = prevSnap ? totals.netWorth - prevSnap.netWorth : null;
  const momPct = prevSnap && prevSnap.netWorth ? (mom / Math.abs(prevSnap.netWorth)) * 100 : null;
  const rangeGain = firstSnap && shown.length > 1 ? totals.netWorth - firstSnap.netWorth : null;

  const cashflow = useMemo(
    () => Array.from({ length: 6 }, (_, i) => addMonths(cm, i - 5)).map((m) => ({ month: m, income: flows[m]?.income || 0, expense: flows[m]?.expense || 0 })),
    [flows, cm]
  );
  const saved = cur.income - cur.expense;
  const savingsRate = cur.income > 0 ? (saved / cur.income) * 100 : null;

  if (!state.accounts.length && !state.investments.length) return <Onboarding />;

  return (
    <div className="space-y-4 lg:space-y-6">
      {state.meta.sample && !state.meta.bannerDismissed && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 dark:border-amber-500/30 dark:bg-amber-500/10 sm:flex-row sm:items-center">
          <Sparkles className="hidden h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 sm:block" aria-hidden="true" />
          <p className="flex-1 text-sm text-amber-900 dark:text-amber-100">
            <strong>You’re looking at sample data.</strong> Everything works: add, edit and delete freely. When you’re ready, erase it and start with your own accounts.
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                confirm({
                  title: 'Start with a clean slate?',
                  message: 'This erases the sample accounts, transactions, holdings, budgets and bills. Your settings and categories are kept.',
                  confirmLabel: 'Erase sample data',
                  danger: true,
                  doneMessage: 'All data erased',
                  onConfirm: () => dispatch({ type: 'CLEAR_ALL' }),
                })
              }
            >
              Start fresh
            </Button>
            <Button size="sm" variant="ghost" onClick={() => dispatch({ type: 'DISMISS_BANNER' })}>
              Keep exploring
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3 lg:gap-6">
        {/* Net worth hero */}
        <Card className="lg:col-span-2" bodyClass="pt-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Net worth</p>
              <p className="mt-1 text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-5xl num">{fmt.money(totals.netWorth)}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                {mom !== null ? (
                  <>
                    <Delta value={mom} fmt={fmt} pct={momPct} />
                    <span>vs end of {monthName(pm, 'long')}</span>
                  </>
                ) : (
                  <span>Your first month. Growth appears here next month.</span>
                )}
              </div>
            </div>
            <Segmented
              size="sm"
              value={range}
              onChange={setRange}
              options={[
                { value: '6M', label: '6M' },
                { value: '1Y', label: '1Y' },
                { value: 'ALL', label: 'All' },
              ]}
            />
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-4">
            {[
              { label: 'Cash & bank', value: totals.cash, icon: Landmark, go: 'accounts' },
              { label: 'Investments', value: totals.investments, icon: TrendingUp, go: 'investments' },
              { label: 'Liabilities', value: -totals.liabilities, icon: CreditCard, go: 'accounts' },
            ].map((k) => (
              <button
                key={k.label}
                type="button"
                onClick={() => navigate(k.go)}
                className="min-w-0 rounded-xl bg-slate-50 px-3 py-2.5 text-left transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:bg-slate-800/60 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <k.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{k.label}</span>
                </span>
                <span className="mt-0.5 block truncate text-sm font-bold text-slate-900 dark:text-slate-100 sm:text-base num">
                  <span className="sm:hidden">{fmt.compact(k.value)}</span>
                  <span className="hidden sm:inline">{fmt.money(k.value)}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="mt-5">
            {shown.length > 1 ? (
              <NetWorthChart data={shown} />
            ) : (
              <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                The growth line starts once there are two months of history.
              </p>
            )}
            {rangeGain !== null && (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {rangeGain >= 0 ? 'Up' : 'Down'} <span className="num font-semibold text-slate-700 dark:text-slate-200">{fmt.money(Math.abs(rangeGain))}</span> since{' '}
                {monthLong(firstSnap.month)}.
              </p>
            )}
          </div>
        </Card>

        <div className="grid content-start gap-4 lg:gap-6">
          <Card title="Quick actions">
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Add expense', icon: ArrowDownRight, tone: 'text-rose-600 dark:text-rose-400', on: () => openModal('tx', { defaultType: 'expense' }) },
                { label: 'Add income', icon: ArrowUpRight, tone: 'text-emerald-600 dark:text-emerald-400', on: () => openModal('tx', { defaultType: 'income' }) },
                { label: 'Transfer', icon: ArrowLeftRight, tone: 'text-sky-600 dark:text-sky-400', on: () => openModal('tx', { defaultType: 'transfer' }) },
                { label: 'Update investments', icon: RefreshCw, tone: 'text-amber-600 dark:text-amber-400', on: () => openModal('bulkPrice') },
              ].map((a) => (
                <button
                  key={a.label}
                  type="button"
                  onClick={a.on}
                  className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 px-3 py-3 text-left text-sm font-semibold text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-800 dark:text-slate-100 dark:hover:border-slate-700 dark:hover:bg-slate-800/60"
                >
                  <a.icon className={cx('h-5 w-5', a.tone)} aria-hidden="true" />
                  {a.label}
                </button>
              ))}
            </div>
          </Card>

          <Card title={monthLong(cm)} subtitle={`${daysInMonth(cm) - new Date().getDate()} days left this month`}>
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Income</dt>
                <dd className="num font-semibold text-emerald-600 dark:text-emerald-400">{fmt.money(cur.income)}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Expenses</dt>
                <dd className="num font-semibold text-slate-900 dark:text-slate-100">{fmt.money(cur.expense)}</dd>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-slate-200 pt-2.5 dark:border-slate-700">
                <dt className="font-semibold text-slate-700 dark:text-slate-200">Saved</dt>
                <dd>
                  <PnL value={saved} fmt={fmt} />
                </dd>
              </div>
            </dl>
            {savingsRate !== null && (
              <div className="mt-4">
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">Savings rate</span>
                  <span className="num font-bold text-slate-900 dark:text-slate-100">{savingsRate.toFixed(0)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={cx('h-full rounded-full', savingsRate >= 20 ? 'bg-emerald-500' : savingsRate >= 0 ? 'bg-amber-500' : 'bg-rose-500')}
                    style={{ width: `${Math.min(100, Math.max(0, savingsRate))}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {savingsRate >= 20 ? 'On track: 20% or more of income kept.' : 'A common target is keeping 20% of income.'}
                </p>
              </div>
            )}
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3 lg:gap-6">
        <Card
          className="lg:col-span-2"
          title="Cash flow"
          subtitle={`Income and spending per month in ${fmt.symbol}, last six months (transfers excluded)`}
          action={
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-600 dark:bg-emerald-400" />
                Income
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-rose-600 dark:bg-rose-400" />
                Expenses
              </span>
            </div>
          }
        >
          <CashFlowChart data={cashflow} />
        </Card>
        <SpendingCard cur={cur} prev={prev} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:gap-6 xl:grid-cols-3">
        <BudgetsCard spent={cur.byCat} />
        <AccountsCard />
        <AllocationCard className="md:col-span-2 xl:col-span-1" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3 lg:gap-6">
        <Card
          className="lg:col-span-2"
          title="Recent transactions"
          action={
            <Button size="sm" variant="ghost" onClick={() => navigate('transactions')}>
              View all <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          }
          bodyClass="px-2 pb-3 sm:px-3"
        >
          {state.transactions.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {[...state.transactions]
                .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
                .slice(0, 7)
                .map((t) => (
                  <TxRow key={t.id} tx={t} showDate />
                ))}
            </ul>
          ) : (
            <EmptyState icon={ReceiptText} title="No transactions yet" body="Log your first expense or income to see it here." />
          )}
        </Card>
        <BillsCard />
      </div>
    </div>
  );
}

function SpendingCard({ cur, prev }) {
  const { fmt, navigate } = useApp();
  const rows = Object.entries(cur.byCat)
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);
  const top = rows.slice(0, 6);
  const rest = sum(rows.slice(6), (r) => r.amount);
  if (rest > 0) top.push({ category: 'Everything else', amount: rest });
  const max = Math.max(1, ...top.map((r) => r.amount));
  const diff = cur.expense - prev.expense;
  return (
    <Card title="Where the money went" subtitle={`${monthLong(currentMonth())} · ${fmt.money(cur.expense)} spent`}>
      {top.length ? (
        <>
          <ul className="space-y-3">
            {top.map((r) => {
              const Icon = r.category === 'Everything else' ? Ellipsis : categoryIcon(r.category);
              return (
                <li key={r.category}>
                  <button
                    type="button"
                    className="block w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                    onClick={() => r.category !== 'Everything else' && navigate('transactions', { category: r.category, period: 'this-month' })}
                    title={`${r.category}: ${fmt.money(r.amount)}`}
                  >
                    <span className="mb-1 flex items-center justify-between gap-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-200">
                        <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate font-medium">{r.category}</span>
                      </span>
                      <span className="num shrink-0 font-semibold text-slate-900 dark:text-slate-100">{fmt.money(r.amount)}</span>
                    </span>
                    <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <span className="block h-full rounded-full bg-[#2a78d6] dark:bg-[#3987e5]" style={{ width: `${(r.amount / max) * 100}%` }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {prev.expense > 0 && (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              <span className={cx('num font-semibold', diff > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400')}>
                {fmt.money(Math.abs(diff))} {diff > 0 ? 'more' : 'less'}
              </span>{' '}
              than all of {monthName(addMonths(currentMonth(), -1), 'long')}.
            </p>
          )}
        </>
      ) : (
        <EmptyState icon={ShoppingCart} title="No spending yet this month" />
      )}
    </Card>
  );
}

function BudgetsCard({ spent }) {
  const { state, fmt, navigate } = useApp();
  const rows = Object.entries(state.budgets)
    .map(([category, limit]) => ({ category, limit, spent: spent[category] || 0 }))
    .sort((a, b) => b.spent / b.limit - a.spent / a.limit)
    .slice(0, 5);
  return (
    <Card
      title="Budgets"
      subtitle="Most used first"
      action={
        <Button size="sm" variant="ghost" onClick={() => navigate('plan')}>
          Manage
        </Button>
      }
    >
      {rows.length ? (
        <ul className="space-y-3.5">
          {rows.map((r) => {
            const ratio = r.spent / r.limit;
            const over = r.spent - r.limit;
            return (
              <li key={r.category}>
                <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">{r.category}</span>
                  <span className="num shrink-0 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{fmt.money(r.spent)}</span> / {fmt.money(r.limit)}
                  </span>
                </div>
                <Meter ratio={ratio} />
                {over > 0 && (
                  <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                    <TriangleAlert className="h-3 w-3" aria-hidden="true" /> Over by {fmt.money(over)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={Target} title="No budgets set" body="Give categories a monthly limit to track them here." action={<Button size="sm" onClick={() => navigate('plan')}>Set budgets</Button>} />
      )}
    </Card>
  );
}

function AccountsCard() {
  const { state, fmt, navigate } = useApp();
  const sorted = [...state.accounts].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).slice(0, 6);
  return (
    <Card
      title="Accounts"
      subtitle={`${state.accounts.length} account${state.accounts.length === 1 ? '' : 's'}`}
      action={
        <Button size="sm" variant="ghost" onClick={() => navigate('accounts')}>
          All accounts
        </Button>
      }
      bodyClass="px-3 pb-3"
    >
      <ul>
        {sorted.map((a) => {
          const T = ACCOUNT_TYPES[a.type];
          return (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => navigate('transactions', { accountId: a.id })}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:hover:bg-slate-800/60"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <T.icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{a.name}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">{T.label}</span>
                </span>
                <span className={cx('num shrink-0 text-sm font-bold', T.liability || a.balance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100')}>
                  {fmt.money(a.balance)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function AllocationCard({ className }) {
  const { fmt, navigate, totals, dark } = useApp();
  const { rows, total } = useAllocation();
  const pnl = totals.investments - totals.invested;
  return (
    <Card
      className={className}
      title="Portfolio"
      subtitle={
        <>
          {fmt.money(totals.investments)} · <PnL value={pnl} fmt={fmt} pct={totals.invested ? (pnl / totals.invested) * 100 : 0} className="text-xs" />
        </>
      }
      action={
        <Button size="sm" variant="ghost" onClick={() => navigate('investments')}>
          Holdings
        </Button>
      }
    >
      {total > 0 ? (
        <>
          <AllocationBar rows={rows} total={total} />
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-200">
                  <AssetSwatch cls={r.id} dark={dark} />
                  <span className="truncate">{r.label}</span>
                </span>
                <span className="num shrink-0 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{((r.value / total) * 100).toFixed(1)}%</span> · {fmt.compact(r.value)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState icon={CandlestickChart} title="No holdings yet" />
      )}
    </Card>
  );
}

function BillsCard() {
  const { state, fmt, openModal, navigate } = useApp();
  const items = state.recurring
    .map((r) => ({ r, s: recurringStatus(r) }))
    .filter(({ s }) => s.state !== 'posted')
    .sort((a, b) => a.s.due.localeCompare(b.s.due))
    .slice(0, 5);
  const posted = state.recurring.filter((r) => recurringStatus(r).state === 'posted').length;
  return (
    <Card
      title="Bills & recurring"
      subtitle={state.recurring.length ? `${posted} of ${state.recurring.length} done this month` : undefined}
      action={
        <Button size="sm" variant="ghost" onClick={() => navigate('plan')}>
          All
        </Button>
      }
      bodyClass="px-3 pb-3"
    >
      {items.length ? (
        <ul className="space-y-1">
          {items.map(({ r, s }) => (
            <li key={r.id} className="flex items-center gap-3 rounded-xl px-2 py-2">
              <CategoryBadge category={r.type === 'transfer' ? 'Transfer' : r.category} type={r.type} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.name}</span>
                <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="num">{fmt.money(r.amount)}</span>
                  <DueLabel s={s} />
                </span>
              </span>
              <Button size="sm" onClick={() => openModal('tx', { fromRecurring: r })}>
                {r.type === 'income' ? 'Received' : 'Paid'}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={CircleCheck}
          title={state.recurring.length ? 'All caught up' : 'No recurring items'}
          body={state.recurring.length ? 'Every bill for this month is recorded.' : 'Add rent, salary and bills to get reminders.'}
        />
      )}
    </Card>
  );
}

function DueLabel({ s }) {
  if (s.state === 'posted') return <Pill tone="emerald" icon={Check}>Done</Pill>;
  if (s.state === 'overdue') return <Pill tone="rose" icon={TriangleAlert}>{Math.abs(s.days)}d overdue</Pill>;
  if (s.state === 'today') return <Pill tone="amber">Due today</Pill>;
  if (s.state === 'soon') return <Pill tone="amber">In {s.days}d</Pill>;
  return <Pill>{formatDate(s.due, { day: 'numeric', month: 'short' })}</Pill>;
}

function Onboarding() {
  const { openModal, dispatch } = useApp();
  const steps = [
    { icon: Landmark, title: 'Add your accounts', body: 'Banks, mobile wallets, cash, credit cards and loans, with today’s balances.', action: () => openModal('account') },
    { icon: ReceiptText, title: 'Log what comes in and goes out', body: 'Every expense deducts from the account you pick, instantly.', action: () => openModal('tx', { defaultType: 'expense' }) },
    { icon: CandlestickChart, title: 'Add your investments', body: 'PSX shares, mutual funds, property, gold and crypto, valued at your latest price.', action: () => openModal('investment') },
  ];
  return (
    <div className="mx-auto max-w-2xl py-6">
      <p className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">Welcome to Hisaab</p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white text-balance">Your money, counted in one place.</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-400">Everything stays on this device. Nothing is uploaded anywhere.</p>
      <ol className="mt-8 space-y-3">
        {steps.map((s, i) => (
          <li key={s.title}>
            <button
              type="button"
              onClick={s.action}
              className="flex w-full items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-amber-500/60"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400">
                <s.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="flex-1">
                <span className="block font-bold text-slate-900 dark:text-white">
                  <span className="num mr-1.5 text-slate-400">{i + 1}.</span>
                  {s.title}
                </span>
                <span className="block text-sm text-slate-500 dark:text-slate-400">{s.body}</span>
              </span>
              <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
        Want to look around first?{' '}
        <button type="button" onClick={() => dispatch({ type: 'LOAD_SAMPLE' })} className="font-semibold text-amber-700 underline-offset-2 hover:underline dark:text-amber-400">
          Load sample data
        </button>
      </p>
    </div>
  );
}

/* ============================================================================
   12. Transactions page
   ============================================================================ */

const PERIODS = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: '3m', label: 'Last 3 months' },
  { value: 'ytd', label: 'This year' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
];

function periodRange(period, from, to) {
  const cm = currentMonth();
  switch (period) {
    case 'this-month':
      return [`${cm}-01`, `${cm}-31`];
    case 'last-month': {
      const pm = addMonths(cm, -1);
      return [`${pm}-01`, `${pm}-31`];
    }
    case '3m':
      return [`${addMonths(cm, -2)}-01`, '9999-12-31'];
    case 'ytd':
      return [`${cm.slice(0, 4)}-01-01`, '9999-12-31'];
    case 'custom':
      return [from || '0000-01-01', to || '9999-12-31'];
    default:
      return null;
  }
}

function toCSV(transactions, accName) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Date', 'Type', 'Category', 'Account', 'To account', 'Amount', 'Note'];
  const lines = transactions.map((t) =>
    [t.date, t.type, t.category, accName(t.accountId, ''), accName(t.toAccountId, ''), t.type === 'expense' ? -t.amount : t.amount, t.note]
      .map(esc)
      .join(',')
  );
  return [head.join(','), ...lines].join('\n');
}

function TransactionsPage({ preset }) {
  const { state, fmt, openModal } = useApp();
  const accName = useAccountName();
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [account, setAccount] = useState(preset?.accountId || 'all');
  const [category, setCategory] = useState(preset?.category || 'all');
  const [period, setPeriod] = useState(preset?.period || 'all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(60);

  const allCategories = useMemo(() => {
    const set = new Set([...state.categories.expense, ...state.categories.income, 'Transfer', 'Investment', 'Adjustment']);
    state.transactions.forEach((t) => set.add(t.category));
    return [...set];
  }, [state.categories, state.transactions]);

  const filtered = useMemo(() => {
    const range = periodRange(period, from, to);
    const needle = q.trim().toLowerCase();
    return state.transactions
      .filter((t) => {
        if (type !== 'all' && t.type !== type) return false;
        if (account !== 'all' && t.accountId !== account && t.toAccountId !== account) return false;
        if (category !== 'all' && t.category !== category) return false;
        if (range && (t.date < range[0] || t.date > range[1])) return false;
        if (needle) {
          const hay = `${t.note} ${t.category} ${accName(t.accountId, '')} ${accName(t.toAccountId, '')} ${t.amount}`.toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  }, [state.transactions, q, type, account, category, period, from, to, accName]);

  const totalsF = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const t of filtered) {
      if (t.type === 'income') income += t.amount;
      else if (t.type === 'expense') expense += t.amount;
    }
    return { income, expense };
  }, [filtered]);

  const groups = useMemo(() => {
    const out = [];
    let lastDate = null;
    for (const t of filtered.slice(0, limit)) {
      if (t.date !== lastDate) {
        out.push({ date: t.date, items: [] });
        lastDate = t.date;
      }
      out[out.length - 1].items.push(t);
    }
    return out;
  }, [filtered, limit]);

  const activeFilters = [type !== 'all', account !== 'all', category !== 'all', period !== 'all', q].filter(Boolean).length;
  const reset = () => {
    setQ('');
    setType('all');
    setAccount('all');
    setCategory('all');
    setPeriod('all');
    setFrom('');
    setTo('');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Transactions"
        subtitle={`${state.transactions.length} recorded`}
        actions={
          <>
            <Button
              icon={Download}
              onClick={() =>
                openModal('export', {
                  title: 'Export transactions',
                  subtitle: `${filtered.length} transactions matching your filters, as CSV for Excel or Google Sheets.`,
                  filename: `hisaab-transactions-${todayISO()}.csv`,
                  mime: 'text/csv',
                  content: toCSV(filtered, accName),
                })
              }
            >
              <span className="hidden sm:inline">Export CSV</span>
              <span className="sm:hidden">CSV</span>
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => openModal('tx', { defaultType: 'expense' })}>
              Add
            </Button>
          </>
        }
      />

      <Card bodyClass="p-3 sm:p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                id="tx-search"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search notes, categories, accounts, amounts"
                className={cx(inputCls, 'pl-9')}
                aria-label="Search transactions"
              />
            </div>
            <Segmented
              className="w-full lg:w-auto"
              value={type}
              onChange={setType}
              options={[
                { value: 'all', label: 'All' },
                { value: 'expense', label: 'Expenses' },
                { value: 'income', label: 'Income' },
                { value: 'transfer', label: 'Transfers' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <select id="tx-filter-account" aria-label="Account" className={inputCls} value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="all">All accounts</option>
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select id="tx-filter-category" aria-label="Category" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">All categories</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select id="tx-filter-period" aria-label="Period" className={inputCls} value={period} onChange={(e) => setPeriod(e.target.value)}>
              {PERIODS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <Button variant="ghost" onClick={reset} disabled={!activeFilters} className="h-auto">
              Clear filters{activeFilters ? ` (${activeFilters})` : ''}
            </Button>
          </div>
          {period === 'custom' && (
            <div className="grid grid-cols-2 gap-2 md:max-w-md">
              <Field label="From" htmlFor="tx-from">
                <input id="tx-from" type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="To" htmlFor="tx-to">
                <input id="tx-to" type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {[
          { label: 'Money in', value: totalsF.income, cls: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Money out', value: -totalsF.expense, cls: 'text-slate-900 dark:text-slate-100' },
          {
            label: 'Net',
            value: totalsF.income - totalsF.expense,
            cls: totalsF.income - totalsF.expense >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
            sign: true,
          },
        ].map((k) => (
          <div key={k.label} className="min-w-0 rounded-2xl border border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{k.label}</p>
            <p className={cx('mt-0.5 truncate text-sm font-extrabold sm:text-lg num', k.cls)}>{fmt.money(k.value, { sign: k.sign })}</p>
          </div>
        ))}
      </div>

      <Card bodyClass="px-1 py-2 sm:px-3">
        {groups.length ? (
          <>
            {groups.map((g) => {
              const net = sum(g.items, (t) => (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0));
              return (
                <div key={g.date} className="mb-1">
                  <div className="sticky top-[57px] z-10 flex items-center justify-between bg-white/95 px-3 py-2 text-xs backdrop-blur dark:bg-slate-900/95 lg:top-[65px]">
                    <span className="font-bold text-slate-700 dark:text-slate-300">{relativeDay(g.date)}</span>
                    {net !== 0 && <span className="num font-semibold text-slate-500 dark:text-slate-400">{fmt.money(net, { sign: true })}</span>}
                  </div>
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {g.items.map((t) => (
                      <TxRow key={t.id} tx={t} />
                    ))}
                  </ul>
                </div>
              );
            })}
            {filtered.length > limit && (
              <div className="flex justify-center py-3">
                <Button onClick={() => setLimit((l) => l + 60)}>Show more ({filtered.length - limit} left)</Button>
              </div>
            )}
          </>
        ) : (
          <EmptyState
            icon={Search}
            title={state.transactions.length ? 'Nothing matches these filters' : 'No transactions yet'}
            body={state.transactions.length ? 'Try a wider date range or clear the filters.' : 'Add your first expense or income.'}
            action={
              state.transactions.length ? (
                <Button onClick={reset}>Clear filters</Button>
              ) : (
                <Button variant="primary" icon={Plus} onClick={() => openModal('tx', { defaultType: 'expense' })}>
                  Add transaction
                </Button>
              )
            }
          />
        )}
      </Card>
    </div>
  );
}

function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ============================================================================
   13. Investments page
   ============================================================================ */

function InvestmentsPage() {
  const { state, fmt, totals, openModal, dark } = useApp();
  const [cls, setCls] = useState('all');
  const [sort, setSort] = useState('value');
  const { rows: alloc, total } = useAllocation();
  const pnl = totals.investments - totals.invested;
  const today = todayISO();

  const holdings = useMemo(() => {
    const list = state.investments
      .filter((i) => cls === 'all' || i.assetClass === cls)
      .map((i) => ({ ...i, ...holdingStats(i), age: i.lastUpdated ? daysBetween(i.lastUpdated, today) : 999 }));
    const sorters = {
      value: (a, b) => b.value - a.value,
      pnl: (a, b) => b.pct - a.pct,
      name: (a, b) => a.ticker.localeCompare(b.ticker),
      stale: (a, b) => b.age - a.age,
    };
    return list.sort(sorters[sort]);
  }, [state.investments, cls, sort, today]);
  const staleCount = state.investments.filter((i) => i.sharesOwned > 0 && (!i.lastUpdated || daysBetween(i.lastUpdated, today) > STALE_PRICE_DAYS)).length;

  return (
    <div className="space-y-4 lg:space-y-6">
      <PageHeader
        title="Investments"
        subtitle={`${state.investments.length} holding${state.investments.length === 1 ? '' : 's'} across ${alloc.length} asset class${alloc.length === 1 ? '' : 'es'}`}
        actions={
          <>
            <Button icon={RefreshCw} onClick={() => openModal('bulkPrice')} disabled={!state.investments.length}>
              Update prices
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => openModal('investment')}>
              Add holding
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        <StatTile label="Market value" value={fmt.money(totals.investments)} />
        <StatTile label="Invested (cost)" value={fmt.money(totals.invested)} />
        <StatTile
          label="Unrealised gain"
          value={<PnL value={pnl} fmt={fmt} />}
          foot={totals.invested ? fmt.pct((pnl / totals.invested) * 100) + ' on cost' : null}
          tone={pnl >= 0 ? 'up' : 'down'}
        />
        <StatTile label="Realised gain" value={<PnL value={totals.realized} fmt={fmt} />} foot="From sales" tone={totals.realized >= 0 ? 'up' : 'down'} />
      </div>

      {total > 0 && (
        <Card title="Allocation" subtitle="Share of market value by asset class">
          <AllocationBar rows={alloc} total={total} />
          <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
            {alloc.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setCls(cls === r.id ? 'all' : r.id)}
                  className={cx(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                    cls === r.id ? 'bg-slate-100 dark:bg-slate-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-slate-200">
                    <AssetSwatch cls={r.id} dark={dark} />
                    <span className="truncate">{r.label}</span>
                  </span>
                  <span className="num shrink-0 text-xs">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{((r.value / total) * 100).toFixed(1)}%</span>
                    <span className="text-slate-500 dark:text-slate-400"> · {fmt.compact(r.value)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {staleCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <CalendarClock className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <p className="flex-1">
            {staleCount} holding{staleCount === 1 ? ' has' : 's have'} a price older than {STALE_PRICE_DAYS} days, so your net worth may be off.
          </p>
          <Button size="sm" onClick={() => openModal('bulkPrice', { onlyStale: true })}>
            Update now
          </Button>
        </div>
      )}

      <Card bodyClass="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="no-scrollbar -mx-1 flex max-w-full gap-1 overflow-x-auto px-1">
            {[{ id: 'all', label: 'All' }, ...ASSET_CLASSES.filter((c) => state.investments.some((i) => i.assetClass === c.id))].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCls(c.id)}
                className={cx(
                  'whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                  cls === c.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
          <select id="inv-sort" aria-label="Sort holdings" className={cx(inputCls.replace('w-full ', ''), 'w-auto py-1.5 text-xs')} value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="value">Sort: market value</option>
            <option value="pnl">Sort: return %</option>
            <option value="name">Sort: name</option>
            <option value="stale">Sort: oldest price</option>
          </select>
        </div>

        {holdings.length ? (
          <>
            {/* desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 font-bold">Holding</th>
                    <th className="px-3 py-3 text-right font-bold">Quantity</th>
                    <th className="px-3 py-3 text-right font-bold">Avg cost</th>
                    <th className="px-3 py-3 text-right font-bold">Price</th>
                    <th className="px-3 py-3 text-right font-bold">Market value</th>
                    <th className="px-3 py-3 text-right font-bold">Gain / loss</th>
                    <th className="hidden px-3 py-3 font-bold xl:table-cell">Trend</th>
                    <th className="px-4 py-3" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {holdings.map((h) => (
                    <tr
                      key={h.id}
                      className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      onClick={() => openModal('holding', { id: h.id })}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <AssetSwatch cls={h.assetClass} dark={dark} />
                          <div className="min-w-0">
                            <p className="font-mono text-[13px] font-semibold text-slate-900 dark:text-white">{h.ticker}</p>
                            <p className="max-w-[220px] truncate text-xs text-slate-500 dark:text-slate-400">{h.name || assetClass(h.assetClass).label}</p>
                          </div>
                        </div>
                      </td>
                      <td className="num px-3 py-3 text-right text-slate-700 dark:text-slate-300">{fmt.qty(h.sharesOwned)}</td>
                      <td className="num px-3 py-3 text-right text-slate-700 dark:text-slate-300">{fmt.money(h.averageCost)}</td>
                      <td className="px-3 py-3 text-right">
                        <p className="num font-semibold text-slate-900 dark:text-slate-100">{fmt.money(h.currentPrice)}</p>
                        <PriceAge days={h.age} />
                      </td>
                      <td className="num px-3 py-3 text-right font-bold text-slate-900 dark:text-white">{fmt.money(h.value)}</td>
                      <td className="px-3 py-3 text-right">
                        <PnL value={h.pnl} fmt={fmt} />
                        <p className={cx('num text-xs font-semibold', h.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>{fmt.pct(h.pct)}</p>
                      </td>
                      <td className="hidden px-3 py-3 xl:table-cell">
                        <Sparkline points={(h.priceHistory || []).map((p) => p.price)} />
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
                          <IconButton icon={RefreshCw} label={`Update ${h.ticker} price`} onClick={() => openModal('price', { id: h.id })} />
                          <IconButton icon={Plus} label={`Buy more ${h.ticker}`} onClick={() => openModal('trade', { id: h.id, side: 'buy' })} />
                          <IconButton icon={Minus} label={`Sell ${h.ticker}`} onClick={() => openModal('trade', { id: h.id, side: 'sell' })} disabled={h.sharesOwned <= 0} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* mobile cards */}
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/70 md:hidden">
              {holdings.map((h) => (
                <li key={h.id}>
                  <button type="button" onClick={() => openModal('holding', { id: h.id })} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-slate-50 dark:active:bg-slate-800/50">
                    <AssetSwatch cls={h.assetClass} dark={dark} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold text-slate-900 dark:text-white">{h.ticker}</span>
                        <PriceAge days={h.age} compact />
                      </span>
                      <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                        {fmt.qty(h.sharesOwned)} × {fmt.money(h.currentPrice)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="num block text-sm font-bold text-slate-900 dark:text-white">{fmt.money(h.value)}</span>
                      <span className={cx('num block text-xs font-semibold', h.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                        {fmt.money(h.pnl, { sign: true })} · {fmt.pct(h.pct)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <EmptyState
            icon={CandlestickChart}
            title="No holdings here yet"
            body="Add PSX shares, mutual fund units, property, gold, crypto or foreign cash."
            action={
              <Button variant="primary" icon={Plus} onClick={() => openModal('investment')}>
                Add holding
              </Button>
            }
          />
        )}
      </Card>
    </div>
  );
}

function PriceAge({ days, compact }) {
  if (days > STALE_PRICE_DAYS) return <Pill tone="amber" icon={CalendarClock}>{compact ? `${days}d old` : `Price ${days}d old`}</Pill>;
  if (compact) return null;
  return <p className="text-[11px] text-slate-500 dark:text-slate-400">{days <= 0 ? 'Updated today' : `${days}d ago`}</p>;
}

function StatTile({ label, value, foot, tone }) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
      <div className="mt-1 truncate text-lg font-extrabold text-slate-900 dark:text-white sm:text-xl num">{value}</div>
      {foot && (
        <p className={cx('mt-0.5 text-xs', tone === 'up' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'down' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400')}>
          {foot}
        </p>
      )}
    </div>
  );
}

/* ============================================================================
   14. Accounts page
   ============================================================================ */

function AccountsPage() {
  const { state, fmt, totals, openModal, navigate } = useApp();
  const cm = currentMonth();
  const monthly = useMemo(() => {
    const m = {};
    for (const t of state.transactions) {
      if (!t.date.startsWith(cm)) continue;
      if (t.type === 'income' || (t.type === 'transfer' && t.toAccountId)) {
        const id = t.type === 'income' ? t.accountId : t.toAccountId;
        (m[id] ||= { in: 0, out: 0 }).in += t.amount;
      }
      if ((t.type === 'expense' || t.type === 'transfer') && t.accountId) (m[t.accountId] ||= { in: 0, out: 0 }).out += t.amount;
    }
    return m;
  }, [state.transactions, cm]);

  const assets = state.accounts.filter((a) => !ACCOUNT_TYPES[a.type].liability);
  const debts = state.accounts.filter((a) => ACCOUNT_TYPES[a.type].liability);

  const section = ({ title, total, items, empty }) => (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{title}</h2>
        <span className="num text-sm font-bold text-slate-900 dark:text-white">{fmt.money(total)}</span>
      </div>
      {items.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((a) => {
            const T = ACCOUNT_TYPES[a.type];
            const mm = monthly[a.id] || { in: 0, out: 0 };
            return (
              <div key={a.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <T.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-slate-900 dark:text-white">{a.name}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{a.institution || T.label}</p>
                  </div>
                  <IconButton icon={Pencil} label={`Edit ${a.name}`} onClick={() => openModal('account', { initial: a })} />
                </div>
                <p className={cx('mt-4 text-2xl font-extrabold tracking-tight num', T.liability ? 'text-rose-600 dark:text-rose-400' : a.balance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white')}>
                  {T.liability ? fmt.money(Math.max(0, -a.balance)) : fmt.money(a.balance)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{T.liability ? (a.balance > 0 ? `In credit by ${fmt.money(a.balance)}` : 'Amount owed') : 'Available balance'}</p>
                <div className="mt-3 flex gap-4 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    In <span className="num font-semibold text-emerald-600 dark:text-emerald-400">{fmt.money(mm.in)}</span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Out <span className="num font-semibold text-slate-800 dark:text-slate-200">{fmt.money(mm.out)}</span>
                  </span>
                  <span className="text-slate-400 dark:text-slate-500">this month</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Button size="sm" icon={ArrowLeftRight} onClick={() => openModal('tx', { defaultType: 'transfer', accountId: T.liability ? undefined : a.id, toAccountId: T.liability ? a.id : undefined })}>
                    {T.liability ? 'Pay' : 'Transfer'}
                  </Button>
                  <Button size="sm" icon={Scale} onClick={() => openModal('reconcile', { id: a.id })}>
                    Reconcile
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => navigate('transactions', { accountId: a.id })}>
                    History
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">{empty}</p>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts"
        subtitle="Banks, wallets, cards and loans"
        actions={
          <>
            <Button icon={ArrowLeftRight} onClick={() => openModal('tx', { defaultType: 'transfer' })} disabled={state.accounts.length < 2}>
              Transfer
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => openModal('account')}>
              Add account
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <StatTile label="Cash & bank" value={fmt.money(totals.cash)} />
        <StatTile label="Owed" value={<span className="text-rose-600 dark:text-rose-400">{fmt.money(totals.liabilities)}</span>} />
        <StatTile label="Net cash" value={fmt.money(totals.cash - totals.liabilities)} />
      </div>
      {section({ title: 'Cash & bank', total: totals.cash, items: assets, empty: 'No bank accounts or wallets yet.' })}
      {section({ title: 'Credit cards & loans', total: -totals.liabilities, items: debts, empty: 'No credit cards or loans.' })}
    </div>
  );
}

/* ============================================================================
   15. Budgets & bills page
   ============================================================================ */

function BudgetInput({ category, value }) {
  const { dispatch } = useApp();
  const [v, setV] = useState(value ? String(value) : '');
  useEffect(() => setV(value ? String(value) : ''), [value]);
  const commit = () => {
    const n = parseNum(v);
    const amount = Number.isFinite(n) ? n : 0;
    if (amount !== (value || 0)) dispatch({ type: 'SET_BUDGET', category, amount });
  };
  return (
    <input
      id={`budget-${category}`}
      aria-label={`${category} monthly budget`}
      inputMode="decimal"
      value={v}
      placeholder="No limit"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={cx(inputCls, 'num w-28 py-1.5 text-right sm:w-32')}
    />
  );
}

function PlanPage() {
  const { state, fmt, openModal, dispatch, confirm } = useApp();
  const [month, setMonth] = useState(currentMonth());
  const flows = useMemo(() => monthlyFlows(state.transactions), [state.transactions]);
  const spent = (flows[month] || EMPTY_FLOW).byCat;
  const isCurrent = month === currentMonth();
  const budgeted = sum(Object.values(state.budgets));
  const spentBudgeted = sum(Object.keys(state.budgets), (c) => spent[c] || 0);
  const remaining = budgeted - spentBudgeted;
  const daysLeft = isCurrent ? daysInMonth(month) - new Date().getDate() + 1 : 0;
  const cats = [...new Set([...state.categories.expense, ...Object.keys(state.budgets), ...Object.keys(spent)])];

  return (
    <div className="space-y-6">
      <PageHeader title="Budgets & bills" subtitle="Monthly limits per category, plus the bills that repeat" />

      <div className="grid gap-4 lg:grid-cols-5 lg:gap-6">
        <Card
          className="lg:col-span-3"
          title="Monthly budgets"
          subtitle="Type a limit and press Enter. Leave empty for no limit."
          action={
            <div className="flex items-center gap-1">
              <IconButton icon={ChevronLeft} label="Previous month" onClick={() => setMonth(addMonths(month, -1))} />
              <span className="min-w-[92px] text-center text-sm font-bold text-slate-900 dark:text-white">{monthTick(month)}</span>
              <IconButton icon={ChevronRight} label="Next month" onClick={() => setMonth(addMonths(month, 1))} disabled={isCurrent} />
            </div>
          }
        >
          <div className="mb-5 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Budgeted</p>
              <p className="num font-bold text-slate-900 dark:text-white">{fmt.money(budgeted)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Spent</p>
              <p className="num font-bold text-slate-900 dark:text-white">{fmt.money(spentBudgeted)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{remaining >= 0 ? 'Left' : 'Over'}</p>
              <p className={cx('num font-bold', remaining >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>{fmt.money(Math.abs(remaining))}</p>
            </div>
            {isCurrent && remaining > 0 && daysLeft > 0 && (
              <p className="col-span-3 text-xs text-slate-500 dark:text-slate-400">
                About <span className="num font-semibold text-slate-800 dark:text-slate-200">{fmt.money(remaining / daysLeft)}</span> a day for the remaining {daysLeft} days.
              </p>
            )}
          </div>
          <ul className="space-y-4">
            {cats.map((c) => {
              const limit = state.budgets[c] || 0;
              const s = spent[c] || 0;
              const Icon = categoryIcon(c);
              return (
                <li key={c} className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{c}</span>
                      <span className="num shrink-0 text-xs text-slate-500 dark:text-slate-400">
                        {limit ? (
                          s > limit ? (
                            <span className="font-semibold text-rose-600 dark:text-rose-400">Over by {fmt.money(s - limit)}</span>
                          ) : (
                            <>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">{fmt.money(limit - s)}</span> left
                            </>
                          )
                        ) : (
                          <>{fmt.money(s)} spent</>
                        )}
                      </span>
                    </div>
                    {limit ? <Meter ratio={s / limit} /> : <div className="h-2 rounded-full border border-dashed border-slate-200 dark:border-slate-700" />}
                  </div>
                  <BudgetInput category={c} value={limit} />
                </li>
              );
            })}
          </ul>
        </Card>

        <Card
          className="lg:col-span-2"
          title="Recurring"
          subtitle="Salary, rent, bills and standing transfers"
          action={
            <Button size="sm" icon={Plus} onClick={() => openModal('recurring')} disabled={!state.accounts.length}>
              Add
            </Button>
          }
          bodyClass="px-3 pb-3"
        >
          {state.recurring.length ? (
            <ul className="space-y-1">
              {[...state.recurring]
                .sort((a, b) => a.dayOfMonth - b.dayOfMonth)
                .map((r) => {
                  const s = recurringStatus(r);
                  return (
                    <li key={r.id} className="rounded-xl px-2 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <div className="flex items-center gap-3">
                        <CategoryBadge category={r.type === 'transfer' ? 'Transfer' : r.category} type={r.type} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.name}</p>
                          <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="num">{fmt.money(r.amount)}</span>
                            <span>· day {r.dayOfMonth}</span>
                            <DueLabel s={s} />
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center">
                          {s.state !== 'posted' && (
                            <Button size="sm" onClick={() => openModal('tx', { fromRecurring: r })}>
                              {r.type === 'income' ? 'Received' : 'Paid'}
                            </Button>
                          )}
                          <IconButton icon={Pencil} label={`Edit ${r.name}`} onClick={() => openModal('recurring', { initial: r })} />
                        </div>
                      </div>
                      {s.state !== 'posted' && (
                        <div className="ml-11 mt-1 flex gap-3 text-xs">
                          <button type="button" className="font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200" onClick={() => dispatch({ type: 'SKIP_RECURRING', id: r.id })}>
                            Skip this month
                          </button>
                          <button
                            type="button"
                            className="font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400"
                            onClick={() =>
                              confirm({
                                title: `Delete “${r.name}”?`,
                                message: 'Past transactions stay. Only the reminder is removed.',
                                confirmLabel: 'Delete',
                                danger: true,
                                doneMessage: `${r.name} deleted`,
                                onConfirm: () => dispatch({ type: 'DELETE_RECURRING', id: r.id }),
                              })
                            }
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
            </ul>
          ) : (
            <EmptyState icon={Repeat} title="Nothing recurring yet" body="Add your salary, rent and bills. Hisaab reminds you when each is due." />
          )}
        </Card>
      </div>
    </div>
  );
}

/* ============================================================================
   16. Settings page
   ============================================================================ */

function SettingsRow({ title, body, children }) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold text-slate-900 dark:text-white">{title}</p>
        {body && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{body}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SettingsPage() {
  const { state, dispatch, openModal, confirm, saveInfo, notify } = useApp();
  const s = state.settings;
  const set = (patch) => dispatch({ type: 'UPDATE_SETTINGS', settings: patch });
  const [newCat, setNewCat] = useState('');
  const [catKind, setCatKind] = useState('expense');

  const addCategory = () => {
    const name = newCat.trim();
    if (!name) return;
    dispatch({ type: 'ADD_CATEGORY', kind: catKind, name });
    setNewCat('');
    notify(`Added “${name}” to ${catKind} categories`);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" subtitle="Preferences and your data" />

      <Card title="Preferences" bodyClass="divide-y divide-slate-100 py-0 dark:divide-slate-800">
        <SettingsRow title="Your name" body="Used in the greeting only.">
          <input id="set-name" className={cx(inputCls, 'sm:w-56')} value={s.name} onChange={(e) => set({ name: e.target.value })} placeholder="Optional" />
        </SettingsRow>
        <SettingsRow title="Currency" body="Changes the symbol only. Amounts are not converted.">
          <select id="set-currency" className={cx(inputCls, 'sm:w-56')} value={s.currency} onChange={(e) => set({ currency: e.target.value })}>
            {Object.entries(CURRENCIES).map(([code, c]) => (
              <option key={code} value={code}>
                {code} · {c.label}
              </option>
            ))}
          </select>
        </SettingsRow>
        <SettingsRow title="Number format" body="How large amounts are grouped and abbreviated.">
          <Segmented
            value={s.numberFormat}
            onChange={(v) => set({ numberFormat: v })}
            options={[
              { value: 'intl', label: '1,234,567 · 1.2M' },
              { value: 'lakh', label: '12,34,567 · 12 L' },
            ]}
            size="sm"
          />
        </SettingsRow>
        <SettingsRow title="Appearance">
          <Segmented
            value={s.theme}
            onChange={(v) => set({ theme: v })}
            options={[
              { value: 'system', label: 'System', icon: Monitor },
              { value: 'light', label: 'Light', icon: Sun },
              { value: 'dark', label: 'Dark', icon: Moon },
            ]}
            size="sm"
          />
        </SettingsRow>
        <SettingsRow title="Hide amounts" body="Masks every figure. Handy in public or when sharing your screen.">
          <Toggle id="set-hide" checked={s.hideAmounts} onChange={(v) => set({ hideAmounts: v })} label="Hide amounts" />
        </SettingsRow>
      </Card>

      <Card title="Categories" subtitle="Built-in categories plus your own">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Segmented
            value={catKind}
            onChange={setCatKind}
            options={[
              { value: 'expense', label: 'Expense' },
              { value: 'income', label: 'Income' },
            ]}
          />
          <input
            id="set-newcat"
            className={cx(inputCls, 'flex-1')}
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addCategory()}
            placeholder={catKind === 'expense' ? 'e.g. Pets, Car maintenance' : 'e.g. Rental income'}
          />
          <Button icon={Plus} onClick={addCategory} disabled={!newCat.trim()}>
            Add
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {state.categories[catKind].map((c) => {
            const builtIn = (catKind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).includes(c);
            const Icon = categoryIcon(c);
            return (
              <span key={c} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pl-2.5 pr-1.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <Icon className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                {c}
                {!builtIn ? (
                  <button
                    type="button"
                    aria-label={`Remove ${c}`}
                    className="ml-0.5 rounded-full p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                    onClick={() => dispatch({ type: 'REMOVE_CATEGORY', kind: catKind, name: c })}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <span className="w-1" />
                )}
              </span>
            );
          })}
        </div>
      </Card>

      <Card title="Your data" subtitle="Stored only in this browser, on this device" bodyClass="divide-y divide-slate-100 py-0 dark:divide-slate-800">
        <div className="flex items-start gap-3 py-4">
          <Database className={cx('mt-0.5 h-5 w-5 shrink-0', saveInfo.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600')} aria-hidden="true" />
          <div className="text-sm">
            {saveInfo.ok ? (
              <p className="text-slate-700 dark:text-slate-200">
                Saved automatically{saveInfo.at ? ` at ${saveInfo.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''} ·{' '}
                <span className="num">{(saveInfo.bytes / 1024).toFixed(1)} KB</span> · {state.transactions.length} transactions
              </p>
            ) : (
              <p className="font-semibold text-rose-600 dark:text-rose-400">{saveInfo.error} Changes last only until this tab closes. Export a backup to keep them.</p>
            )}
            <p className="mt-1 text-slate-500 dark:text-slate-400">Clearing browser data removes it. Export a backup now and then.</p>
          </div>
        </div>
        <SettingsRow title="Back up everything" body="A JSON file with all accounts, transactions, holdings, budgets and settings.">
          <Button
            icon={Download}
            onClick={() =>
              openModal('export', {
                title: 'Back up your data',
                subtitle: 'Keep this file somewhere safe. Import it on any device to restore.',
                filename: `hisaab-backup-${todayISO()}.json`,
                mime: 'application/json',
                content: JSON.stringify(state, null, 2),
              })
            }
          >
            Export backup
          </Button>
        </SettingsRow>
        <SettingsRow title="Restore from backup" body="Replaces what is here with the contents of a backup file.">
          <Button icon={Upload} onClick={() => openModal('import')}>
            Import backup
          </Button>
        </SettingsRow>
        <SettingsRow title="Sample data" body="Six months of example accounts, spending and holdings to explore.">
          <Button
            icon={Sparkles}
            onClick={() =>
              confirm({
                title: 'Replace your data with samples?',
                message: 'Everything currently stored is replaced by example data. Export a backup first if you want to keep it.',
                confirmLabel: 'Load sample data',
                danger: true,
                doneMessage: 'Sample data loaded',
                onConfirm: () => dispatch({ type: 'LOAD_SAMPLE' }),
              })
            }
          >
            Load samples
          </Button>
        </SettingsRow>
        <SettingsRow title="Erase everything" body="Deletes all accounts, transactions, holdings, budgets and bills. Settings are kept.">
          <Button
            variant="dangerGhost"
            icon={Trash2}
            onClick={() =>
              confirm({
                title: 'Erase all data?',
                message: 'This cannot be undone once you leave the page. Export a backup first if you might need it.',
                confirmLabel: 'Erase everything',
                danger: true,
                doneMessage: 'All data erased',
                  onConfirm: () => dispatch({ type: 'CLEAR_ALL' }),
              })
            }
          >
            Erase
          </Button>
        </SettingsRow>
      </Card>

      <Card title="Use it like an app">
        <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
          <p>Host this app on any static site (Vercel, Netlify or GitHub Pages), open it on your phone, then:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>iPhone (Safari):</strong> Share → Add to Home Screen
            </li>
            <li>
              <strong>Android (Chrome):</strong> ⋮ menu → Install app
            </li>
          </ul>
          <p className="text-slate-500 dark:text-slate-400">It then opens full-screen and works with no connection. Each device keeps its own data; use backup and restore to move it.</p>
        </div>
      </Card>
    </div>
  );
}

function Toggle({ id, checked, onChange, label }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-7 w-12 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900',
        checked ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
      )}
    >
      <span className={cx('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-6' : 'translate-x-1')} />
    </button>
  );
}

/* ============================================================================
   17. Forms & dialogs
   ============================================================================ */

function AmountInput({ id, value, onChange, autoFocus, large, prefix }) {
  const { fmt } = useApp();
  return (
    <div className="relative">
      <span className={cx('pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-semibold text-slate-400', large ? 'text-lg' : 'text-sm')}>{prefix ?? fmt.symbol}</span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))}
        placeholder="0"
        className={cx(inputCls, 'num', large ? 'py-3 pl-12 text-2xl font-extrabold' : 'pl-11')}
      />
    </div>
  );
}

function AccountSelect({ id, value, onChange, exclude, allowNone, noneLabel = 'None' }) {
  const { state, fmt } = useApp();
  return (
    <select id={id} className={inputCls} value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
      {allowNone && <option value="">{noneLabel}</option>}
      {state.accounts
        .filter((a) => a.id !== exclude)
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {fmt.money(a.balance)}
          </option>
        ))}
    </select>
  );
}

function TransactionForm({ initial, defaultType, fromRecurring, accountId: presetAccount, toAccountId: presetTo }) {
  const { state, dispatch, closeModal, notify, fmt, deleteTx } = useApp();
  const editing = !!initial?.id;
  const locked = editing && (initial.category === 'Investment' || initial.category === 'Adjustment');
  const seed = initial || (fromRecurring && { ...fromRecurring, note: fromRecurring.name, id: undefined }) || {};
  const firstAsset = state.accounts.find((a) => !ACCOUNT_TYPES[a.type].liability)?.id || state.accounts[0]?.id || '';

  const [type, setType] = useState(seed.type || defaultType || 'expense');
  const [amount, setAmount] = useState(seed.amount ? String(seed.amount) : '');
  const [date, setDate] = useState(initial?.date || todayISO());
  const [category, setCategory] = useState(seed.category || '');
  const [accountId, setAccountId] = useState(seed.accountId ?? presetAccount ?? firstAsset);
  const [toAccountId, setToAccountId] = useState(seed.toAccountId ?? presetTo ?? state.accounts.find((a) => a.id !== (presetAccount ?? firstAsset))?.id ?? '');
  const [note, setNote] = useState(seed.note || '');
  const [error, setError] = useState('');
  const [addAnother, setAddAnother] = useState(false);

  const cats = type === 'income' ? state.categories.income : state.categories.expense;
  useEffect(() => {
    if (type !== 'transfer' && !locked && !cats.includes(category)) setCategory(cats[0]);
  }, [type]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!state.accounts.length) {
    return (
      <Sheet title="Add an account first">
        <EmptyState icon={Landmark} title="Transactions need an account" body="Add a bank account, wallet or card, then log what moves in and out of it." action={<AddAccountButton />} />
      </Sheet>
    );
  }

  const amt = parseNum(amount);
  const acc = state.accounts.find((a) => a.id === accountId);
  const toAcc = state.accounts.find((a) => a.id === toAccountId);
  const effect = (a, delta) => {
    if (!a || !Number.isFinite(delta)) return null;
    let base = a.balance;
    if (editing) base = applyToAccounts([a], initial, -1)[0].balance;
    return base + delta;
  };
  const after = type === 'income' ? effect(acc, amt) : type === 'expense' || type === 'transfer' ? effect(acc, -amt) : null;
  const afterTo = type === 'transfer' ? effect(toAcc, amt) : null;

  const submit = (e) => {
    e.preventDefault();
    if (!(amt > 0)) return setError('Enter an amount greater than zero.');
    if (!locked && !accountId) return setError('Choose an account.');
    if (type === 'transfer' && !locked) {
      if (!toAccountId) return setError('Choose where the money goes.');
      if (toAccountId === accountId) return setError('Pick two different accounts.');
    }
    const tx = locked
      ? { id: initial.id, amount: amt, date, note: note.trim() }
      : {
          type,
          amount: amt,
          date,
          category: type === 'transfer' ? 'Transfer' : category || cats[0],
          accountId,
          toAccountId: type === 'transfer' ? toAccountId : null,
          note: note.trim(),
          ...(fromRecurring ? { recurringId: fromRecurring.id } : {}),
        };
    if (editing) {
      dispatch({ type: 'UPDATE_TX', tx: { ...tx, id: initial.id } });
      notify('Transaction updated');
    } else {
      dispatch({ type: 'ADD_TX', tx });
      notify(
        type === 'expense'
          ? `${fmt.money(amt)} deducted from ${acc?.name}`
          : type === 'income'
            ? `${fmt.money(amt)} added to ${acc?.name}`
            : `${fmt.money(amt)} moved to ${toAcc?.name}`
      );
    }
    if (addAnother && !editing) {
      setAmount('');
      setNote('');
      setError('');
      document.getElementById('tx-amount')?.focus();
    } else closeModal();
  };

  const title = editing ? 'Edit transaction' : fromRecurring ? `Record ${fromRecurring.name}` : 'New transaction';

  return (
    <Sheet
      title={title}
      subtitle={locked ? (initial.category === 'Investment' ? 'Linked to an investment trade' : 'Balance adjustment') : undefined}
      footer={
        <>
          {editing && (
            <Button
              variant="dangerGhost"
              icon={Trash2}
              className="mr-auto"
              onClick={() => {
                closeModal();
                deleteTx(initial);
              }}
            >
              Delete
            </Button>
          )}
          {!editing && !fromRecurring && (
            <label className="mr-auto flex cursor-pointer items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <input id="tx-another" type="checkbox" className="h-4 w-4 accent-amber-500" checked={addAnother} onChange={(e) => setAddAnother(e.target.checked)} />
              Add another
            </label>
          )}
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="tx-form" icon={Check}>
            {editing ? 'Save changes' : type === 'expense' ? 'Save expense' : type === 'income' ? 'Save income' : 'Save transfer'}
          </Button>
        </>
      }
    >
      <form id="tx-form" onSubmit={submit} className="space-y-4">
        {!locked && (
          <Segmented
            className="w-full"
            value={type}
            onChange={(t) => {
              setType(t);
              setError('');
            }}
            options={[
              { value: 'expense', label: 'Expense', icon: ArrowDownRight },
              { value: 'income', label: 'Income', icon: ArrowUpRight },
              { value: 'transfer', label: 'Transfer', icon: ArrowLeftRight },
            ]}
          />
        )}
        <div className="grid grid-cols-5 gap-3">
          <Field label="Amount" htmlFor="tx-amount" className="col-span-3">
            <AmountInput id="tx-amount" value={amount} onChange={setAmount} autoFocus large />
          </Field>
          <Field label="Date" htmlFor="tx-date" className="col-span-2">
            <input id="tx-date" type="date" required className={cx(inputCls, 'py-[13px]')} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>

        {!locked && type !== 'transfer' && (
          <Field label="Category">
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
              {cats.map((c) => {
                const Icon = categoryIcon(c);
                const on = category === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    aria-pressed={on}
                    className={cx(
                      'flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                      on
                        ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200'
                        : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:text-slate-300 dark:hover:border-slate-700'
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span className="w-full truncate text-center">{c}</span>
                  </button>
                );
              })}
            </div>
          </Field>
        )}

        {!locked && (
          <div className={cx('grid gap-3', type === 'transfer' && 'sm:grid-cols-2')}>
            <Field
              label={type === 'transfer' ? 'From' : type === 'income' ? 'Into account' : 'Paid from'}
              htmlFor="tx-account"
              hint={after !== null && Number.isFinite(after) ? `Balance after: ${fmt.money(after)}` : undefined}
            >
              <AccountSelect id="tx-account" value={accountId} onChange={setAccountId} />
            </Field>
            {type === 'transfer' && (
              <Field label="To" htmlFor="tx-to-account" hint={afterTo !== null && Number.isFinite(afterTo) ? `Balance after: ${fmt.money(afterTo)}` : undefined}>
                <AccountSelect id="tx-to-account" value={toAccountId} onChange={setToAccountId} exclude={accountId} />
              </Field>
            )}
          </div>
        )}

        <Field label="Note" htmlFor="tx-note">
          <input id="tx-note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder={type === 'expense' ? 'e.g. Imtiaz groceries' : type === 'income' ? 'e.g. September salary' : 'e.g. Card payment'} maxLength={120} />
        </Field>
        {error && (
          <p className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" role="alert">
            <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" /> {error}
          </p>
        )}
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Sheet>
  );
}

function AddAccountButton() {
  const { openModal } = useApp();
  return (
    <Button variant="primary" icon={Plus} onClick={() => openModal('account')}>
      Add account
    </Button>
  );
}

function AccountForm({ initial }) {
  const { state, dispatch, closeModal, notify, confirm, fmt } = useApp();
  const editing = !!initial;
  const [name, setName] = useState(initial?.name || '');
  const [type, setType] = useState(initial?.type || 'bank');
  const [institution, setInstitution] = useState(initial?.institution || '');
  const [balance, setBalance] = useState('');
  const [error, setError] = useState('');
  const liability = ACCOUNT_TYPES[type].liability;

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return setError('Give the account a name.');
    if (editing) {
      dispatch({ type: 'UPDATE_ACCOUNT', account: { id: initial.id, name: name.trim(), type, institution: institution.trim() } });
      notify('Account updated');
    } else {
      const n = parseNum(balance);
      const b = Number.isFinite(n) ? n : 0;
      dispatch({ type: 'ADD_ACCOUNT', account: { name: name.trim(), type, institution: institution.trim(), balance: liability ? -Math.abs(b) : b } });
      notify(`${name.trim()} added`);
    }
    closeModal();
  };

  const remove = () => {
    const n = state.transactions.filter((t) => t.accountId === initial.id || t.toAccountId === initial.id).length;
    confirm({
      title: `Delete ${initial.name}?`,
      message: n
        ? `This also deletes ${n} linked transaction${n === 1 ? '' : 's'}. Transfers are reversed on the other accounts involved.`
        : 'The account has no transactions.',
      confirmLabel: 'Delete account',
      danger: true,
            doneMessage: `${initial.name} deleted`,
      onConfirm: () => dispatch({ type: 'DELETE_ACCOUNT', id: initial.id }),
    });
  };

  return (
    <Sheet
      title={editing ? 'Edit account' : 'New account'}
      footer={
        <>
          {editing && (
            <Button variant="dangerGhost" icon={Trash2} className="mr-auto" onClick={remove}>
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="acc-form" icon={Check}>
            {editing ? 'Save' : 'Add account'}
          </Button>
        </>
      }
    >
      <form id="acc-form" onSubmit={submit} className="space-y-4">
        <Field label="Type">
          <div className="grid grid-cols-3 gap-1.5">
            {Object.entries(ACCOUNT_TYPES).map(([id, t]) => (
              <button
                key={id}
                type="button"
                aria-pressed={type === id}
                onClick={() => setType(id)}
                className={cx(
                  'flex flex-col items-center gap-1 rounded-xl border px-1 py-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                  type === id
                    ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200'
                    : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:text-slate-300'
                )}
              >
                <t.icon className="h-4 w-4" aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Name" htmlFor="acc-name">
          <input id="acc-name" autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={liability ? 'e.g. Meezan Visa' : 'e.g. HBL Current'} maxLength={60} />
        </Field>
        <Field label="Details (optional)" htmlFor="acc-inst">
          <input id="acc-inst" className={inputCls} value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="e.g. Salary account, last 4 digits 2231" maxLength={60} />
        </Field>
        {editing ? (
          <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            Current balance <span className="num font-bold text-slate-900 dark:text-white">{fmt.money(initial.balance)}</span>. To correct it, use{' '}
            <strong>Reconcile</strong> on the account card so the change is recorded.
          </p>
        ) : (
          <Field label={liability ? 'Amount owed today' : 'Current balance'} htmlFor="acc-balance" hint={liability ? 'Counted as a liability against your net worth.' : undefined}>
            <AmountInput id="acc-balance" value={balance} onChange={setBalance} />
          </Field>
        )}
        {error && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>}
      </form>
    </Sheet>
  );
}

function ReconcileForm({ id }) {
  const { state, dispatch, closeModal, notify, fmt } = useApp();
  const acc = state.accounts.find((a) => a.id === id);
  const liability = acc && ACCOUNT_TYPES[acc.type].liability;
  const shown = acc ? (liability ? -acc.balance : acc.balance) : 0;
  const [value, setValue] = useState(String(round2(shown)));
  const [date, setDate] = useState(todayISO());
  if (!acc) return null;
  const n = parseNum(value);
  const newBalance = Number.isFinite(n) ? (liability ? -n : n) : acc.balance;
  const diff = newBalance - acc.balance;
  const submit = (e) => {
    e.preventDefault();
    if (!Number.isFinite(n)) return;
    dispatch({ type: 'ADJUST_BALANCE', accountId: acc.id, newBalance, date });
    notify(diff ? `${acc.name} reconciled (${fmt.money(diff, { sign: true })})` : 'Balance already matches');
    closeModal();
  };
  return (
    <Sheet
      title={`Reconcile ${acc.name}`}
      subtitle="Enter the balance your bank or app shows right now."
      footer={
        <>
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="rec-form" icon={Check}>
            Set balance
          </Button>
        </>
      }
    >
      <form id="rec-form" onSubmit={submit} className="space-y-4">
        <Field label={liability ? 'Actual amount owed' : 'Actual balance'} htmlFor="rec-amount">
          <AmountInput id="rec-amount" value={value} onChange={setValue} autoFocus large />
        </Field>
        <Field label="As of" htmlFor="rec-date">
          <input id="rec-date" type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm dark:bg-slate-800/60">
          <div className="flex justify-between text-slate-600 dark:text-slate-300">
            <span>Hisaab shows</span>
            <span className="num font-semibold">{fmt.money(shown)}</span>
          </div>
          <div className="mt-1 flex justify-between text-slate-600 dark:text-slate-300">
            <span>Adjustment recorded</span>
            <span className={cx('num font-bold', diff === 0 ? 'text-slate-500' : diff > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
              {fmt.money(diff, { sign: true })}
            </span>
          </div>
        </div>
      </form>
    </Sheet>
  );
}

function InvestmentForm({ initial }) {
  const { state, dispatch, closeModal, notify, fmt, confirm } = useApp();
  const editing = !!initial;
  const [ticker, setTicker] = useState(initial?.ticker || '');
  const [name, setName] = useState(initial?.name || '');
  const [cls, setCls] = useState(initial?.assetClass || 'stocks');
  const [qty, setQty] = useState(initial ? String(initial.sharesOwned) : '');
  const [avg, setAvg] = useState(initial ? String(initial.averageCost) : '');
  const [price, setPrice] = useState(initial ? String(initial.currentPrice) : '');
  const [date, setDate] = useState(todayISO());
  const [funding, setFunding] = useState('');
  const [error, setError] = useState('');
  const unit = assetClass(cls).unit;

  const q = parseNum(qty);
  const a = parseNum(avg);
  const p = Number.isFinite(parseNum(price)) ? parseNum(price) : a;

  const submit = (e) => {
    e.preventDefault();
    if (!ticker.trim()) return setError('Enter a symbol or short name.');
    if (!(q >= 0) || !Number.isFinite(q)) return setError('Enter the quantity you own.');
    if (!(a >= 0) || !Number.isFinite(a)) return setError('Enter the average cost per unit.');
    if (!(p >= 0) || !Number.isFinite(p)) return setError('Enter the current price per unit.');
    const inv = { ticker: ticker.trim().toUpperCase(), name: name.trim(), assetClass: cls, sharesOwned: q, averageCost: a, currentPrice: p };
    if (editing) {
      dispatch({ type: 'UPDATE_INVESTMENT', inv: { ...inv, id: initial.id }, date });
      notify(`${inv.ticker} updated`);
    } else {
      dispatch({ type: 'ADD_INVESTMENT', inv, fundingAccountId: funding || null, date });
      notify(funding ? `${inv.ticker} added · ${fmt.money(q * a)} paid from account` : `${inv.ticker} added to portfolio`);
    }
    closeModal();
  };

  return (
    <Sheet
      title={editing ? `Edit ${initial.ticker}` : 'Add holding'}
      footer={
        <>
          {editing && (
            <Button
              variant="dangerGhost"
              icon={Trash2}
              className="mr-auto"
              onClick={() =>
                confirm({
                  title: `Remove ${initial.ticker}?`,
                  message: 'The holding and its price history are removed. Cash transactions from past trades stay in your accounts.',
                  confirmLabel: 'Remove holding',
                  danger: true,
                                    doneMessage: `${initial.ticker} removed`,
                  onConfirm: () => dispatch({ type: 'DELETE_INVESTMENT', id: initial.id }),
                })
              }
            >
              Remove
            </Button>
          )}
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="inv-form" icon={Check}>
            {editing ? 'Save' : 'Add holding'}
          </Button>
        </>
      }
    >
      <form id="inv-form" onSubmit={submit} className="space-y-4">
        <Field label="Asset class">
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {ASSET_CLASSES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={cls === c.id}
                onClick={() => setCls(c.id)}
                className={cx(
                  'flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                  cls === c.id
                    ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200'
                    : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:text-slate-300'
                )}
              >
                <c.icon className="h-4 w-4" aria-hidden="true" />
                <span className="truncate">{c.label}</span>
              </button>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-5 gap-3">
          <Field label="Symbol" htmlFor="inv-ticker" className="col-span-2">
            <input id="inv-ticker" autoFocus className={cx(inputCls, 'font-mono uppercase')} value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder={cls === 'realestate' ? 'PLOT-1' : 'ENGRO'} maxLength={16} />
          </Field>
          <Field label="Name" htmlFor="inv-name" className="col-span-3">
            <input id="inv-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={cls === 'realestate' ? 'DHA 10 Marla plot' : 'Engro Corporation'} maxLength={60} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label={`Quantity (${unit})`} htmlFor="inv-qty">
            <input id="inv-qty" inputMode="decimal" className={cx(inputCls, 'num')} value={qty} onChange={(e) => setQty(e.target.value)} placeholder={cls === 'realestate' ? '1' : '100'} />
          </Field>
          <Field label="Avg cost / unit" htmlFor="inv-avg">
            <AmountInput id="inv-avg" value={avg} onChange={setAvg} />
          </Field>
          <Field label="Current price" htmlFor="inv-price" className="col-span-2 sm:col-span-1">
            <AmountInput id="inv-price" value={price} onChange={setPrice} />
          </Field>
        </div>
        {!editing && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Purchase date" htmlFor="inv-date">
              <input id="inv-date" type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Paid from" htmlFor="inv-funding" hint="Pick an account to deduct the cost, or leave it for holdings you already own.">
              <AccountSelect id="inv-funding" value={funding} onChange={(v) => setFunding(v || '')} allowNone noneLabel="Already owned (no cash movement)" />
            </Field>
          </div>
        )}
        {Number.isFinite(q) && Number.isFinite(a) && q > 0 && (
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Invested</p>
              <p className="num font-bold text-slate-900 dark:text-white">{fmt.money(q * a)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Worth now</p>
              <p className="num font-bold text-slate-900 dark:text-white">{fmt.money(q * p)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Gain</p>
              <PnL value={q * p - q * a} fmt={fmt} className="text-sm" />
            </div>
          </div>
        )}
        {error && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>}
      </form>
    </Sheet>
  );
}

function TradeForm({ id, side: initialSide = 'buy' }) {
  const { state, dispatch, closeModal, notify, fmt } = useApp();
  const inv = state.investments.find((i) => i.id === id);
  const [side, setSide] = useState(initialSide);
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState(inv ? String(inv.currentPrice) : '');
  const [date, setDate] = useState(todayISO());
  const [account, setAccount] = useState(state.accounts.find((a) => !ACCOUNT_TYPES[a.type].liability)?.id || '');
  const [error, setError] = useState('');
  if (!inv) return null;
  const q = parseNum(qty);
  const p = parseNum(price);
  const total = Number.isFinite(q * p) ? q * p : 0;
  const realized = side === 'sell' && Number.isFinite(q) ? (p - inv.averageCost) * Math.min(q, inv.sharesOwned) : 0;
  const newAvg = side === 'buy' && q > 0 ? (inv.sharesOwned * inv.averageCost + q * p) / (inv.sharesOwned + q) : inv.averageCost;

  const submit = (e) => {
    e.preventDefault();
    if (!(q > 0)) return setError('Enter a quantity greater than zero.');
    if (!(p >= 0) || !Number.isFinite(p)) return setError('Enter the price per unit.');
    if (side === 'sell' && q > inv.sharesOwned + 1e-9) return setError(`You only hold ${fmt.plain(inv.sharesOwned)}.`);
    dispatch({ type: 'TRADE', id, side, qty: q, price: p, date, accountId: account || null });
    notify(`${side === 'buy' ? 'Bought' : 'Sold'} ${fmt.plain(q)} ${inv.ticker} for ${fmt.money(total)}`);
    closeModal();
  };

  return (
    <Sheet
      title={`${side === 'buy' ? 'Buy' : 'Sell'} ${inv.ticker}`}
      subtitle={`You hold ${fmt.qty(inv.sharesOwned)} at an average of ${fmt.money(inv.averageCost)}`}
      footer={
        <>
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="trade-form" icon={Check}>
            {side === 'buy' ? 'Record purchase' : 'Record sale'}
          </Button>
        </>
      }
    >
      <form id="trade-form" onSubmit={submit} className="space-y-4">
        <Segmented
          className="w-full"
          value={side}
          onChange={setSide}
          options={[
            { value: 'buy', label: 'Buy', icon: Plus },
            { value: 'sell', label: 'Sell', icon: Minus },
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantity" htmlFor="trade-qty">
            <input id="trade-qty" autoFocus inputMode="decimal" className={cx(inputCls, 'num')} value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
            {side === 'sell' && (
              <button type="button" className="mt-1.5 text-xs font-semibold text-amber-700 hover:underline dark:text-amber-400" onClick={() => setQty(String(inv.sharesOwned))}>
                Sell all ({fmt.plain(inv.sharesOwned)})
              </button>
            )}
          </Field>
          <Field label="Price / unit" htmlFor="trade-price">
            <AmountInput id="trade-price" value={price} onChange={setPrice} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date" htmlFor="trade-date">
            <input id="trade-date" type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={side === 'buy' ? 'Paid from' : 'Proceeds to'} htmlFor="trade-acc">
            <AccountSelect id="trade-acc" value={account} onChange={(v) => setAccount(v || '')} allowNone noneLabel="Don’t record cash movement" />
          </Field>
        </div>
        <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Total</span>
            <span className="num font-bold text-slate-900 dark:text-white">{fmt.money(total)}</span>
          </div>
          {side === 'buy' ? (
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">New average cost</span>
              <span className="num font-semibold text-slate-900 dark:text-white">{fmt.money(newAvg)}</span>
            </div>
          ) : (
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Realised gain</span>
              <PnL value={realized} fmt={fmt} />
            </div>
          )}
        </div>
        {error && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>}
      </form>
    </Sheet>
  );
}

function PriceForm({ id }) {
  const { state, dispatch, closeModal, notify, fmt } = useApp();
  const inv = state.investments.find((i) => i.id === id);
  const [price, setPrice] = useState(inv ? String(inv.currentPrice) : '');
  const [date, setDate] = useState(todayISO());
  if (!inv) return null;
  const p = parseNum(price);
  const change = inv.currentPrice && Number.isFinite(p) ? ((p - inv.currentPrice) / inv.currentPrice) * 100 : 0;
  const valueDelta = Number.isFinite(p) ? (p - inv.currentPrice) * inv.sharesOwned : 0;
  const submit = (e) => {
    e.preventDefault();
    if (!(p >= 0) || !Number.isFinite(p)) return;
    dispatch({ type: 'UPDATE_PRICES', updates: [{ id, price: p }], date });
    notify(`${inv.ticker} now valued at ${fmt.money(p * inv.sharesOwned)}`);
    closeModal();
  };
  return (
    <Sheet
      title={`Update ${inv.ticker}`}
      subtitle={`Last price ${fmt.money(inv.currentPrice)} on ${formatDate(inv.lastUpdated)}`}
      footer={
        <>
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="price-form" icon={Check}>
            Save price
          </Button>
        </>
      }
    >
      <form id="price-form" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-5 gap-3">
          <Field label={inv.assetClass === 'realestate' ? 'Current market value' : 'Current price / unit'} htmlFor="price-val" className="col-span-3">
            <AmountInput id="price-val" value={price} onChange={setPrice} autoFocus large />
          </Field>
          <Field label="As of" htmlFor="price-date" className="col-span-2">
            <input id="price-date" type="date" className={cx(inputCls, 'py-[13px]')} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-sm dark:bg-slate-800/60">
          <span className="text-slate-500 dark:text-slate-400">Change</span>
          <span>
            <PnL value={valueDelta} fmt={fmt} /> <span className="num text-xs text-slate-500">({fmt.pct(change)})</span>
          </span>
        </div>
      </form>
    </Sheet>
  );
}

function BulkPriceForm({ onlyStale }) {
  const { state, dispatch, closeModal, notify, fmt, dark } = useApp();
  const today = todayISO();
  const list = state.investments.filter((i) => !onlyStale || !i.lastUpdated || daysBetween(i.lastUpdated, today) > STALE_PRICE_DAYS);
  const [prices, setPrices] = useState(() => Object.fromEntries(list.map((i) => [i.id, String(i.currentPrice)])));
  const [date, setDate] = useState(today);
  const [confirmAll, setConfirmAll] = useState(false);

  const changes = list
    .map((i) => ({ i, p: parseNum(prices[i.id]) }))
    .filter(({ i, p }) => Number.isFinite(p) && p >= 0 && (p !== i.currentPrice || confirmAll));
  const delta = sum(changes, ({ i, p }) => (p - i.currentPrice) * i.sharesOwned);

  const submit = (e) => {
    e.preventDefault();
    if (!changes.length) return closeModal();
    dispatch({ type: 'UPDATE_PRICES', updates: changes.map(({ i, p }) => ({ id: i.id, price: p })), date });
    notify(`${changes.length} price${changes.length === 1 ? '' : 's'} updated · net worth ${fmt.money(delta, { sign: true })}`);
    closeModal();
  };

  return (
    <Sheet
      wide
      title="Update market prices"
      subtitle="Type today’s price for anything that moved. Unchanged rows are left alone."
      footer={
        <>
          <span className="mr-auto text-sm text-slate-500 dark:text-slate-400">
            {changes.length} change{changes.length === 1 ? '' : 's'} · <PnL value={delta} fmt={fmt} />
          </span>
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="bulk-form" icon={Check} disabled={!changes.length}>
            Save prices
          </Button>
        </>
      }
    >
      <form id="bulk-form" onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Prices as of" htmlFor="bulk-date">
            <input id="bulk-date" type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <label className="flex cursor-pointer items-center gap-2 pb-2.5 text-sm text-slate-600 dark:text-slate-300">
            <input id="bulk-confirm" type="checkbox" className="h-4 w-4 accent-amber-500" checked={confirmAll} onChange={(e) => setConfirmAll(e.target.checked)} />
            Also mark unchanged prices as checked on this date
          </label>
        </div>
        {list.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((i) => {
              const p = parseNum(prices[i.id]);
              const changed = Number.isFinite(p) && p !== i.currentPrice;
              const pct = changed && i.currentPrice ? ((p - i.currentPrice) / i.currentPrice) * 100 : 0;
              const age = i.lastUpdated ? daysBetween(i.lastUpdated, today) : 999;
              return (
                <li key={i.id} className="flex items-center gap-3 py-2.5">
                  <AssetSwatch cls={i.assetClass} dark={dark} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2">
                      <span className="font-mono text-[13px] font-semibold text-slate-900 dark:text-white">{i.ticker}</span>
                      {age > STALE_PRICE_DAYS && <Pill tone="amber">{age}d old</Pill>}
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {i.name || assetClass(i.assetClass).label} · was {fmt.money(i.currentPrice)}
                    </p>
                  </div>
                  {changed && <span className={cx('num hidden text-xs font-bold sm:inline', pct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>{fmt.pct(pct)}</span>}
                  <div className="w-36 sm:w-44">
                    <AmountInput id={`bulk-${i.id}`} value={prices[i.id]} onChange={(v) => setPrices((s) => ({ ...s, [i.id]: v }))} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={CircleCheck} title="All prices are fresh" />
        )}
      </form>
    </Sheet>
  );
}

function HoldingDetail({ id }) {
  const { state, fmt, openModal } = useApp();
  const inv = state.investments.find((i) => i.id === id);
  if (!inv) return null;
  const st = holdingStats(inv);
  const c = assetClass(inv.assetClass);
  const history = inv.priceHistory || [];
  return (
    <Sheet
      wide
      title={`${inv.ticker}`}
      subtitle={`${inv.name || c.label} · ${c.label}`}
      footer={
        <>
          <Button variant="ghost" icon={Pencil} className="mr-auto" onClick={() => openModal('investment', { initial: inv })}>
            Edit
          </Button>
          <Button icon={Minus} onClick={() => openModal('trade', { id, side: 'sell' })} disabled={inv.sharesOwned <= 0}>
            Sell
          </Button>
          <Button icon={Plus} onClick={() => openModal('trade', { id, side: 'buy' })}>
            Buy
          </Button>
          <Button variant="primary" icon={RefreshCw} onClick={() => openModal('price', { id })}>
            Update price
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Market value</p>
          <p className="num text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">{fmt.money(st.value)}</p>
        </div>
        <div className="text-right">
          <PnL value={st.pnl} fmt={fmt} className="text-lg" />
          <p className="text-xs text-slate-500 dark:text-slate-400">{fmt.pct(st.pct)} on cost</p>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          ['Quantity', `${fmt.qty(inv.sharesOwned)} ${c.unit}`],
          ['Average cost', fmt.money(inv.averageCost)],
          ['Current price', fmt.money(inv.currentPrice)],
          ['Invested', fmt.money(st.cost)],
          ['Realised gain', <PnL key="r" value={inv.realizedPnl || 0} fmt={fmt} />],
          ['Price updated', formatDate(inv.lastUpdated)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{k}</dt>
            <dd className="num mt-0.5 text-sm font-bold text-slate-900 dark:text-white">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5">
        <p className="mb-2 text-sm font-bold text-slate-900 dark:text-white">Price history</p>
        {history.length > 1 ? (
          <PriceChart history={history} />
        ) : (
          <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">Update the price over time to build a history.</p>
        )}
      </div>
    </Sheet>
  );
}

function RecurringForm({ initial }) {
  const { state, dispatch, closeModal, notify } = useApp();
  const firstAsset = state.accounts.find((a) => !ACCOUNT_TYPES[a.type].liability)?.id || state.accounts[0]?.id || '';
  const [name, setName] = useState(initial?.name || '');
  const [type, setType] = useState(initial?.type || 'expense');
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [category, setCategory] = useState(initial?.category || 'Utilities');
  const [accountId, setAccountId] = useState(initial?.accountId || firstAsset);
  const [toAccountId, setToAccountId] = useState(initial?.toAccountId || state.accounts.find((a) => a.id !== firstAsset)?.id || '');
  const [day, setDay] = useState(String(initial?.dayOfMonth || 1));
  const [error, setError] = useState('');
  const cats = type === 'income' ? state.categories.income : state.categories.expense;
  useEffect(() => {
    if (type !== 'transfer' && !cats.includes(category)) setCategory(cats[0]);
  }, [type]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e) => {
    e.preventDefault();
    const amt = parseNum(amount);
    const d = parseInt(day, 10);
    if (!name.trim()) return setError('Give it a name, like “House rent”.');
    if (!(amt > 0)) return setError('Enter the usual amount.');
    if (!(d >= 1 && d <= 31)) return setError('Day must be between 1 and 31.');
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) return setError('Pick two different accounts.');
    dispatch({
      type: 'SAVE_RECURRING',
      rule: {
        ...(initial ? { id: initial.id } : {}),
        name: name.trim(),
        type,
        amount: amt,
        category: type === 'transfer' ? 'Transfer' : category,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId : null,
        dayOfMonth: d,
      },
    });
    notify(initial ? 'Recurring item updated' : `${name.trim()} added. You’ll be reminded on day ${d}.`);
    closeModal();
  };

  return (
    <Sheet
      title={initial ? 'Edit recurring item' : 'New recurring item'}
      subtitle="A reminder that appears each month. You confirm the amount before it is recorded."
      footer={
        <>
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="rec-rule" icon={Check}>
            Save
          </Button>
        </>
      }
    >
      <form id="rec-rule" onSubmit={submit} className="space-y-4">
        <Segmented
          className="w-full"
          value={type}
          onChange={setType}
          options={[
            { value: 'expense', label: 'Bill' },
            { value: 'income', label: 'Income' },
            { value: 'transfer', label: 'Transfer' },
          ]}
        />
        <Field label="Name" htmlFor="rr-name">
          <input id="rr-name" autoFocus className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. K-Electric bill" maxLength={60} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Usual amount" htmlFor="rr-amount">
            <AmountInput id="rr-amount" value={amount} onChange={setAmount} />
          </Field>
          <Field label="Day of month" htmlFor="rr-day">
            <input id="rr-day" type="number" min="1" max="31" className={cx(inputCls, 'num')} value={day} onChange={(e) => setDay(e.target.value)} />
          </Field>
        </div>
        {type !== 'transfer' && (
          <Field label="Category" htmlFor="rr-cat">
            <select id="rr-cat" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              {cats.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        )}
        <div className={cx('grid gap-3', type === 'transfer' && 'sm:grid-cols-2')}>
          <Field label={type === 'income' ? 'Into' : 'From'} htmlFor="rr-acc">
            <AccountSelect id="rr-acc" value={accountId} onChange={setAccountId} />
          </Field>
          {type === 'transfer' && (
            <Field label="To" htmlFor="rr-to">
              <AccountSelect id="rr-to" value={toAccountId} onChange={setToAccountId} exclude={accountId} />
            </Field>
          )}
        </div>
        {error && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>}
      </form>
    </Sheet>
  );
}

function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger, onConfirm, doneMessage = 'Done' }) {
  const { closeModal, state, notify } = useApp();
  return (
    <Sheet
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            autoFocus
            onClick={() => {
              const prev = state;
              onConfirm();
              closeModal();
              notify(doneMessage, danger ? prev : undefined);
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
    </Sheet>
  );
}

function ExportDialog({ title, subtitle, filename, mime, content }) {
  const { closeModal } = useApp();
  const [status, setStatus] = useState('');
  const ref = useRef(null);
  const download = () => {
    try {
      const url = URL.createObjectURL(new Blob([content], { type: mime }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setStatus('Download started. If nothing appears, this preview blocks downloads: use Copy instead.');
    } catch {
      setStatus('Downloads are blocked here. Use Copy instead.');
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setStatus('Copied to clipboard. Paste it into a file or a note.');
    } catch {
      ref.current?.select();
      setStatus('Text selected. Press Ctrl+C (or ⌘C) to copy.');
    }
  };
  return (
    <Sheet
      wide
      title={title}
      subtitle={subtitle}
      footer={
        <>
          <Button variant="ghost" onClick={closeModal}>
            Close
          </Button>
          <Button icon={Copy} onClick={copy}>
            Copy
          </Button>
          <Button variant="primary" icon={Download} onClick={download}>
            Download {filename.split('.').pop().toUpperCase()}
          </Button>
        </>
      }
    >
      <textarea
        id="export-text"
        ref={ref}
        readOnly
        value={content}
        className={cx(inputCls, 'h-64 resize-none font-mono text-[11px] leading-relaxed')}
        onFocus={(e) => e.currentTarget.select()}
      />
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        {filename} · {(content.length / 1024).toFixed(1)} KB
      </p>
      {status && <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200" role="status">{status}</p>}
    </Sheet>
  );
}

function ImportDialog() {
  const { state, dispatch, closeModal, notify } = useApp();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState(null);

  const parse = (raw) => {
    setText(raw);
    setParsed(null);
    setError('');
    if (!raw.trim()) return;
    try {
      setParsed(normalize(JSON.parse(raw)));
    } catch (e) {
      setError(e instanceof SyntaxError ? 'That is not valid JSON. Paste the full contents of a Hisaab backup file.' : e.message);
    }
  };
  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => parse(String(r.result || ''));
    r.onerror = () => setError('Could not read that file.');
    r.readAsText(f);
  };
  const apply = () => {
    const prev = state;
    dispatch({ type: 'IMPORT', state: parsed });
    notify('Backup restored', prev);
    closeModal();
  };

  return (
    <Sheet
      title="Restore from backup"
      subtitle="Choose a .json backup file, or paste its contents."
      footer={
        <>
          <Button variant="ghost" onClick={closeModal}>
            Cancel
          </Button>
          <Button variant="primary" icon={Upload} disabled={!parsed} onClick={apply}>
            Replace my data
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 px-4 py-6 text-center transition-colors hover:border-amber-500 dark:border-slate-700">
          <Upload className="h-6 w-6 text-slate-400" aria-hidden="true" />
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Choose backup file</span>
          <input id="import-file" type="file" accept=".json,application/json" className="sr-only" onChange={onFile} />
        </label>
        <textarea id="import-text" className={cx(inputCls, 'h-32 font-mono text-[11px]')} placeholder="…or paste backup JSON here" value={text} onChange={(e) => parse(e.target.value)} />
        {error && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>}
        {parsed && (
          <p className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            Looks good: {parsed.accounts.length} accounts, {parsed.transactions.length} transactions, {parsed.investments.length} holdings. Restoring replaces everything currently here.
          </p>
        )}
      </div>
    </Sheet>
  );
}

function MoreSheet() {
  const { navigate, closeModal, page } = useApp();
  const items = NAV.filter((n) => ['accounts', 'plan', 'settings'].includes(n.id));
  return (
    <Sheet title="More">
      <ul className="space-y-1">
        {items.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => {
                closeModal();
                navigate(n.id);
              }}
              className={cx(
                'flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold transition-colors',
                page === n.id ? 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200' : 'text-slate-800 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800'
              )}
            >
              <n.icon className="h-5 w-5" aria-hidden="true" />
              <span className="flex-1">{n.label}</span>
              <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

const MODALS = {
  tx: TransactionForm,
  account: AccountForm,
  reconcile: ReconcileForm,
  investment: InvestmentForm,
  trade: TradeForm,
  price: PriceForm,
  bulkPrice: BulkPriceForm,
  holding: HoldingDetail,
  recurring: RecurringForm,
  confirm: ConfirmDialog,
  export: ExportDialog,
  import: ImportDialog,
  more: MoreSheet,
};

/* ============================================================================
   18. Shell: sidebar, header, bottom nav, toast
   ============================================================================ */

function Logo({ className }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-slate-900 dark:fill-amber-500" />
      <path d="M8 22h16" className="stroke-slate-600 dark:stroke-amber-700" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M8.5 19.5l5-4.5 3.5 3 6.5-7.5" fill="none" className="stroke-amber-400 dark:stroke-slate-950" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Sidebar() {
  const { page, navigate, state, dispatch, saveInfo } = useApp();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950 lg:flex">
      <div className="flex items-center gap-2.5 px-6 pb-6 pt-6">
        <Logo className="h-8 w-8" />
        <div>
          <p className="text-lg font-extrabold leading-none tracking-tight text-slate-900 dark:text-white">Hisaab</p>
          <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Personal ledger</p>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 px-3" aria-label="Main">
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => navigate(n.id)}
            aria-current={page === n.id ? 'page' : undefined}
            className={cx(
              'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
              page === n.id
                ? 'bg-slate-900 text-white dark:bg-slate-800'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-white'
            )}
          >
            <n.icon className={cx('h-[18px] w-[18px]', page === n.id && 'text-amber-400')} aria-hidden="true" />
            {n.label}
          </button>
        ))}
      </nav>
      <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-800">
        <button
          type="button"
          onClick={() => dispatch({ type: 'UPDATE_SETTINGS', settings: { hideAmounts: !state.settings.hideAmounts } })}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-white"
        >
          {state.settings.hideAmounts ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          {state.settings.hideAmounts ? 'Amounts hidden' : 'Hide amounts'}
        </button>
        <p className={cx('flex items-center gap-2 px-2 text-xs', saveInfo.ok ? 'text-slate-500 dark:text-slate-400' : 'font-semibold text-rose-600')}>
          <span className={cx('h-2 w-2 rounded-full', saveInfo.ok ? 'bg-emerald-500' : 'bg-rose-500')} aria-hidden="true" />
          {saveInfo.ok ? 'Saved on this device' : 'Not saving: storage blocked'}
        </p>
      </div>
    </aside>
  );
}

function greeting(name) {
  const h = new Date().getHours();
  const g = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return name ? `${g}, ${name}` : g;
}

function TopBar() {
  const { page, state, dispatch, totals, fmt, openModal } = useApp();
  const current = NAV.find((n) => n.id === page);
  const cycleTheme = () => {
    const order = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(state.settings.theme) + 1) % order.length];
    dispatch({ type: 'UPDATE_SETTINGS', settings: { theme: next } });
  };
  const ThemeIcon = state.settings.theme === 'dark' ? Moon : state.settings.theme === 'light' ? Sun : Monitor;
  return (
    <header
      className="sticky z-20 border-b border-slate-200/80 bg-slate-50/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85"
      style={{ top: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:h-16 lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Logo className="h-7 w-7 shrink-0 lg:hidden" />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-extrabold tracking-tight text-slate-900 dark:text-white lg:text-base">
              {page === 'dashboard' ? greeting(state.settings.name) : current?.label}
            </p>
            <p className="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
              {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          </div>
        </div>
        <dl className="hidden items-center gap-5 xl:flex">
          {[
            ['Net worth', totals.netWorth, 'text-slate-900 dark:text-white'],
            ['Cash', totals.cash, 'text-slate-700 dark:text-slate-200'],
            ['Invested', totals.investments, 'text-slate-700 dark:text-slate-200'],
            ['Owed', -totals.liabilities, 'text-rose-600 dark:text-rose-400'],
          ].map(([k, v, c]) => (
            <div key={k} className="text-right">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k}</dt>
              <dd className={cx('num text-sm font-extrabold', c)}>{fmt.compact(v)}</dd>
            </div>
          ))}
        </dl>
        <div className="flex items-center gap-1">
          <IconButton
            icon={state.settings.hideAmounts ? EyeOff : Eye}
            label={state.settings.hideAmounts ? 'Show amounts' : 'Hide amounts'}
            active={state.settings.hideAmounts}
            onClick={() => dispatch({ type: 'UPDATE_SETTINGS', settings: { hideAmounts: !state.settings.hideAmounts } })}
          />
          <IconButton icon={ThemeIcon} label={`Theme: ${state.settings.theme}. Click to change.`} onClick={cycleTheme} />
          <Button variant="primary" icon={Plus} className="ml-2 hidden lg:inline-flex" onClick={() => openModal('tx', { defaultType: 'expense' })}>
            Add transaction
          </Button>
        </div>
      </div>
    </header>
  );
}

function NavItem({ label, icon: Icon, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex flex-1 flex-col items-center gap-1 py-2 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500',
        active ? 'text-slate-900 dark:text-white' : 'text-slate-400 dark:text-slate-500'
      )}
    >
      <span className={cx('flex h-7 w-12 items-center justify-center rounded-full transition-colors', active && 'bg-amber-100 dark:bg-amber-500/15')}>
        <Icon className={cx('h-5 w-5', active && 'text-amber-700 dark:text-amber-400')} aria-hidden="true" />
      </span>
      {label}
    </button>
  );
}

function BottomNav() {
  const { page, navigate, openModal } = useApp();
  const moreActive = ['accounts', 'plan', 'settings'].includes(page);
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95 lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      aria-label="Main"
    >
      <div className="mx-auto flex max-w-lg items-end px-2">
        <NavItem label="Home" icon={LayoutDashboard} active={page === 'dashboard'} onClick={() => navigate('dashboard')} />
        <NavItem label="Activity" icon={ReceiptText} active={page === 'transactions'} onClick={() => navigate('transactions')} />
        <div className="flex flex-1 justify-center">
          <button
            type="button"
            onClick={() => openModal('tx', { defaultType: 'expense' })}
            aria-label="Add transaction"
            className="-mt-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500 text-slate-950 shadow-lg shadow-amber-900/20 ring-4 ring-slate-50 transition-transform active:scale-95 dark:ring-slate-950"
          >
            <Plus className="h-7 w-7" strokeWidth={2.5} aria-hidden="true" />
          </button>
        </div>
        <NavItem label="Invest" icon={CandlestickChart} active={page === 'investments'} onClick={() => navigate('investments')} />
        <NavItem label="More" icon={Ellipsis} active={moreActive} onClick={() => openModal('more')} />
      </div>
    </nav>
  );
}

function Toast({ toast, onUndo, onClose }) {
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 lg:bottom-6" role="status" aria-live="polite">
      <div className="anim-sheet pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-slate-900 py-2.5 pl-4 pr-2 text-sm font-medium text-white shadow-xl dark:bg-white dark:text-slate-900">
        <CircleCheck className="h-4 w-4 shrink-0 text-emerald-400 dark:text-emerald-600" aria-hidden="true" />
        <span className="flex-1">{toast.message}</span>
        {toast.undo && (
          <button type="button" onClick={onUndo} className="flex items-center gap-1 rounded-lg px-2 py-1 font-bold text-amber-400 hover:bg-white/10 dark:text-amber-600 dark:hover:bg-slate-100">
            <Undo2 className="h-4 w-4" aria-hidden="true" /> Undo
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Dismiss" className="rounded-lg p-1 text-slate-400 hover:bg-white/10 dark:hover:bg-slate-100">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
   19. App
   ============================================================================ */

const pageFromHash = () => {
  try {
    const h = window.location.hash.slice(1);
    return NAV.some((n) => n.id === h) ? h : 'dashboard';
  } catch {
    return 'dashboard';
  }
};

export default function App() {
  const [state, dispatch, saveInfo] = useStore();
  const dark = useDarkMode(state.settings.theme);
  const [page, setPage] = useState(pageFromHash);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const [txPreset, setTxPreset] = useState(null);
  const toastTimer = useRef(null);

  const fmt = useMemo(() => makeFormatter(state.settings), [state.settings]);
  const colors = useMemo(() => chartColors(dark), [dark]);
  const totals = useMemo(() => computeTotals(state), [state]);

  useEffect(() => {
    const h = () => setPage(pageFromHash());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);

  const navigate = useCallback((p, preset) => {
    setTxPreset(preset ? { ...preset, key: Date.now() } : null);
    setPage(p);
    try {
      window.history.replaceState(null, '', `#${p}`);
    } catch {
      /* sandboxed frames may refuse history access */
    }
    window.scrollTo({ top: 0 });
  }, []);

  const openModal = useCallback((kind, props = {}) => setModal({ kind, props, key: Date.now() }), []);
  const closeModal = useCallback(() => setModal(null), []);
  const notify = useCallback((message, undoState) => {
    clearTimeout(toastTimer.current);
    setToast({ message, undo: undoState || null });
    toastTimer.current = setTimeout(() => setToast(null), undoState ? 7000 : 3500);
  }, []);
  const confirm = useCallback((opts) => openModal('confirm', opts), [openModal]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const deleteTx = useCallback(
    (tx) => {
      const prev = stateRef.current;
      dispatch({ type: 'DELETE_TX', id: tx.id });
      notify(`Deleted “${tx.note || tx.category}”. Balance restored.`, prev);
    },
    [dispatch, notify]
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }, [dark]);

  const ctx = {
    state,
    dispatch,
    fmt,
    dark,
    colors,
    totals,
    page,
    navigate,
    openModal,
    closeModal,
    notify,
    confirm,
    deleteTx,
    saveInfo,
  };

  const ModalComp = modal ? MODALS[modal.kind] : null;

  let content;
  if (page === 'transactions') content = <TransactionsPage key={txPreset?.key || 'tx'} preset={txPreset} />;
  else if (page === 'investments') content = <InvestmentsPage />;
  else if (page === 'accounts') content = <AccountsPage />;
  else if (page === 'plan') content = <PlanPage />;
  else if (page === 'settings') content = <SettingsPage />;
  else content = <Dashboard />;

  return (
    <AppCtx.Provider value={ctx}>
      <div className={cx(dark && 'dark')}>
        <div className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
          <Sidebar />
          <div className="lg:pl-64">
            <TopBar />
            <main className="mx-auto max-w-7xl px-4 pb-32 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">{content}</main>
          </div>
          <BottomNav />
          {ModalComp && <ModalComp key={modal.key} {...modal.props} />}
          <Toast
            toast={toast}
            onClose={() => setToast(null)}
            onUndo={() => {
              dispatch({ type: 'RESTORE', state: toast.undo });
              setToast({ message: 'Undone', undo: null });
              clearTimeout(toastTimer.current);
              toastTimer.current = setTimeout(() => setToast(null), 2500);
            }}
          />
        </div>
      </div>
    </AppCtx.Provider>
  );
}

# Hisaab: personal finance tracker

An offline-first personal finance and investment tracker. It's one React file (`src/App.jsx`) with no backend: all data is saved in the browser's `localStorage`.

## Features

- **Dashboard**: net worth (cash + investments − liabilities) compared with last month, a growth chart (6M / 1Y / all), quick actions, this month's savings rate, a six-month cash-flow chart, spending by category, budgets, accounts, portfolio allocation, bills due, and recent transactions.
- **Transactions**: log income, expenses and transfers. Each one changes account balances straight away, and editing or deleting it reverses the change correctly. You can search and filter by type, account, category and period, see totals for what's filtered, export to CSV, and undo a delete.
- **Investments**: track PSX stocks, mutual funds, real estate, crypto, gold and cash/FX. Record buys and sells: average cost is recalculated on each buy, sells record realised P/L, and either one can move cash in or out of an account. Update one price at a time or all at once, see price history, and get a warning when a price is more than 30 days old.
- **Accounts**: banks, savings, wallets, brokerage cash, credit cards and loans (loans and cards count as liabilities). You can transfer money, pay off a card or loan, or reconcile to your bank's actual balance; reconciling records an adjustment entry.
- **Budgets & bills**: a monthly limit per category, a "safe to spend per day" figure, and monthly reminders for recurring items (salary, rent, bills, standing transfers). You confirm the amount before each one is recorded.
- **Settings**: currency (PKR default), international or lakh/crore number format, light/dark/system theme, hide all amounts, custom categories, JSON backup and restore, sample data, and erase everything.

## Run it

```bash
npm install
npm run dev            # local dev server
npm run build          # dist/ ready for Vercel, Netlify or GitHub Pages (installable PWA)
npm run build:single   # dist-single/index.html, one self-contained file
```

Deploying: on Vercel, import the repo and set **Root Directory** to `finance-tracker`. Vercel detects Vite. Once it's hosted over https, open it on your phone and choose **Add to Home Screen**. A service worker caches the app so it works offline.

Data stays on each device. To move it between devices, use **Settings → Export backup** on one and **Import backup** on the other.

# PULSE — Personal Money Manager

A private, local-first money management app for tracking income, expenses, monthly budgets, and savings goals. The interface starts with an empty ledger so you can build your own picture of your money.

## Run

```bash
npm install
npm start
```

Open `http://localhost:4000` for the app or `http://localhost:4000/app` to open the standalone app route. The Electron shell is available with `npm run electron`.

## What it does

- Record income and expenses with a category and date.
- See your current balance, monthly cash flow, and recent activity.
- Set monthly spending limits by category.
- Track progress toward savings goals.
- Search and filter the transaction history.
- Import and export JSON backups.

Data is stored locally in this browser profile using the `folio_money_v1` key. No sample transactions are added. Use the export action to save a backup before clearing browser data.

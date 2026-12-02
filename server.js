const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

// يقرأ رقم حساب شام كاش ومفتاح الإدارة من إعدادات Environment في Render أو يستخدم القيم الافتراضية
const SHAMCASH_WALLET = process.env.SHAMCASH_WALLET || 'SHAMCASH-000000';
const ADMIN_KEY = process.env.ADMIN_KEY || 'admin123';

app.use(express.json());

const users = {
  player1: { balance: 0, activeBet: null }
};

const transactions = [];
let crashChance = 0.25;

function getUser(username = 'player1') {
  const cleanName = String(username || 'player1').trim() || 'player1';
  if (!users[cleanName]) {
    users[cleanName] = { balance: 0, activeBet: null };
  }
  return { name: cleanName, data: users[cleanName] };
}

app.get('/api/wallet', (req, res) => {
  const { name, data } = getUser(req.query.user);
  res.json({
    wallet: SHAMCASH_WALLET,
    user: name,
    balance: Number(data.balance.toFixed(2)),
    activeBet: data.activeBet
  });
});

app.post('/api/topup', (req, res) => {
  const { user, amount } = req.body || {};
  const addAmount = Number(amount);
  if (!Number.isFinite(addAmount) || addAmount <= 0) {
    return res.status(400).json({ error: 'أدخل مبلغ شحن صحيح أكبر من صفر' });
  }
  const { name, data } = getUser(user);
  data.balance += addAmount;
  transactions.unshift({
    id: 'TOP-' + Date.now(),
    type: 'topup',
    user: name,
    amount: addAmount,
    status: 'approved',
    createdAt: new Date().toISOString()
  });
  res.json({
    ok: true,
    message: `تم شحن ${addAmount} بنجاح إلى ${name}`,
    balance: Number(data.balance.toFixed(2))
  });
});

app.post('/api/round/start', (req, res) => {
  const { user, bet } = req.body || {};
  const betAmount = Number(bet);
  if (!Number.isFinite(betAmount) || betAmount <= 0) {
    return res.status(400).json({ error: 'مبلغ الرهان غير صالح' });
  }
  const { name, data } = getUser(user);
  if (data.activeBet) {
    return res.status(400).json({ error: 'توجد
